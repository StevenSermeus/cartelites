import { catalogImage } from '../../packages/domain/src/localCatalog';
import { query } from './_generated/server';
import { internalMutation, mutation } from './stockSearch';
import { v } from 'convex/values';
import { marketLinksDefinition, stockArgs, stockSize } from '../shared/catalogLinks';
import { resolveDefinition, resolvePublishedRecord } from '../shared/catalog';
export const marketLinks = query(marketLinksDefinition);
/** Same eligibility rules as operations.publicProduct; photos/private records are not loaded. */
async function eligible(ctx: any, item: any) {
  if (
    item.removedPurchaseId ||
    (item.quantity ?? 1) <= 0 ||
    item.status !== 'available' ||
    item.hiddenFromCatalogue ||
    item.askingPriceCents === undefined
  )
    return false;
  if (item.consignmentId) {
    const dossier = await ctx.db.get(item.consignmentId);
    return !!dossier && (dossier.flowVersion !== 2 || dossier.contractStatus === 'signed');
  }
  if (item.origin === 'supplier') return (item.quantity ?? 0) > 0;
  return item.purchaseId && (await ctx.db.get(item.purchaseId))?.status === 'active';
}
export const stock = query({
  args: stockArgs,
  handler: async (ctx, args) => {
    const size = stockSize(args);
    const page = await ctx.db
      .query('items')
      .withIndex('by_catalog_card', (q) => q.eq('catalogueReference.cardId', args.cardId))
      .paginate({ numItems: size, cursor: args.cursor ?? null });
    const items = [];
    for (const row of page.page) {
      const ref = row.catalogueReference;
      if (
        ref?.provider !== 'catalog' ||
        (args.printingId && ref.printingId !== args.printingId) ||
        !(await eligible(ctx, row))
      )
        continue;
      items.push({
        id: row._id,
        name: row.name,
        condition: row.condition,
        language: row.language,
        quantity: row.quantity ?? 1,
        ...(row.priceVisible === false ? {} : { priceCents: row.askingPriceCents }),
        gradingCompany: row.gradingCompany,
        gradingGrade: row.gradingGrade,
        imageUrl: row.catalogueImageUrl,
      });
    }
    return {
      status: items.length ? 'ok' : page.isDone ? 'empty' : 'ok',
      items,
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});
export const backfill = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    if (args.cursor && args.cursor.length > 15000) throw Error('CATALOG_INVALID_CURSOR');
    const page = await ctx.db
      .query('items')
      .paginate({ numItems: 20, cursor: args.cursor ?? null });
    const items = [];
    let linked = 0;
    for (const row of page.page) {
      const ref =
        row.catalogueReference ??
        (row.catalogueCardId
          ? {
              provider: 'tcgdex',
              cardId: row.catalogueCardId,
              setId: row.catalogueSetId,
              printedLanguage: row.language,
            }
          : undefined);
      let reason = 'manual';
      if (ref?.provider === 'catalog') reason = 'already-linked';
      else if (ref) {
        const language = ref.printedLanguage;
        if (!language || language === 'zh' || row.language !== language)
          reason = 'ambiguous-language';
        else {
          const externalId =
            ref.provider === 'cardcorpus'
              ? JSON.stringify([ref.setId, ref.cardId, ...(ref.variantId ? [ref.variantId] : [])])
              : ref.cardId;
          const result: any = await resolveDefinition.handler(ctx, {
            gameId: row.tcg ?? 'pokemon',
            language,
            provider: ref.provider,
            externalId,
          });
          reason = result.status;
          if (result.status === 'ok') {
            const target = result.item;
            const card =
              target.kind === 'card'
                ? target
                : target.kind === 'printing'
                  ? await resolvePublishedRecord(ctx, row.tcg ?? 'pokemon', 'card', target.cardId)
                  : null;
            if (!card || card.language !== language) reason = 'inconsistent';
            else {
              const next = {
                provider: 'catalog' as const,
                cardId: card.id,
                setId: card.setId,
                printedLanguage: language,
                catalogueVersion: result.version,
                ...(target.kind === 'printing' ? { printingId: target.id } : {}),
              };
              if (args.dryRun === false) {
                await ctx.db.patch(row._id, {
                  catalogueReference: next,
                  catalogueImageUrl: catalogImage(target, 480),
                  catalogueCardId: undefined,
                  catalogueSetId: undefined,
                  catalogueLinkProvenance:
                    row.catalogueLinkProvenance ??
                    JSON.stringify({
                      reference: row.catalogueReference,
                      cardId: row.catalogueCardId,
                      setId: row.catalogueSetId,
                      imageUrl: row.catalogueImageUrl,
                      linkedAt: Date.now(),
                    }),
                  revision: (row.revision ?? 0) + 1,
                });
              }
              linked++;
              reason = args.dryRun === false ? 'linked' : 'would-link';
            }
          }
        }
      }
      items.push({ id: row._id, reason });
    }
    return {
      dryRun: args.dryRun !== false,
      processed: page.page.length,
      linked,
      items,
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});


import { stockOwner } from './stockLedger';
import { manualLinkArgs, checkManualRevision, manualCatalogTarget } from '../shared/catalogLinks';
export const manualLink = mutation({
  args: { itemId: v.id('items'), ...manualLinkArgs },
  handler: async (ctx, args) => {
    const actor = await stockOwner(ctx);
    const item = await ctx.db.get(args.itemId);
    if (!item) throw Error('ITEM_NOT_FOUND');
    if (item.status !== 'available' || (item.quantity ?? 1) <= 0 || item.removedPurchaseId || (item.productType && item.productType !== 'card')) throw Error('ITEM_UNAVAILABLE');
    checkManualRevision(args.expectedRevision, item.revision ?? 0);
    if (args.expectedProductRevision !== undefined) checkManualRevision(args.expectedProductRevision, item.revision ?? 0);
    const target = await manualCatalogTarget(ctx, args, item);
    const provenance = item.catalogueLinkProvenance ?? JSON.stringify({reference: item.catalogueReference, cardId: item.catalogueCardId, setId: item.catalogueSetId, imageUrl: item.catalogueImageUrl, language: item.language, actor, linkedAt: Date.now(), method: 'manual'});
    await ctx.db.patch(item._id, {
      catalogueReference: target?.reference,
      catalogueImageUrl: target?.imageUrl,
      catalogueCardId: undefined,
      catalogueSetId: undefined,
      catalogueLinkProvenance: provenance,
      ...(target ? {language: target.language, tcg: target.gameId} : {}),
      revision: (item.revision ?? 0) + 1,
    });
    return { id: item._id, revision: (item.revision ?? 0) + 1 };
  },
});
