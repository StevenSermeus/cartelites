import { authenticated } from './helpers/session';
import assert from 'node:assert/strict';
import test from 'node:test';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import schema from '../functions/schema';
const modules = {
  './functions/readModels.ts': () => import('../functions/readModels'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const browse = makeFunctionReference<'query'>('readModels:browse');
const record = makeFunctionReference<'query'>('readModels:record');
const dashboard = makeFunctionReference<'query'>('readModels:dashboardSummary');
test('bounded client reads authenticate, continue without duplicates and search legacy records', async () => {
  const t = convexTest(schema, modules), user = (await authenticated(t, 'staff'));
  await assert.rejects(t.query(browse, { resource: 'sellers', size: 2 }), /UNAUTHENTICATED/);
  await t.run(async ctx => {
    for (let i = 0; i < 7; i++) await ctx.db.insert('sellers', { name: i === 0 ? 'Élodie Martin' : `Client ${i}`, email: `client${i}@example.test`, phone: `047000000${i}`, ownerId: 'another-staff', operationId: String(i), operationDigest: '', createdAt: i });
  });
  let cursor: string | undefined, seen: string[] = [];
  do {
    const result = await user.query(browse, { resource: 'sellers', size: 2, ...(cursor ? { cursor } : {}) });
    assert.ok(result.items.length <= 2);
    seen.push(...result.items.map((r: { _id: string }) => r._id));
    cursor = result.nextCursor ?? undefined;
  } while (cursor);
  assert.equal(seen.length, 7); assert.equal(new Set(seen).size, 7);
  let found: { name: string }[] = []; cursor = undefined;
  do {
    const result = await user.query(browse, { resource: 'sellers', size: 2, search: 'elodie martin', ...(cursor ? { cursor } : {}) });
    found.push(...result.items); cursor = result.nextCursor ?? undefined;
  } while (cursor);
  assert.equal(found.length, 1); assert.equal(found[0].name, 'Élodie Martin');
  const first = await user.query(browse, { resource: 'sellers', size: 2 });
  await assert.rejects(user.query(browse, { resource: 'sellers', size: 3, cursor: first.nextCursor }), /INVALID_CURSOR/);
  await assert.rejects(user.query(browse, { resource: 'sellers', size: 51 }), /INVALID_PAGINATION/);
  assert.equal(await user.query(record, { resource: 'stock', id: seen[0] }), null);
});
test('full-scope aggregates preserve pending collections, legacy deposits and negative balances', async () => {
  const t = convexTest(schema, modules), user = (await authenticated(t, 'staff'));
  const sellerId = await t.run(async ctx => {
    const sellerId = await ctx.db.insert('sellers', { name: 'Déposant', ownerId: 'staff', operationId: 'seller', operationDigest: '', createdAt: 1 });
    const consignmentId = await ctx.db.insert('consignments', { sellerId, reference: 'D1', ownerId: 'staff', operationId: 'deposit', operationDigest: '', occurredAt: Date.now(), createdAt: 1 });
    const itemId = await ctx.db.insert('items', { consignmentId, origin: 'consignment', ownerId: 'staff', operationId: 'item', purchaseOccurredAt: Date.now(), name: 'Carte', vatRegime: 'other', status: 'sold', createdAt: 1 });
    for (const [id, paymentStatus] of [['pending', 'pending'], ['legacy', undefined]] as const) await ctx.db.insert('sales', { itemId, consignmentId, sellerId, origin: 'consignment', ownerId: 'staff', operationId: id, operationDigest: '', occurredAt: Date.now(), salePriceCents: 10000, commissionCents: 3000, depositorAmountCents: 7000, paymentStatus, status: 'active', createdAt: 1 });
    await ctx.db.insert('consignmentPayments', { sellerId, ownerId: 'staff', operationId: 'paid', operationDigest: '', amountCents: 8000, occurredAt: Date.now(), method: 'cash', createdAt: 1 });
    return sellerId;
  });
  const balance = await user.query(record, { resource: 'balances', id: sellerId });
  assert.equal(balance.earnedCents, 7000); assert.equal(balance.paidCents, 8000); assert.equal(balance.balanceCents, -1000);
  const { summary, days } = await user.query(dashboard, {});
  assert.equal(summary.pendingCents, 10000); assert.equal(summary.unknownCents, 10000);
  assert.equal(summary.salesCents, 0); assert.equal(summary.regularizationCents, 1000);
  assert.equal(summary.commissions, 6000); assert.equal(days.length, 1);
});

test('dashboard distributions reconcile games, origins and received sales', async () => {
  const t = convexTest(schema, modules), user = (await authenticated(t, 'staff'));
  await t.run(async ctx => {
    const sellerId = await ctx.db.insert('sellers', { name: 'Source', ownerId: 'staff', operationId: 's', operationDigest: '', createdAt: 1 });
    const purchaseId = await ctx.db.insert('purchases', { sellerId, reference: 'P1', ownerId: 'staff', operationId: 'p', operationDigest: '', occurredAt: Date.now(), createdAt: 1, status: 'active' });
    const consignmentId = await ctx.db.insert('consignments', { sellerId, reference: 'D2', ownerId: 'staff', operationId: 'd', operationDigest: '', occurredAt: Date.now(), createdAt: 1 });
    const base = { ownerId: 'staff', purchaseOccurredAt: Date.now(), name: 'Article', vatRegime: 'margin' as const, createdAt: 1 };
    await ctx.db.insert('items', { ...base, purchaseId, operationId: 'legacy', status: 'available', hiddenFromCatalogue: true });
    await ctx.db.insert('items', { ...base, purchaseId, productType: 'other', operationId: 'other', status: 'available' });
    await ctx.db.insert('items', { ...base, consignmentId, tcg: 'riftbound', operationId: 'deposit-stock', status: 'available' });
    const bought = await ctx.db.insert('items', { ...base, purchaseId, tcg: 'pokemon', purchasePriceCents: 400, operationId: 'sold', status: 'sold' });
    const deposited = await ctx.db.insert('items', { ...base, consignmentId, origin: 'consignment', tcg: 'riftbound', operationId: 'sold-deposit', status: 'sold' });
    const saleBase = { ownerId: 'staff', operationDigest: '', occurredAt: Date.now(), createdAt: 1, status: 'active' as const };
    await ctx.db.insert('sales', { ...saleBase, itemId: bought, operationId: 'received', salePriceCents: 1000, paymentStatus: 'received', payment: { cashCents: 1000, transferCents: 0, receivedAt: Date.now() } });
    await ctx.db.insert('sales', { ...saleBase, itemId: bought, operationId: 'loss', salePriceCents: 200, paymentStatus: 'pending' });
    await ctx.db.insert('sales', { ...saleBase, itemId: deposited, consignmentId, sellerId, origin: 'consignment', commissionCents: 300, depositorAmountCents: 700, operationId: 'commission', salePriceCents: 1000, paymentStatus: 'pending' });
    await ctx.db.insert('sales', { ...saleBase, itemId: bought, operationId: 'cancelled', salePriceCents: 99999, status: 'cancelled' });
  });
  const result = await user.query(dashboard, {});
  assert.deepEqual(result.byTcg.map((row: { stockCount: number }) => row.stockCount), [1, 1, 1]);
  assert.deepEqual(result.byTcg.map((row: { marginCents: number }) => row.marginCents), [400, 300, 0]);
  assert.deepEqual(result.byOrigin.map((row: { stockCount: number }) => row.stockCount), [2, 1]);
  assert.deepEqual(result.byOrigin.map((row: { marginCents: number }) => row.marginCents), [400, 300]);
  assert.equal(result.summary.net, 700);
  assert.equal(result.days.reduce((sum: number, day: { sales: number }) => sum + day.sales, 0), 1000);
  assert.equal(result.summary.salesCents, 1000);
});

test('dashboard values owned stock at cost and reconciles daily stock and cash movements', async () => {
  const t = convexTest(schema, modules), user = (await authenticated(t, 'staff'));
  const day = 86400000, now = Date.now();
  const settlementDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now - 8 * day);
  await t.run(async ctx => {
    const sellerId = await ctx.db.insert('sellers', { name: 'Source', ownerId: 'staff', operationId: 's', operationDigest: '', createdAt: 1 });
    const purchaseId = await ctx.db.insert('purchases', { sellerId, reference: 'P1', ownerId: 'staff', operationId: 'p', operationDigest: '', occurredAt: now - 10 * day, createdAt: 1, status: 'active' });
    const consignmentId = await ctx.db.insert('consignments', { sellerId, reference: 'D1', ownerId: 'staff', operationId: 'd', operationDigest: '', occurredAt: now - 10 * day, createdAt: 1 });
    const base = { ownerId: 'staff', purchaseOccurredAt: now - 10 * day, name: 'Article', vatRegime: 'margin' as const, createdAt: 1 };
    await ctx.db.insert('items', { ...base, purchaseId, purchasePriceCents: 500, operationId: 'kept', status: 'available' });
    const sold = await ctx.db.insert('items', { ...base, purchaseId, purchasePriceCents: 300, operationId: 'sold', status: 'sold' });
    await ctx.db.insert('items', { ...base, consignmentId, origin: 'consignment', operationId: 'deposit', status: 'available' });
    const boosters = await ctx.db.insert('items', { ...base, origin: 'supplier', productType: 'sealed', quantity: 2, operationId: 'boosters', status: 'available' });
    const receiptId = await ctx.db.insert('supplierReceipts', { ownerId: 'staff', operationId: 'r', operationDigest: '', supplier: 'Grossiste', reference: 'F1', occurredAt: now - 5 * day, createdAt: 1, itemIds: [boosters], totalCostCents: 400 });
    await ctx.db.insert('stockLots', { itemId: boosters, receiptId, received: 4, remaining: 2, totalCostCents: 400, remainingCostCents: 200, occurredAt: now - 5 * day, taxRateBps: 0, createdAt: 1 });
    await ctx.db.insert('stockGifts', { ownerId: 'staff', operationId: 'g', operationDigest: '', itemId: boosters, itemName: 'Booster', quantity: 1, occurredAt: now - 3 * day, reason: 'Concours', costCents: 100, allocations: [] });
    await ctx.db.insert('sales', { ownerId: 'staff', operationDigest: '', occurredAt: now, createdAt: 1, status: 'active', itemId: sold, operationId: 'sale', salePriceCents: 1000, paymentStatus: 'received', payment: { cashCents: 1000, transferCents: 0, receivedAt: now } });
    await ctx.db.insert('sales', { ownerId: 'staff', operationDigest: '', occurredAt: now - day, createdAt: 1, status: 'active', itemId: boosters, origin: 'supplier', quantity: 1, costCents: 100, taxRateBps: 2100, operationId: 'vat-sale', salePriceCents: 1210, paymentStatus: 'received', payment: { cashCents: 0, transferCents: 1210, receivedAt: now - day } });
    await ctx.db.insert('purchaseSettlements', { purchaseId, day: settlementDay, cashCents: 500, bankCents: 300, revision: 1, updatedBy: 'staff', updatedAt: 1 });
    await ctx.db.insert('consignmentPayments', { sellerId, ownerId: 'staff', operationId: 'payout', operationDigest: '', amountCents: 200, occurredAt: now, method: 'cash', createdAt: 1 });
  });
  const { summary, days } = await user.query(dashboard, {});
  assert.equal(summary.stockValueCents, 700); assert.equal(summary.stockUnits, 3); assert.equal(summary.consignmentStockUnits, 1);
  assert.equal(summary.cashInCents, 2210); assert.equal(summary.cashOutCents, 1400); assert.equal(summary.cashFlowCents, 810);
  assert.equal(summary.depositorPayoutCents, 200); assert.equal(summary.vatCollectedCents, 210);
  const settled = days.find((row: { key: string }) => row.key === settlementDay);
  assert.equal(settled.cashOut, 800); assert.equal(settled.stockDelta, 0);
  const total = (field: string) => days.reduce((sum: number, row: Record<string, number>) => sum + row[field], 0);
  assert.equal(total('stockDelta'), summary.stockValueCents);
  assert.equal(total('unitsDelta'), summary.stockUnits);
  assert.equal(total('cashIn') - total('cashOut'), summary.cashFlowCents);
  assert.equal(total('revenue'), 2210); assert.equal(total('soldUnits'), 2); assert.equal(total('soldCost'), 400);
  assert.equal(total('gains') - total('losses'), summary.net);
  // Purchase paid (800) and supplier receipt (400) precede any sale income.
  assert.equal(summary.impliedCapitalCents, 1200);
  const { capitalDiagnostic } = await user.query(dashboard, {});
  assert.equal(capitalDiagnostic.resultCents, 810 - 210 + 700);
  assert.equal(capitalDiagnostic.grossProfitCents, summary.net);
  assert.equal(capitalDiagnostic.depositorOverpaidCents, -200);
  assert.equal(capitalDiagnostic.otherCents, 0);
  assert.equal(capitalDiagnostic.unpricedStockUnits, 3);
  // Excluded stock leaves the valuation; items still held are a personal collection whose purchase cash is not the shop's.
  await t.run(async ctx => {
    for (const item of await ctx.db.query('items').collect()) {
      if (item.origin !== 'consignment') await ctx.db.patch(item._id, { excludedFromStockValuation: true });
    }
  });
  const excluded = await user.query(dashboard, {});
  assert.equal(excluded.summary.stockValueCents, 0);
  assert.equal(excluded.summary.stockUnits, 0);
  assert.equal(excluded.summary.excludedStockUnits, 3);
  assert.equal(excluded.summary.cashFlowCents, summary.cashFlowCents + 500 + 200);
  assert.equal(excluded.capitalDiagnostic.collectionCents, 700);
  assert.equal(excluded.capitalDiagnostic.otherCents, 0);
  assert.equal(excluded.summary.vatCollectedCents, summary.vatCollectedCents);
  assert.ok(excluded.days.every((row: any) => row.stockDelta === 0 && row.unitsDelta === 0));
  await t.run(async ctx => {
    for (const item of await ctx.db.query('items').collect()) await ctx.db.patch(item._id, { excludedFromStockValuation: false });
  });
  const restored = await user.query(dashboard, {});
  assert.equal(restored.summary.stockValueCents, summary.stockValueCents);
  assert.deepEqual(restored.days, days);
});

test('stock price filter separates items without an asking price', async () => {
  const t = convexTest(schema, modules), user = (await authenticated(t, 'staff'));
  await t.run(async ctx => {
    const sellerId = await ctx.db.insert('sellers', { name: 'Source', ownerId: 'staff', operationId: 's', operationDigest: '', createdAt: 1 });
    const purchaseId = await ctx.db.insert('purchases', { sellerId, reference: 'P1', ownerId: 'staff', operationId: 'p', operationDigest: '', occurredAt: 1, createdAt: 1, status: 'active' });
    const base = { ownerId: 'staff', purchaseId, purchaseOccurredAt: 1, vatRegime: 'margin' as const, status: 'available' as const, createdAt: 1 };
    await ctx.db.insert('items', { ...base, name: 'Prix', operationId: 'priced', askingPriceCents: 500 });
    await ctx.db.insert('items', { ...base, name: 'Sans prix', operationId: 'unpriced', purchasePriceCents: 300, excludedFromStockValuation: true });
  });
  const valuation = async (value: string) => (await user.query(browse, { resource: 'stock', size: 10, valuation: value })).items.map((row: { name: string }) => row.name);
  assert.deepEqual(await valuation('excluded'), ['Sans prix']);
  assert.deepEqual(await valuation('included'), ['Prix']);
  const { capitalDiagnostic } = await user.query(dashboard, {});
  assert.deepEqual(capitalDiagnostic.excludedItems.map((item: { name: string; costCents: number }) => [item.name, item.costCents]), [['Sans prix', 300]]);
  assert.equal(capitalDiagnostic.collectionCents, 300);
  const names = async (price: string) => (await user.query(browse, { resource: 'stock', size: 10, price })).items.map((row: { name: string }) => row.name);
  assert.deepEqual(await names('missing'), ['Sans prix']);
  assert.deepEqual(await names('set'), ['Prix']);
  assert.equal((await names('all')).length, 2);
});
test('stock product filters include legacy cards, exclude other types and bind pagination cursors', async () => {
  const t = convexTest(schema, modules), user = (await authenticated(t, 'staff'));
  await t.run(async ctx => {
    const sellerId = await ctx.db.insert('sellers', {name:'Client',ownerId:'staff',operationId:'s',operationDigest:'',createdAt:1});
    const purchaseId = await ctx.db.insert('purchases', {sellerId,reference:'P',ownerId:'staff',operationId:'p',operationDigest:'',occurredAt:1,createdAt:1,status:'active'});
    for (const [name, productType, gradingCompany] of [['legacy', undefined, undefined], ['card', 'card', undefined], ['graded', 'card', 'PSA'], ['sealed', 'sealed', undefined], ['other', 'other', undefined]] as const) {
      await ctx.db.insert('items', {name,productType,gradingCompany,purchaseId,ownerId:'staff',operationId:name,purchaseOccurredAt:1,vatRegime:'margin',status:'available',createdAt:1});
    }
  });
  const collect = async (productType: string, gradingStatus = 'all') => {
    let cursor: string | undefined; const names: string[] = [];
    do {
      const page = await user.query(browse, {resource:'stock',size:2,productType,gradingStatus,...(cursor ? {cursor} : {})});
      names.push(...page.items.map((item: {name:string})=>item.name)); cursor=page.nextCursor ?? undefined;
    } while (cursor);
    return names.sort();
  };
  assert.deepEqual(await collect('card'), ['card','graded','legacy']);
  assert.deepEqual(await collect('card','graded'), ['graded']);
  assert.deepEqual(await collect('sealed'), ['sealed']);
  assert.deepEqual(await collect('other'), ['other']);
  assert.equal((await collect('all')).length,5);
  const first = await user.query(browse,{resource:'stock',size:2,productType:'card'});
  await assert.rejects(user.query(browse,{resource:'stock',size:2,productType:'sealed',cursor:first.nextCursor}), /INVALID_CURSOR/);
  await assert.rejects(user.query(browse,{resource:'stock',productType:'invalid'}));
});


test('sale search includes the displayed buyer name for active and cancelled sales', async () => {
  const t = convexTest(schema, modules), user = await authenticated(t, 'staff');
  const ids = await t.run(async ctx => {
    const itemId = await ctx.db.insert('items', { origin: 'purchase', ownerId: 'staff', operationId: 'search-item', purchaseOccurredAt: 1, name: 'Carte témoin', vatRegime: 'margin', status: 'sold', createdAt: 1 });
    const ids = [];
    for (const status of ['active', 'cancelled'] as const) ids.push(await ctx.db.insert('sales', {
      itemId, origin: 'purchase', ownerId: 'staff', operationId: `search-${status}`, operationDigest: '', occurredAt: 1,
      salePriceCents: 1200, customerName: 'Élodie Client UI', status, createdAt: 1,
    }));
    return ids;
  });
  const found = await user.query(browse, { resource: 'sales', size: 20, search: 'elodie client ui' });
  assert.deepEqual(new Set(found.items.map((row: {_id: string}) => row._id)), new Set(ids));
  const missing = await user.query(browse, { resource: 'sales', size: 20, search: 'autre client' });
  assert.equal(missing.items.length, 0);
});

test('purchase detail totals all articles and uses the recorded payment, beyond the 50 displayed items', async () => {
  const t = convexTest(schema, modules), user = await authenticated(t, 'staff');
  const id = await t.run(async ctx => {
    const sellerId = await ctx.db.insert('sellers', { ownerId: 'staff', operationId: 's-summary', operationDigest: '', name: 'Client', createdAt: 1 });
    const purchaseId = await ctx.db.insert('purchases', { ownerId: 'staff', operationId: 'p-summary', operationDigest: '', sellerId, reference: 'R-SUMMARY', occurredAt: 1, createdAt: 1, status: 'active' });
    for (let i = 0; i < 55; i++) await ctx.db.insert('items', { purchaseId, ownerId: 'staff', operationId: `summary-${i}`, name: 'Carte', purchaseOccurredAt: 1, createdAt: 1, status: 'available', vatRegime: 'margin', purchasePriceCents: 100, askingPriceCents: 300 });
    await ctx.db.insert('purchaseSettlements', { purchaseId, day: '2026-12-14', cashCents: 2000, bankCents: 3500, revision: 1, updatedAt: 1, updatedBy: 'staff' });
    return purchaseId;
  });
  const result = await user.query(record, { resource: 'purchases', id });
  assert.equal(result.items.length, 50);
  assert.equal(result.hasMoreItems, true);
  assert.equal(result.summary.itemCount, 55);
  assert.equal(result.summary.totalCostCents, 5500);
  assert.equal(result.summary.expectedSalesCents, 16500);
  assert.equal(result.summary.potentialProfitCents, 11000);
  assert.deepEqual(result.summary.pricedItems, { itemCount: 55, costCents: 5500, salesCents: 16500, profitCents: 11000 });
  assert.deepEqual(result.summary.payment, { day: '2026-12-14', cashCents: 2000, bankCents: 3500, totalCents: 5500 });
  assert.equal(result.summary.paymentNeedsReview, false);
});
