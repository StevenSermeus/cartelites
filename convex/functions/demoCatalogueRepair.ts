/** Admin-only fixture maintenance. Invoked by the explicit loopback-only repair script. */
import { v } from 'convex/values';
import { internalQuery } from './_generated/server';
import { internalMutation } from './stockSearch';

export const inspect = internalQuery({ args: {}, handler: async (ctx) => {
  const purchases = (await ctx.db.query('purchases').collect()).filter((p) => /^DEMO-\d{5}$/.test(p.reference));
  return Promise.all(purchases.map(async (purchase) => ({
    purchase,
    items: await ctx.db.query('items').withIndex('by_purchase', (q) => q.eq('purchaseId', purchase._id)).collect(),
    receipts: await ctx.db.query('signedReceipts').withIndex('by_target', (q) => q.eq('kind', 'purchase').eq('targetId', purchase._id)).collect(),
  })));
}});

export const repair = internalMutation({ args: {
  purchaseId: v.id('purchases'), reference: v.string(), purchaseOperationId: v.string(),
  rows: v.array(v.object({ itemId: v.id('items'), operationId: v.string(),
    name: v.string(), series: v.string(), identifier: v.string(),
    catalogueCardId: v.string(), catalogueSetId: v.string(), catalogueImageUrl: v.string(),
  })),
}, handler: async (ctx, args) => {
  const purchase = await ctx.db.get(args.purchaseId);
  if (!purchase || !/^DEMO-\d{5}$/.test(args.reference) || purchase.reference !== args.reference ||
      purchase.operationId !== args.purchaseOperationId || !['active', 'pending'].includes(purchase.status))
    throw new Error('DEMO_PURCHASE_IDENTITY_MISMATCH');
  const receipts = await ctx.db.query('signedReceipts').withIndex('by_target', (q) => q.eq('kind', 'purchase').eq('targetId', purchase._id)).collect();
  // Even prepared documents may contain fixed snapshots: leave the entire purchase alone.
  if (receipts.length) return { updated: 0, skipped: args.rows.length, reason: 'document-exists' };
  let updated = 0, skipped = 0;
  for (const row of args.rows) {
    const item = await ctx.db.get(row.itemId);
    if (!item || item.purchaseId !== purchase._id || item.ownerId !== purchase.ownerId || item.operationId !== row.operationId)
      throw new Error('DEMO_ITEM_IDENTITY_MISMATCH');
    const sales = await ctx.db.query('sales').withIndex('by_item_status', (q) => q.eq('itemId', item._id)).collect();
    if (item.status !== 'available' || sales.length || item.removedPurchaseId || item.consignmentId ||
        (item.origin && item.origin !== 'purchase')) { skipped++; continue; }
    if (!row.catalogueImageUrl.startsWith('https://assets.tcgdex.net/fr/')) throw new Error('INVALID_TCGDEX_ARTWORK');
    await ctx.db.patch(item._id, {
      name: row.name, tcg: 'pokemon', series: row.series, identifier: row.identifier, language: 'fr',
      catalogueCardId: row.catalogueCardId, catalogueSetId: row.catalogueSetId, catalogueImageUrl: row.catalogueImageUrl,
    });
    updated++;
  }
  return { updated, skipped };
}});
