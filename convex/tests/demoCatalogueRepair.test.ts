import assert from 'node:assert/strict';
import test from 'node:test';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import schema from '../functions/schema';
import { stockSearchText } from '../shared/stockSearch';
const modules = {
  './functions/demoCatalogueRepair.ts': () => import('../functions/demoCatalogueRepair'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const repair = makeFunctionReference<'mutation'>('demoCatalogueRepair:repair');
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const sellerId = await ctx.db.insert('sellers', { ownerId: 'owner', operationId: 'seller', operationDigest: '{}', name: 'Demo', createdAt: 1 });
    const purchaseId = await ctx.db.insert('purchases', { ownerId: 'owner', operationId: 'purchase-exact', operationDigest: '{}', sellerId, reference: 'DEMO-00001', occurredAt: 1, status: 'active', createdAt: 1 });
    const itemId = await ctx.db.insert('items', { ownerId: 'owner', operationId: 'item-exact', purchaseId, purchaseOccurredAt: 1, name: 'Old fixture', vatRegime: 'margin', status: 'available', createdAt: 1, quantity: 1, askingPriceCents: 500, purchasePriceCents: 200 });
    return { purchaseId, itemId };
  });
  const args = { purchaseId: ids.purchaseId, purchaseOperationId: 'purchase-exact', reference: 'DEMO-00001', rows: [{ itemId: ids.itemId, operationId: 'item-exact', name: 'Pikachu', series: 'Set de Base', identifier: '58/102', catalogueCardId: 'base1-58', catalogueSetId: 'base1', catalogueImageUrl: 'https://assets.tcgdex.net/fr/base/base1/58/high.webp' }] };
  return { t, ...ids, args };
}
test('repair changes only catalogue identity and preserves purchase, prices and quantities', async () => {
  const { t, itemId, purchaseId, args } = await setup();
  const before = await t.run((ctx) => ctx.db.get(itemId));
  const purchase = await t.run((ctx) => ctx.db.get(purchaseId));
  assert.equal((await t.mutation(repair, args)).updated, 1);
  const after = await t.run((ctx) => ctx.db.get(itemId));
  assert.equal(after?.stockSearchText, stockSearchText(after!));
  const { stockSearchText: _searchText, ...businessFields } = after!;
  assert.deepEqual(businessFields, { ...before, name: 'Pikachu', tcg: 'pokemon', language: 'fr', series: 'Set de Base', identifier: '58/102', catalogueCardId: 'base1-58', catalogueSetId: 'base1', catalogueImageUrl: args.rows[0].catalogueImageUrl });
  assert.deepEqual(await t.run((ctx) => ctx.db.get(purchaseId)), purchase);
});
test('repair refuses unrelated references and operation identities', async () => {
  const { t, args } = await setup();
  await assert.rejects(t.mutation(repair, { ...args, reference: 'TEST-00001' }), /IDENTITY_MISMATCH/);
  await assert.rejects(t.mutation(repair, { ...args, purchaseOperationId: 'wrong' }), /IDENTITY_MISMATCH/);
  await assert.rejects(t.mutation(repair, { ...args, rows: [{ ...args.rows[0], operationId: 'wrong' }] }), /IDENTITY_MISMATCH/);
});
test('repair leaves sold items and signed purchase records untouched', async () => {
  const { t, itemId, purchaseId, args } = await setup();
  await t.run((ctx) => ctx.db.patch(itemId, { status: 'sold' }));
  assert.equal((await t.mutation(repair, args)).updated, 0);
  await t.run(async (ctx) => {
    await ctx.db.patch(itemId, { status: 'available' });
    await ctx.db.insert('signedReceipts', { ownerId: 'owner', kind: 'purchase', targetId: purchaseId, snapshot: {}, identity: {}, createdAt: 1, signedAt: 2 });
  });
  assert.equal((await t.mutation(repair, args)).updated, 0);
  assert.equal((await t.run((ctx) => ctx.db.get(itemId)))!.name, 'Old fixture');
});
