import { productCatalogue } from '../shared/catalogueReference';
import { assertCatalogLink } from '../shared/catalogLinks';
import { ConvexError, v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { query } from './_generated/server';
import { mutation } from './itemActivity';
import { requireLiveSession } from './sessionGuard';
import { checkReplay, consume, validDate } from './stockLedger';
import { allocateExchangeCost, exchangeTotals } from '../../packages/domain/src/exchange';
import { exchangeLine } from './exchangeValidators';
import type { Doc } from './_generated/dataModel';
const representativeValidator = v.object({ name: v.string(), capacity: v.string() });
const validRepresentative = (value: { name: string; capacity: string } | undefined) =>
  !!value?.name.trim() &&
  !!value.capacity.trim() &&
  value.name.length <= 200 &&
  value.capacity.length <= 200;
const invalid = (message: string): never => {
  throw new ConvexError({ code: 'INVALID_EXCHANGE', message });
};
export const create = mutation({
  args: {
    representative: v.optional(representativeValidator),
    operationId: v.string(),
    sellerId: v.id('sellers'),
    occurredAt: v.number(),
    outgoing: v.array(exchangeLine),
    incoming: v.array(exchangeLine),
    direction: v.union(v.literal('none'), v.literal('received'), v.literal('paid')),
    cashCents: v.number(),
    bankCents: v.number(),
  },
  handler: async (ctx, args) => {
    const ownerId = await requireLiveSession(ctx);
    if (!args.operationId.trim() || args.operationId.length > 100)
      invalid('Clé d’opération invalide.');
    const prior = checkReplay(
      await ctx.db
        .query('exchanges')
        .withIndex('by_owner_operation', (q) =>
          q.eq('ownerId', ownerId).eq('operationId', args.operationId),
        )
        .unique(),
      args,
    );
    if (prior) return prior._id;
    try {
      validDate(args.occurredAt);
      exchangeTotals(args.outgoing, args.incoming, args.direction, args.cashCents, args.bankCents);
    } catch (e) {
      invalid(e instanceof Error ? e.message : 'Échange invalide.');
    }
    const client = await ctx.db.get(args.sellerId);
    if (!client || !client.name.trim()) return invalid('Client obligatoire.');
    if ((client.vatNumber || args.representative) && !validRepresentative(args.representative))
      invalid('Indiquez le nom et la fonction du représentant de l’entreprise.');
    if (new Set(args.outgoing.map((l) => l.itemId)).size !== args.outgoing.length)
      invalid('Article donné en double.');
    if (args.incoming.some((l) => l.itemId))
      invalid('Les articles reçus doivent être de nouvelles entrées.');
    for (const entry of args.incoming) {
      productCatalogue(entry);
      await assertCatalogLink(ctx, entry);
    }
    const outgoing: Doc<'exchanges'>['outgoing'] = [];
    for (const entry of args.outgoing) {
      const item = entry.itemId ? await ctx.db.get(entry.itemId) : null;
      if (!item || item.status !== 'available' || item.origin === 'consignment')
        return invalid('Article indisponible ou en dépôt-vente.');
      if (item.purchaseId && (await ctx.db.get(item.purchaseId))?.status !== 'active')
        invalid('Rachat non validé.');
      if (args.occurredAt < item.purchaseOccurredAt)
        invalid('Date antérieure à l’entrée en stock.');
      let allocations: NonNullable<Doc<'exchanges'>['outgoing'][number]['allocations']> = [];
      if (item.origin === 'supplier') {
        try {
          allocations = await consume(ctx, item, entry.quantity, args.occurredAt);
        } catch {
          invalid('Quantité indisponible à cette date.');
        }
      } else {
        if (entry.quantity !== 1) invalid('Quantité indisponible.');
        if (item.purchasePriceCents == null)
          invalid('Complétez le coût de revient de cet article avant l’échange.');
        await ctx.db.patch(item._id, { status: 'sold' });
      }
      const costCents =
        item.origin === 'supplier'
          ? allocations.reduce((n, a) => n + a.costCents, 0)
          : item.purchasePriceCents!;
      if (!Number.isSafeInteger(costCents) || costCents < 0) invalid('Coût de revient invalide.');
      outgoing.push({
        ...entry,
        name: item.name,
        series: item.series,
        identifier: item.identifier,
        productType: item.productType ?? 'card',
        vatRegime: item.vatRegime,
        taxRateBps: item.taxRateBps,
        askingPriceCents: item.askingPriceCents,
        sourceExchangeId: item.exchangeId,
        allocations,
        costCents,
      });
    }
    const outgoingCostCents = outgoing.reduce((n, l) => n + l.costCents, 0);
    let allocation;
    try {
      allocation = allocateExchangeCost(
        outgoingCostCents,
        args.direction,
        args.cashCents + args.bankCents,
        args.incoming.map((l) => l.valueCents),
      );
    } catch (e) {
      return invalid(e instanceof Error ? e.message : 'Coût invalide.');
    }
    const { name, email, phone, address, vatNumber } = client;
    const incoming = args.incoming.map((entry, index) => ({
      ...entry,
      costCents: allocation.costs[index],
    }));
    const id = await ctx.db.insert('exchanges', {
      ...args,
      representative: args.representative
        ? { name: args.representative.name.trim(), capacity: args.representative.capacity.trim() }
        : undefined,
      outgoing,
      incoming,
      outgoingCostCents,
      transferredCostCents: allocation.transferredCostCents,
      realizedGainCents: allocation.realizedGainCents,
      ownerId,
      operationDigest: JSON.stringify(args),
      reference: `ECH-${args.operationId}`,
      client: { name, email, phone, address, vatNumber },
      createdAt: Date.now(),
    });
    for (let index = 0; index < incoming.length; index++) {
      const entry = incoming[index];
      const itemId = await ctx.db.insert('items', {
        ownerId,
        operationId: `${args.operationId}:${index}`,
        exchangeId: id,
        tradeValueCents: entry.valueCents,
        origin: 'supplier',
        productType: entry.productType ?? 'card',
        name: entry.name.trim(),
        series: entry.series,
        identifier: entry.identifier,
        tcg: entry.tcg,
        language: entry.language,
        catalogueReference: entry.catalogueReference,
        catalogueImageUrl: entry.catalogueImageUrl,
        quantity: entry.quantity,
        purchaseOccurredAt: args.occurredAt,
        askingPriceCents: entry.askingPriceCents,
        vatRegime: entry.vatRegime ?? 'margin',
        taxRateBps: entry.vatRegime === 'other' ? (entry.taxRateBps ?? 0) : 0,
        status: 'available',
        createdAt: Date.now(),
      });
      incoming[index] = { ...entry, itemId };
      await ctx.db.insert('stockLots', {
        itemId,
        received: entry.quantity,
        remaining: entry.quantity,
        totalCostCents: entry.costCents,
        remainingCostCents: entry.costCents,
        occurredAt: args.occurredAt,
        taxRateBps: entry.vatRegime === 'other' ? (entry.taxRateBps ?? 0) : 0,
        createdAt: Date.now(),
      });
    }
    await ctx.db.patch(id, { incoming });
    return id;
  },
});
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireLiveSession(ctx);
    return ctx.db.query('exchanges').order('desc').paginate(args.paginationOpts);
  },
});
export const get = query({
  args: { id: v.id('exchanges') },
  handler: async (ctx, { id }) => {
    await requireLiveSession(ctx);
    const row = await ctx.db.get(id);
    if (!row)
      throw new ConvexError({ code: 'EXCHANGE_NOT_FOUND', message: 'Échange introuvable.' });
    return row;
  },
});

export const updateRepresentative = mutation({
  args: { id: v.id('exchanges'), representative: representativeValidator },
  handler: async (ctx, { id, representative }) => {
    await requireLiveSession(ctx);
    const exchange = await ctx.db.get(id);
    if (!exchange) return invalid('Échange introuvable.');
    if (exchange.signedReceiptId)
      return invalid('Le représentant d’un échange signé ne peut plus être modifié.');
    if (!validRepresentative(representative))
      return invalid('Indiquez le nom et la fonction du représentant de l’entreprise.');
    await ctx.db.patch(id, {
      representative: {
        name: representative.name.trim(),
        capacity: representative.capacity.trim(),
      },
    });
    return id;
  },
});
