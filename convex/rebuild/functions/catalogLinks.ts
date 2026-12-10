import { catalogImage } from '../../../packages/domain/src/localCatalog';
import { query, internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { marketLinksDefinition, stockArgs, stockSize } from '../../shared/catalogLinks';
import { resolveDefinition, resolvePublishedRecord } from '../../shared/catalog';
import { createPublicReader } from './publicCatalogue';
export const marketLinks = query(marketLinksDefinition);
export const stock = query({
  args: stockArgs,
  handler: async (ctx, args) => {
    const size = stockSize(args);
    if (
      await ctx.db
        .query('migrationRuns')
        .withIndex('by_status', (q) => q.eq('status', 'importing'))
        .first()
    )
      return { status: 'unavailable', items: [], nextCursor: null };
    let state: any = {
      cardId: args.cardId,
      printingId: args.printingId ?? null,
      productsCursor: null,
      productsDone: false,
      productId: null,
      stockCursor: null,
    };
    if (args.cursor) {
      try {
        state = JSON.parse(args.cursor);
      } catch {
        throw Error('CATALOG_INVALID_CURSOR');
      }
      if (
        !state ||
        state.cardId !== args.cardId ||
        state.printingId !== (args.printingId ?? null) ||
        typeof state.productsDone !== 'boolean' ||
        ![state.productsCursor, state.productId, state.stockCursor].every(
          (x) => x === null || typeof x === 'string',
        )
      )
        throw Error('CATALOG_INVALID_CURSOR');
    }
    if (!state.productId) {
      if (state.productsDone) return { status: 'empty', items: [], nextCursor: null };
      const products = await ctx.db
        .query('products')
        .withIndex('by_catalog_card', (q) => q.eq('catalogue.cardId', args.cardId))
        .paginate({ numItems: 1, cursor: state.productsCursor });
      const selected = products.page[0];
      if (!selected)
        return {
          status: 'empty',
          items: [],
          nextCursor: products.isDone
            ? null
            : JSON.stringify({ ...state, productsCursor: products.continueCursor }),
        };
      return {
        status: 'ok',
        items: [],
        nextCursor: JSON.stringify({
          ...state,
          productsCursor: products.continueCursor,
          productsDone: products.isDone,
          productId: selected._id,
          stockCursor: null,
        }),
      };
    }
    const productId = ctx.db.normalizeId('products', state.productId);
    if (!productId) throw Error('CATALOG_INVALID_CURSOR');
    const product = await ctx.db.get(productId);
    if (!product) throw Error('CATALOG_STOCK_CURSOR_STALE');
    if (product.catalogue?.cardId !== args.cardId) throw Error('CATALOG_INVALID_CURSOR');
    const after = () =>
      state.productsDone ? null : JSON.stringify({ ...state, productId: null, stockCursor: null });
    if (
      product.catalogue.provider !== 'catalog' ||
      (args.printingId && product.catalogue.printingId !== args.printingId)
    )
      return { status: 'ok', items: [], nextCursor: after() };
    const page = await ctx.db
      .query('stockItems')
      .withIndex('by_product', (q) => q.eq('productId', product!._id))
      .paginate({ numItems: size, cursor: state.stockCursor });
    const reader = createPublicReader(ctx),
      items = [];
    for (const row of page.page) {
      const candidate = await reader.candidate(row);
      if (!candidate) continue;
      const item = candidate.row;
      items.push({
        id: item.id,
        name: item.name,
        condition: item.condition,
        language: item.language,
        quantity: item.quantity,
        priceCents: item.salePriceCents,
        gradingCompany: item.gradingCompany,
        gradingGrade: item.gradingGrade,
        imageUrl: item.catalogueImageUrl,
      });
    }
    return {
      status: 'ok',
      items,
      nextCursor: page.isDone
        ? after()
        : JSON.stringify({ ...state, productId: product._id, stockCursor: page.continueCursor }),
    };
  },
});
export const backfill = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    if (args.cursor && args.cursor.length > 15000) throw Error('CATALOG_INVALID_CURSOR');
    const page = await ctx.db
      .query('products')
      .paginate({ numItems: 20, cursor: args.cursor ?? null });
    const items = [];
    let linked = 0;
    for (const row of page.page) {
      const ref = row.catalogue;
      let reason = 'manual';
      if (ref?.provider === 'catalog') reason = 'already-linked';
      else if (ref && ['cardcorpus', 'tcgdex'].includes(ref.provider ?? '') && ref.cardId) {
        const language = ref.printedLanguage ?? row.language;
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
                provider: 'catalog',
                cardId: card.id,
                setId: card.setId,
                printedLanguage: language,
                catalogueVersion: result.version,
                imageUrl: catalogImage(target, 480),
                ...(target.kind === 'printing' ? { printingId: target.id } : {}),
              };
              if (args.dryRun === false)
                await ctx.db.patch(row._id, {
                  catalogue: next,
                  catalogueLinkProvenance:
                    row.catalogueLinkProvenance ??
                    JSON.stringify({ reference: ref, linkedAt: Date.now() }),
                  updatedAt: Date.now(),
                  revision: (row.revision ?? 0) + 1,
                });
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


import { transaction } from './transaction';
import { actor, audit } from './domain';
import { manualLinkArgs, checkManualRevision, manualCatalogTarget } from '../../shared/catalogLinks';
export const manualLink = transaction({
  args: { itemId: v.id('stockItems'), ...manualLinkArgs },
  handler: async (ctx, args) => {
    const by = await actor(ctx, true);
    const item = await ctx.db.get(args.itemId);
    if (!item) throw Error('ITEM_NOT_FOUND');
    if (item.status !== 'available' || item.quantity <= 0) throw Error('ITEM_UNAVAILABLE');
    checkManualRevision(args.expectedRevision, item.revision ?? 1);
    const product = await ctx.db.get(item.productId);
    if (!product || product.type !== 'card') throw Error('PRODUCT_NOT_FOUND');
    checkManualRevision(args.expectedProductRevision, product.revision ?? 1);
    const target = await manualCatalogTarget(ctx, args, product);
    const previous = product.catalogue;
    await ctx.db.patch(product._id, {
      catalogue: target ? {...target.reference, imageUrl: target.imageUrl} : undefined,
      catalogueLinkProvenance: product.catalogueLinkProvenance ?? JSON.stringify({reference: previous, language: product.language, actor: by, linkedAt: Date.now(), method: 'manual'}),
      ...(target ? {language: target.language, tcg: target.gameId} : {}),
      updatedAt: Date.now(), updatedBy: by, revision: (product.revision ?? 1) + 1,
    });
    await ctx.db.patch(item._id, {updatedAt: Date.now(), updatedBy: by, revision: (item.revision ?? 1) + 1});
    await audit(ctx, by, {table: 'products', id: product._id}, 'catalogue.manually-' + (target ? 'linked' : 'unlinked'), {previous, next: target?.reference, stockItemId: item._id});
    return {id: item._id, revision: (item.revision ?? 1) + 1, productRevision: (product.revision ?? 1) + 1};
  },
});
