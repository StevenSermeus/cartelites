import { summarizePurchase } from '../../packages/domain/src/purchaseSummary';
import { normalizeStockSearch } from '../shared/stockSearch';
import { stockAgeBuckets, addStockPotential } from '../../packages/domain/src/stockCashPotential';
import { impliedCapital } from '../../packages/domain/src/dashboardCash';
import { matchesCatalogueGrade } from '../../packages/domain/src/catalogueFilters';
import { itemTcg, matchesSeries, seriesOptions, type SeriesItem } from '../../packages/domain/src/seriesFilter';
import { labelStatus, tracksLabel, type LabelSource } from '../../packages/domain/src/cardLabels';
import { v } from 'convex/values';
import { query, type QueryCtx } from './readQuery';
import type { Doc, Id } from './_generated/dataModel';

import { requireLiveSession as authenticate } from './sessionGuard';
const normalize = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr');
const tables = { sellers: 'sellers', stock: 'items', sales: 'sales', purchases: 'purchases', consignments: 'consignments', balances: 'sellers', conflicts: 'saleConflicts', payments: 'consignmentPayments', attachments: 'attachments', events: 'consignmentEvents' } as const;
type Resource = keyof typeof tables;
function resourceOf(value: string): Resource {
  if (!Object.hasOwn(tables, value)) throw new Error('INVALID_RESOURCE');
  return value as Resource;
}
export async function itemRecord(ctx: QueryCtx, item: Doc<'items'>) {
  const source = item.exchangeId ? await ctx.db.get(item.exchangeId) : item.consignmentId ? await ctx.db.get(item.consignmentId) : item.purchaseId ? await ctx.db.get(item.purchaseId) : null;
  const seller = source ? await ctx.db.get(source.sellerId) : null;
  const photos = await ctx.db.query('attachments').withIndex('by_item', q => q.eq('itemId', item._id)).take(11);
  const { stockSearchText: _searchText, ...record } = item;
  return { ...record, origin: item.origin ?? 'purchase', productType: item.productType ?? 'card', purchasePriceCents: item.purchasePriceCents ?? 0,
    purchaseReference: source?.reference ?? '', sellerId: source?.sellerId, sellerName: seller?.name ?? '',
    contractPending: source && 'flowVersion' in source && source.flowVersion === 2 && source.contractStatus !== 'signed',
    sourceStatus: item.origin === 'supplier' ? 'active' : source && 'status' in source ? source.status : undefined, photos: photos.sort((a,b)=>Number(b._id===item.coverPhotoId)-Number(a._id===item.coverPhotoId)).slice(0, 10), hasMorePhotos: photos.length > 10 };
}
async function saleRecord(ctx: QueryCtx, sale: Doc<'sales'>) {
  const item = await ctx.db.get(sale.itemId);
  const source = item ? await itemRecord(ctx, item) : null;
  return { ...sale, catalogueImageUrl: item?.catalogueImageUrl, photos: source?.photos ?? [], itemName: sale.itemName ?? item?.name ?? 'Article supprimé', origin: sale.origin ?? item?.origin ?? 'purchase',
    productType: item?.productType ?? 'card', series: item?.series, identifier: item?.identifier, language: item?.language,
    condition: item?.condition, gradingCompany: item?.gradingCompany, gradingGrade: item?.gradingGrade,
    gradingCertificate: item?.gradingCertificate, purchasePriceCents: sale.costCents ?? item?.purchasePriceCents ?? 0,
    vatRegime: item?.vatRegime, purchaseOccurredAt: item?.purchaseOccurredAt,
    sellerId: sale.sellerId ?? source?.sellerId, sellerName: source?.sellerName ?? '', purchaseReference: source?.purchaseReference ?? '' };
}
async function sourceRecord(ctx: QueryCtx, record: Doc<'purchases'> | Doc<'consignments'>, deposit: boolean, includeSummary = false) {
  const seller = await ctx.db.get(record.sellerId);
  const items = deposit
    ? await ctx.db.query('items').withIndex('by_consignment', q => q.eq('consignmentId', record._id as Id<'consignments'>)).take(51)
    : await ctx.db.query('items').withIndex('by_purchase', q => q.eq('purchaseId', record._id as Id<'purchases'>)).take(51);
  let summary;
  if (!deposit && includeSummary) {
    const allItems = items.length <= 50 ? items : await ctx.db.query('items').withIndex('by_purchase', q => q.eq('purchaseId', record._id as Id<'purchases'>)).collect();
    const payment = await ctx.db.query('purchaseSettlements').withIndex('by_purchase', q => q.eq('purchaseId', record._id as Id<'purchases'>)).unique();
    summary = summarizePurchase(allItems, payment);
  }
  return { ...record, ...(summary ? { summary } : {}), sellerName: seller?.name ?? '', items: await Promise.all(items.slice(0, 50).map(i => itemRecord(ctx, i))), hasMoreItems: items.length > 50 };
}
async function balanceRecord(ctx: QueryCtx, seller: Doc<'sellers'>) {
  // Aggregation stays server-side; only the scalar balance is returned, never the full ledger.
  let earnedCents = 0, paidCents = 0;
  // Convex permits only one paginate call per query. Aggregates remain server-side;
  // these indexed ledger reads still require a separately paged action for very large ledgers.
  for await (const sale of ctx.db.query('sales').withIndex('by_seller', q => q.eq('sellerId', seller._id))) {
    if (sale.origin === 'consignment' && sale.status === 'active' && sale.paymentStatus !== 'pending') earnedCents += sale.depositorAmountCents ?? 0;
  }
  for await (const payment of ctx.db.query('consignmentPayments').withIndex('by_seller', q => q.eq('sellerId', seller._id))) paidCents += payment.amountCents;
  const hasDeposits = !!(await ctx.db.query('consignments').withIndex('by_seller', q => q.eq('sellerId', seller._id)).first());
  return { _id: seller._id, sellerId: seller._id, sellerName: seller.name, earnedCents, paidCents, balanceCents: earnedCents - paidCents, hasDeposits };
}
type Row = Record<string, unknown>;
async function enrich(ctx: QueryCtx, resource: Resource, record: unknown, includeSummary = false): Promise<Row> {
  if (resource === 'stock') return itemRecord(ctx, record as Doc<'items'>);
  if (resource === 'sales') return saleRecord(ctx, record as Doc<'sales'>);
  if (resource === 'purchases' || resource === 'consignments') return sourceRecord(ctx, record as Doc<'purchases'> | Doc<'consignments'>, resource === 'consignments', includeSummary);
  if (resource === 'balances') return balanceRecord(ctx, record as Doc<'sellers'>);
  if (resource === 'payments') {
    const payment = record as Doc<'consignmentPayments'>;
    return { ...payment, sellerName: (await ctx.db.get(payment.sellerId))?.name ?? '' };
  }
  if (resource === 'conflicts') { const r = record as Doc<'saleConflicts'>; return { ...r, itemName: (await ctx.db.get(r.itemId))?.name ?? '' }; }
  return record as Row;
}
const filterArgs = {
  resource: v.string(), size: v.optional(v.number()), cursor: v.optional(v.string()), search: v.optional(v.string()),
  status: v.optional(v.string()), origin: v.optional(v.string()), visibility: v.optional(v.string()), sellerId: v.optional(v.string()),
  purchaseId: v.optional(v.string()), consignmentId: v.optional(v.string()), itemId: v.optional(v.string()),
  from: v.optional(v.number()), to: v.optional(v.number()), paymentStatus: v.optional(v.string()),
  productType: v.optional(v.union(v.literal('all'), v.literal('card'), v.literal('sealed'), v.literal('other'))),
  tcg: v.optional(v.union(v.literal('all'), v.literal('pokemon'), v.literal('riftbound'), v.literal('other'))), series: v.optional(v.string()),
  gradingStatus: v.optional(v.string()), gradingCompany: v.optional(v.string()), gradingGrade: v.optional(v.string()), gradingText: v.optional(v.string()),
  label: v.optional(v.union(v.literal('all'), v.literal('toPrint'), v.literal('toReprint'), v.literal('upToDate'), v.literal('sold'))),
  price: v.optional(v.union(v.literal('all'), v.literal('missing'), v.literal('set'))),
  valuation: v.optional(v.union(v.literal('all'), v.literal('included'), v.literal('excluded'))),
};
export const browse = query({ args: filterArgs, handler: async (ctx, args) => {
  await authenticate(ctx);
  const resource = resourceOf(args.resource), size = args.size ?? 25;
  if (!Number.isInteger(size) || size < 1 || size > 50 || (args.search?.length ?? 0) > 200 || (args.series?.length ?? 0) > 300 || (args.from !== undefined && args.to !== undefined && args.from > args.to)) throw new Error('INVALID_PAGINATION');
  const { cursor, ...criteria } = args;
  const signature = JSON.stringify(criteria);
  let continuation: string | null = null;
  if (cursor) {
    try { const saved = JSON.parse(cursor); if (saved.signature !== signature || typeof saved.value !== 'string') throw new Error(); continuation = saved.value; }
    catch { throw new Error('INVALID_CURSOR'); }
  }
  // Stock text search uses the database index; other resources retain their legacy scan.
  // Filters can produce short/empty pages; the continuation remains authoritative.
  let raw;
  const stockSearch = resource === 'stock' ? normalizeStockSearch(args.search ?? '') : '';
  if (stockSearch) {
    if (stockSearch.split(' ').length > 16) throw new Error('La recherche est limitée à 16 mots.');
    const build = await ctx.db.query('stockSearchBuilds').withIndex('by_version', q => q.eq('version', 1)).unique();
    if (!build?.complete) throw new Error('L’index de recherche du stock est en préparation. Réessayez dans quelques instants.');
    const purchaseId = args.purchaseId ? ctx.db.normalizeId('purchases', args.purchaseId) : undefined;
    const consignmentId = args.consignmentId ? ctx.db.normalizeId('consignments', args.consignmentId) : undefined;
    if (purchaseId === null || consignmentId === null) throw new Error('INVALID_FILTER');
    raw = await ctx.db.query('items').withSearchIndex('search_stock', q => {
      let search = q.search('stockSearchText', stockSearch);
      if ((!args.status && !purchaseId && !consignmentId) || args.status === 'available') search = search.eq('status', 'available');
      else if (args.status && args.status !== 'all') search = search.eq('status', args.status as Doc<'items'>['status']);
      if (purchaseId) search = search.eq('purchaseId', purchaseId);
      if (consignmentId) search = search.eq('consignmentId', consignmentId);
      if (args.origin && args.origin !== 'all' && args.origin !== 'purchase') search = search.eq('origin', args.origin as Doc<'items'>['origin']);
      if (args.visibility === 'hidden') search = search.eq('hiddenFromCatalogue', true);
      if (args.productType && args.productType !== 'all' && args.productType !== 'card') search = search.eq('productType', args.productType);
      if (args.gradingCompany && args.gradingCompany !== 'all') search = search.eq('gradingCompany', args.gradingCompany);
      return search;
    }).filter(q => q.and(
      q.eq(q.field('removedPurchaseId'), undefined),
      args.origin === 'purchase' ? q.or(q.eq(q.field('origin'), 'purchase'), q.eq(q.field('origin'), undefined)) : true,
      args.visibility === 'visible' ? q.neq(q.field('hiddenFromCatalogue'), true) : true,
      args.productType === 'card' ? q.or(q.eq(q.field('productType'), 'card'), q.eq(q.field('productType'), undefined)) : true,
      args.gradingStatus === 'graded' ? q.and(q.neq(q.field('gradingCompany'), undefined), q.neq(q.field('gradingCompany'), '')) : true,
      args.gradingStatus === 'ungraded' ? q.or(q.eq(q.field('gradingCompany'), undefined), q.eq(q.field('gradingCompany'), '')) : true,
      args.from !== undefined ? q.gte(q.field('purchaseOccurredAt'), args.from) : true,
      args.to !== undefined ? q.lte(q.field('purchaseOccurredAt'), args.to) : true,
    )).paginate({ cursor: continuation, numItems: size });
  } else if (resource === 'stock' && args.purchaseId) {
    const id = ctx.db.normalizeId('purchases', args.purchaseId); if (!id) throw new Error('INVALID_FILTER');
    raw = await ctx.db.query('items').withIndex('by_purchase', q => q.eq('purchaseId', id)).order('desc').paginate({ cursor: continuation, numItems: size });
  } else if (resource === 'stock' && args.consignmentId) {
    const id = ctx.db.normalizeId('consignments', args.consignmentId); if (!id) throw new Error('INVALID_FILTER');
    raw = await ctx.db.query('items').withIndex('by_consignment', q => q.eq('consignmentId', id)).order('desc').paginate({ cursor: continuation, numItems: size });
  } else if (resource === 'stock' && (!args.status || args.status === 'available')) {
    raw = await ctx.db.query('items').withIndex('by_status', q => q.eq('status', 'available')).order('desc').paginate({ cursor: continuation, numItems: size });
  } else {
    raw = await ctx.db.query(tables[resource]).order('desc').paginate({ cursor: continuation, numItems: size });
  }
  const rows = await Promise.all(raw.page.map(r => enrich(ctx, resource, r)));
  const words = normalize(args.search).trim().split(/\s+/).filter(Boolean);
  const items = rows.filter(row => {
    if (resource === 'stock' && row.removedPurchaseId) return false;
    if (resource === 'stock' && !args.purchaseId && !args.consignmentId && row.origin !== 'consignment' && row.sourceStatus !== 'active') return false;
    if (resource === 'stock' && !args.purchaseId && !args.consignmentId && row.contractPending) return false;
    if (resource === 'stock' && ((args.tcg && args.tcg !== 'all' && itemTcg(row as SeriesItem) !== args.tcg) || !matchesSeries(row as SeriesItem, args.series))) return false;
    if (resource === 'balances' && !row.hasDeposits) return false;
    if (args.sellerId && String(row.sellerId ?? (resource === 'sellers' ? row._id : '')) !== args.sellerId) return false;
    if (args.itemId && String(row.itemId) !== args.itemId) return false;
    if (args.purchaseId && String(row.purchaseId) !== args.purchaseId) return false;
    if (args.consignmentId && String(row.consignmentId) !== args.consignmentId) return false;
    if (args.origin && args.origin !== 'all' && (row.origin ?? 'purchase') !== args.origin) return false;
    if (resource === 'stock' && args.label && args.label !== 'all' && (!tracksLabel(row) || labelStatus(row as unknown as LabelSource) !== args.label)) return false;
    if (args.valuation === 'excluded' && !row.excludedFromStockValuation || args.valuation === 'included' && row.excludedFromStockValuation) return false;
    if (args.price === 'missing' && row.askingPriceCents != null || args.price === 'set' && row.askingPriceCents == null) return false;
    if (args.visibility === 'hidden' && !row.hiddenFromCatalogue) return false;
    if (args.visibility === 'visible' && row.hiddenFromCatalogue) return false;
    if (args.productType && args.productType !== 'all' && (row.productType ?? 'card') !== args.productType) return false;
    if (args.gradingStatus === 'graded' && !row.gradingCompany || args.gradingStatus === 'ungraded' && !!row.gradingCompany) return false;
    if (args.gradingCompany && args.gradingCompany !== 'all' && row.gradingCompany !== args.gradingCompany) return false;
    if (args.gradingGrade && !matchesCatalogueGrade(row.gradingGrade as string | undefined, args.gradingGrade)) return false;
    if (args.gradingText && !normalize([row.gradingGrade, row.gradingCertificate, row.gradingNotes].join(' ')).includes(normalize(args.gradingText))) return false;
    if (args.paymentStatus && args.paymentStatus !== 'all' && (row.paymentStatus ?? 'unknown') !== args.paymentStatus) return false;
    const status = args.status ?? (resource === 'conflicts' ? 'open' : 'all');
    if (status !== 'all') {
      if (resource === 'balances') {
        const value = Number(row.balanceCents);
        if (status === 'due' && value <= 0 || status === 'settled' && value !== 0 || status === 'regularization' && value >= 0) return false;
      } else if (row.status !== status) return false;
    }
    const date = Number(row.occurredAt ?? row.purchaseOccurredAt ?? row.createdAt);
    if((args.from!==undefined||args.to!==undefined)&&!Number.isFinite(date))return false;
    if (args.from !== undefined && date < args.from || args.to !== undefined && date > args.to) return false;
    if (resource === 'stock') return true; // Text matching is performed by the database search index.
    const haystack = normalize([row._id, row.name, row.email, row.phone, row.address, row.vatNumber, row.reference, row.sellerName, row.customerName, row.itemName, row.series, row.identifier, row.gradingCertificate, row.purchaseReference].join(' '));
    return words.every(word => haystack.includes(word));
  });
  return { items, nextCursor: raw.isDone ? null : JSON.stringify({ signature, value: raw.continueCursor }), isDone: raw.isDone };
} });

export const record = query({ args: { resource: v.string(), id: v.string() }, handler: async (ctx, args) => {
  await authenticate(ctx);
  const resource = resourceOf(args.resource), id = ctx.db.normalizeId(tables[resource], args.id);
  if (!id) return null;
  const found = await ctx.db.get(id);
  return found ? enrich(ctx, resource, found, true) : null;
} });

export const dashboardSummary = query({ args: {}, handler: async ctx => {
  await authenticate(ctx);
  const summary = { purchaseCents: 0, salesCents: 0, pendingCents: 0, unknownCents: 0, cashCents: 0, transferCents: 0,
    giftLossCents: 0, giftCount: 0, unknownGiftCostCount: 0, cashAfterPurchasesCents: 0, gains: 0, losses: 0, commissions: 0, consignmentSales: 0, net: 0, purchaseCount: 0, saleCount: 0, dueCents: 0, regularizationCents: 0,
    excludedStockUnits: 0, stockValueCents: 0, stockUnits: 0, unknownStockCostCount: 0, consignmentStockUnits: 0, cashInCents: 0, cashOutCents: 0, cashFlowCents: 0, depositorPayoutCents: 0, vatCollectedCents: 0 };
  const stockAging = stockAgeBuckets(), valuationTime = Date.now();
  const byTcg = [
    { key: 'pokemon', label: 'Pokémon', stockCount: 0, marginCents: 0 },
    { key: 'riftbound', label: 'Riftbound', stockCount: 0, marginCents: 0 },
    { key: 'other', label: 'Autres / non renseignés', stockCount: 0, marginCents: 0 },
  ];
  const byOrigin = [
    { key: 'purchase', label: 'Achat-revente', stockCount: 0, marginCents: 0 },
    { key: 'consignment', label: 'Dépôt-vente', stockCount: 0, marginCents: 0 },
  ];
  const tcgGroup = (item: Doc<'items'> | null) => byTcg.find(group => group.key === (item?.tcg ?? (item && (item.productType ?? 'card') === 'card' ? 'pokemon' : 'other')))!;
  const lotsOf = (itemId: Id<'items'>) => ctx.db.query('stockLots').withIndex('by_item', q => q.eq('itemId', itemId)).collect();
  // Explains stock + recorded cash against gross profit; amounts not covered land in `otherCents`.
  const diagnostic = { excludedStockCostCents: 0, excludedItems: [] as { itemId: Id<'items'>; name: string; quantity: number; costCents: number }[], purchaseGapCents: 0, exchangeCents: 0, unpaidSaleCount: 0, unpricedStockUnits: 0,
    purchaseGaps: [] as { purchaseId: Id<'purchases'>; reference: string; day: string; paidCents: number; itemsCents: number; unknownCostCount: number }[] };
  for await (const item of ctx.db.query('items').withIndex('by_status', q => q.eq('status', 'available'))) {
    const deposit = (item.origin ?? (item.consignmentId ? 'consignment' : 'purchase')) === 'consignment';
    if (!deposit && item.origin !== 'supplier' && (!item.purchaseId || (await ctx.db.get(item.purchaseId))?.status !== 'active')) continue;
    tcgGroup(item).stockCount += item.quantity ?? 1;
    byOrigin[deposit ? 1 : 0].stockCount += item.quantity ?? 1;
    if (deposit) { summary.consignmentStockUnits += item.quantity ?? 1; continue; }
    if (item.excludedFromStockValuation) {
      summary.excludedStockUnits += item.quantity ?? 1;
      const costCents = item.origin === 'supplier' ? (await lotsOf(item._id)).reduce((total, lot) => total + lot.remainingCostCents, 0) : item.purchasePriceCents ?? 0;
      diagnostic.excludedStockCostCents += costCents;
      diagnostic.excludedItems.push({ itemId: item._id, name: item.name, quantity: item.quantity ?? 1, costCents });
      continue;
    }
    summary.stockUnits += item.quantity ?? 1;
    if (item.askingPriceCents == null) diagnostic.unpricedStockUnits += item.quantity ?? 1;
    if (item.origin === 'supplier') {
      for (const lot of await lotsOf(item._id)) addStockPotential(stockAging, valuationTime, lot.occurredAt, lot.remaining, lot.remainingCostCents, item.askingPriceCents);
    } else {
      const purchase = item.purchaseId ? await ctx.db.get(item.purchaseId) : null;
      addStockPotential(stockAging, valuationTime, purchase!.occurredAt, item.quantity ?? 1, item.purchasePriceCents, item.askingPriceCents);
    }
    if (item.origin === 'supplier') summary.stockValueCents += (await lotsOf(item._id)).reduce((total, lot) => total + lot.remainingCostCents, 0);
    else if (item.purchasePriceCents == null) summary.unknownStockCostCount++;
    else summary.stockValueCents += item.purchasePriceCents;
  }
  // Stock deltas cover owned stock only (deposits stay the depositor's property) and are valued at cost.
  // `sales` counts received payments by sale date; `revenue` counts every active sale regardless of payment.
  type DayRow = { key: string; purchases: number; sales: number; revenue: number; soldUnits: number; soldCost: number; commissions: number; gains: number; losses: number; stockDelta: number; unitsDelta: number; cashIn: number; cashOut: number };
  const days = new Map<string, DayRow>();
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' });
  const bucket = (date: number | string) => { const key = typeof date === 'string' ? date : formatter.format(date); if (!days.has(key)) days.set(key, { key, purchases: 0, sales: 0, revenue: 0, soldUnits: 0, soldCost: 0, commissions: 0, gains: 0, losses: 0, stockDelta: 0, unitsDelta: 0, cashIn: 0, cashOut: 0 }); return days.get(key)!; };
  const cashIn = (date: number | string, cents: number) => { summary.cashInCents += cents; bucket(date).cashIn += cents; };
  const cashOut = (date: number | string, cents: number) => { summary.cashOutCents += cents; bucket(date).cashOut += cents; };
  for await (const purchase of ctx.db.query('purchases')) {
    if (purchase.status !== 'active') continue;
    summary.purchaseCount++;
    const day = bucket(purchase.occurredAt);
    // Excluded items still in stock are a personal collection: their cost only counts once they are sold.
    let totalCents = 0, unknownCostCount = 0, collectionCents = 0;
    for await (const item of ctx.db.query('items').withIndex('by_purchase', q => q.eq('purchaseId', purchase._id))) {
      if (item.purchasePriceCents == null) unknownCostCount++;
      if (item.excludedFromStockValuation && item.status === 'available') { collectionCents += item.purchasePriceCents ?? 0; continue; }
      summary.purchaseCents += item.purchasePriceCents ?? 0; day.purchases += item.purchasePriceCents ?? 0;
      if (!item.excludedFromStockValuation) { day.stockDelta += item.purchasePriceCents ?? 0; day.unitsDelta += item.quantity ?? 1; }
      totalCents += item.purchasePriceCents ?? 0;
    }
    // A cashbook settlement records the real payment day and amount; otherwise the buyback is paid on its date.
    const settlement = await ctx.db.query('purchaseSettlements').withIndex('by_purchase', q => q.eq('purchaseId', purchase._id)).unique();
    if (settlement) cashOut(settlement.day, settlement.cashCents + settlement.bankCents - collectionCents);
    else cashOut(purchase.occurredAt, totalCents);
    const paidCents = settlement ? settlement.cashCents + settlement.bankCents - collectionCents : totalCents;
    if (paidCents !== totalCents || unknownCostCount) {
      diagnostic.purchaseGapCents += paidCents - totalCents;
      diagnostic.purchaseGaps.push({ purchaseId: purchase._id, reference: purchase.reference, day: formatter.format(purchase.occurredAt), paidCents, itemsCents: totalCents, unknownCostCount });
    }
  }
  for await (const receipt of ctx.db.query('supplierReceipts')) {
    let collectionCents = 0;
    for await (const lot of ctx.db.query('stockLots').withIndex('by_receipt', q => q.eq('receiptId', receipt._id))) {
      const item = await ctx.db.get(lot.itemId);
      if (item?.excludedFromStockValuation) { if (item.status === 'available') collectionCents += lot.remainingCostCents; continue; }
      const day = bucket(lot.occurredAt); day.stockDelta += lot.totalCostCents; day.unitsDelta += lot.received;
    }
    const costCents = receipt.totalCostCents - collectionCents;
    summary.purchaseCents += costCents; summary.purchaseCount++; bucket(receipt.occurredAt).purchases += costCents;
    cashOut(receipt.occurredAt, costCents);
  }
  for await (const opening of ctx.db.query('stockOpenings')) {
    if (opening.cancelledAt !== undefined) continue;
    const sourceIncluded = !(await ctx.db.get(opening.sourceId))?.excludedFromStockValuation;
    const targetIncluded = !(await ctx.db.get(opening.targetId))?.excludedFromStockValuation;
    const cost = opening.allocations.reduce((total, allocation) => total + allocation.costCents, 0);
    const day = bucket(opening.occurredAt);
    if (sourceIncluded) { day.unitsDelta -= opening.quantity; day.stockDelta -= cost; }
    if (targetIncluded) { day.unitsDelta += opening.quantity * opening.packSize; day.stockDelta += cost; }
  }
  for await (const exchange of ctx.db.query('exchanges')) {
    const day = bucket(exchange.occurredAt);
    for (const [lines, sign] of [[exchange.incoming, 1], [exchange.outgoing, -1]] as const) {
      for (const line of lines) {
        if (line.itemId && (await ctx.db.get(line.itemId))?.excludedFromStockValuation) continue;
        day.stockDelta += sign * line.costCents; day.unitsDelta += sign * line.quantity;
        diagnostic.exchangeCents += sign * line.costCents;
      }
    }
    diagnostic.exchangeCents += (exchange.direction === 'received' ? 1 : exchange.direction === 'paid' ? -1 : 0) * (exchange.cashCents + exchange.bankCents);
    if (exchange.direction === 'received') cashIn(exchange.occurredAt, exchange.cashCents + exchange.bankCents);
    else if (exchange.direction === 'paid') cashOut(exchange.occurredAt, exchange.cashCents + exchange.bankCents);
  }
  for await (const sale of ctx.db.query('sales')) {
    if (sale.status !== 'active') continue;
    summary.saleCount++;
    if (sale.paymentStatus === 'received') { summary.salesCents += sale.salePriceCents; summary.cashCents += sale.payment?.cashCents ?? 0; summary.transferCents += sale.payment?.transferCents ?? 0; cashIn(sale.payment?.receivedAt ?? sale.occurredAt, sale.salePriceCents); }
    else if (sale.paymentStatus === 'pending') summary.pendingCents += sale.salePriceCents;
    else summary.unknownCents += sale.salePriceCents;
    if (sale.paymentStatus !== 'received') diagnostic.unpaidSaleCount++;
    const item = await ctx.db.get(sale.itemId);
    const deposit = (sale.origin ?? item?.origin ?? (sale.consignmentId || item?.consignmentId ? 'consignment' : 'purchase')) === 'consignment';
    const netSales = sale.origin === 'supplier' && sale.taxRateBps !== undefined ? sale.salePriceCents - Math.round(sale.salePriceCents * sale.taxRateBps / (10000 + sale.taxRateBps)) : sale.salePriceCents;
    summary.vatCollectedCents += sale.salePriceCents - netSales;
    const cost = sale.costCents ?? item?.purchasePriceCents ?? 0;
    const margin = deposit ? sale.commissionCents ?? 0 : netSales - cost;
    if (deposit) { summary.commissions += margin; summary.consignmentSales += sale.salePriceCents; }
    else { summary.gains += Math.max(0, margin); summary.losses += Math.max(0, -margin); }
    tcgGroup(item).marginCents += margin;
    byOrigin[deposit ? 1 : 0].marginCents += margin;
    const day = bucket(sale.occurredAt); if (sale.paymentStatus === 'received') day.sales += sale.salePriceCents; day.gains += Math.max(0, margin); day.losses += Math.max(0, -margin);
    day.revenue += sale.salePriceCents; day.soldUnits += sale.quantity ?? 1;
    if (deposit) day.commissions += margin; else day.soldCost += cost;
    if (!deposit && !item?.excludedFromStockValuation) { day.stockDelta -= cost; day.unitsDelta -= sale.quantity ?? 1; }
  }
  for await (const gift of ctx.db.query('stockGifts')) {
    if (gift.cancelledAt !== undefined) continue;
    summary.giftCount++;
    const item = await ctx.db.get(gift.itemId);
    if (!item?.excludedFromStockValuation) bucket(gift.occurredAt).unitsDelta -= gift.quantity;
    if (gift.costCents === undefined) { summary.unknownGiftCostCount++; continue; }
    summary.giftLossCents += gift.costCents;
    summary.losses += gift.costCents;
    bucket(gift.occurredAt).losses += gift.costCents;
    if (!item?.excludedFromStockValuation) bucket(gift.occurredAt).stockDelta -= gift.costCents;
    tcgGroup(item).marginCents -= gift.costCents;
    byOrigin[0].marginCents -= gift.costCents;
  }
  for await (const payout of ctx.db.query('consignmentPayments')) { summary.depositorPayoutCents += payout.amountCents; cashOut(payout.occurredAt, payout.amountCents); }
  summary.cashAfterPurchasesCents = summary.salesCents - summary.purchaseCents;
  summary.cashFlowCents = summary.cashInCents - summary.cashOutCents;
  for await (const seller of ctx.db.query('sellers')) { const balance = await balanceRecord(ctx, seller); if (balance.hasDeposits) { summary.dueCents += Math.max(0, balance.balanceCents); summary.regularizationCents += Math.max(0, -balance.balanceCents); } }
  summary.net = summary.gains - summary.losses + summary.commissions;
  const expenses = (await ctx.db.query('dashboardCashEntries').collect()).filter(entry => entry.kind === 'expense' && entry.cancelledAt === undefined);
  const today = formatter.format(Date.now());
  const implied = impliedCapital([...days.values()], expenses, today);
  const recordedCash = [...days.values()].reduce((total, day) => day.key <= today ? total + day.cashIn - day.cashOut : total, 0);
  const expenseCents = expenses.reduce((total, entry) => entry.day <= today ? total + entry.amountCents : total, 0);
  const resultCents = recordedCash - expenseCents - summary.dueCents - summary.vatCollectedCents + summary.stockValueCents;
  const lines = {
    grossProfitCents: summary.net,
    unpaidSalesCents: -(summary.pendingCents + summary.unknownCents),
    expensesCents: -expenseCents,
    purchaseGapCents: -diagnostic.purchaseGapCents,
    exchangesCents: diagnostic.exchangeCents,
    depositorOverpaidCents: -summary.regularizationCents,
  };
  const explained = Object.values(lines).reduce((total, value) => total + value, 0);
  const capitalDiagnostic = {
    resultCents, ...lines, otherCents: resultCents - explained, collectionCents: diagnostic.excludedStockCostCents,
    unpaidSaleCount: diagnostic.unpaidSaleCount, unknownStockCostCount: summary.unknownStockCostCount,
    excludedStockUnits: summary.excludedStockUnits, unpricedStockUnits: diagnostic.unpricedStockUnits, giftCount: summary.giftCount,
    excludedItems: diagnostic.excludedItems.sort((a, b) => b.costCents - a.costCents).slice(0, 50),
    purchaseGaps: diagnostic.purchaseGaps.sort((a, b) => Math.abs(b.paidCents - b.itemsCents) - Math.abs(a.paidCents - a.itemsCents)).slice(0, 20),
  };
  // Charts only need the latest year; totals above are all-time.
  const since = Date.now() - 366 * 86400000;
  return { summary: { ...summary, impliedCapitalCents: implied.capitalCents, impliedCapitalDay: implied.lowestDay }, capitalDiagnostic, stockAging, byTcg, byOrigin, days: [...days.values()].filter(day => Date.parse(day.key) >= since).sort((a, b) => a.key.localeCompare(b.key)) };
} });

export const stockSeries = query({ args: { tcg: v.optional(v.string()), includeUnavailable: v.optional(v.boolean()) }, handler: async (ctx, args) => {
  await authenticate(ctx);
  if (args.tcg && !['all', 'pokemon', 'riftbound', 'other'].includes(args.tcg)) throw new Error('INVALID_FILTER');
  if (args.includeUnavailable) return seriesOptions(await ctx.db.query('items').collect(), args.tcg);
  const sources = new Map<string, Doc<'purchases'> | Doc<'consignments'> | null>();
  const rows: SeriesItem[] = [];
  for await (const item of ctx.db.query('items').withIndex('by_status', q => q.eq('status', 'available'))) {
    if (item.removedPurchaseId || (item.quantity ?? 1) <= 0) continue;
    const id = item.consignmentId ?? item.purchaseId;
    if (id && !sources.has(id)) sources.set(id, await ctx.db.get(id));
    const source = id ? sources.get(id) : null;
    if (item.consignmentId) {
      if (!source || ('flowVersion' in source && source.flowVersion === 2 && source.contractStatus !== 'signed')) continue;
    } else if (item.origin !== 'supplier' && (!source || !('status' in source) || source.status !== 'active')) continue;
    rows.push(item);
  }
  return seriesOptions(rows, args.tcg);
} });

export const stockFilterOptions=query({args:{},handler:async(ctx)=>{
 await authenticate(ctx);
 const [items,companies]=await Promise.all([ctx.db.query('items').collect(),ctx.db.query('gradingCompanies').collect()]);
 return {series:seriesOptions(items,'all'),companies:[...new Set([...items.map(i=>i.gradingCompany),...companies.map(c=>c.name)].filter((name):name is string=>!!name))].sort((a,b)=>a.localeCompare(b,'fr'))};
}});
