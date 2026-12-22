import { catalogImage } from '../../packages/domain/src/localCatalog';
import { v } from 'convex/values';
import { detailDefinition, resolvePublishedRecord, resolveDefinition } from './catalog';
/** Catalog linkage is optional. Validate new writes without touching archived snapshots. */
export async function assertCatalogLink(
  ctx: any,
  input: { catalogueReference?: any; catalogue?: any; language?: string; tcg?: string },
) {
  const ref = input.catalogueReference ?? input.catalogue;
  if (ref?.provider !== 'catalog') return;
  const gameId = input.tcg ?? 'pokemon';
  const source = await ctx.db
    .query('catalogSources')
    .withIndex('by_game', (q: any) => q.eq('gameId', gameId))
    .unique();
  if (source?.publishedVersion !== ref.catalogueVersion) {
    const version = await ctx.db
      .query('catalogImports')
      .withIndex('by_source_version', (q: any) =>
        q.eq('sourceId', gameId).eq('version', ref.catalogueVersion),
      )
      .unique();
    if (version?.status !== 'published') throw Error('CATALOG_VERSION_NOT_PUBLISHED');
  }
  const card = await resolvePublishedRecord(ctx, gameId, 'card', ref.cardId);
  if (
    !card ||
    card.setId !== ref.setId ||
    card.language !== ref.printedLanguage ||
    input.language !== card.language
  )
    throw Error('CATALOG_LINK_MISMATCH');
  if (ref.printingId) {
    const printing = await resolvePublishedRecord(ctx, gameId, 'printing', ref.printingId);
    if (!printing || printing.cardId !== card.id || printing.language !== card.language)
      throw Error('CATALOG_PRINTING_MISMATCH');
  }
}
export const marketLinksDefinition = {
  args: {
    gameId: v.string(),
    language: v.string(),
    provider: v.string(),
    cardId: v.string(),
    setId: v.optional(v.string()),
    variantId: v.optional(v.string()),
    printingId: v.optional(v.string()),
  },
  handler: async (ctx: any, args: any) => {
    let targetId = args.printingId ?? args.cardId;
    let targetKind = args.printingId ? 'printing' : 'card';
    if (args.provider === 'cardcorpus') {
      if (!args.setId) return { status: 'empty', items: [] };
      const externalId = JSON.stringify([
        args.setId,
        args.cardId,
        ...(args.variantId ? [args.variantId] : []),
      ]);
      const resolved = await resolveDefinition.handler(ctx, {
        gameId: args.gameId,
        language: args.language,
        provider: 'cardcorpus',
        externalId,
      });
      if (resolved.status !== 'ok') return { status: resolved.status, items: [] };
      targetId = resolved.item.id;
      targetKind = resolved.item.kind;
    } else if (args.provider !== 'catalog') throw Error('CATALOG_INVALID_PROVIDER');
    const source = await ctx.db
      .query('catalogSources')
      .withIndex('by_game', (q: any) => q.eq('gameId', args.gameId))
      .unique();
    if (!source?.publishedGeneration) return { status: 'unavailable', items: [] };
    const target = await resolvePublishedRecord(ctx, args.gameId, targetKind as any, targetId);
    if (!target || target.language !== args.language) return { status: 'empty', items: [] };
    if (args.provider === 'catalog' && args.printingId && target.cardId !== args.cardId)
      return { status: 'empty', items: [] };
    const refs = await ctx.db
      .query('catalogExternalRefs')
      .withIndex('by_target', (q: any) =>
        q
          .eq('generation', source.publishedGeneration)
          .eq('targetId', targetId)
          .eq('provider', 'cardmarket'),
      )
      .take(3);
    const ids = [...new Set(refs.map((r: any) => r.externalId))];
    if (ids.length !== 1) return { status: ids.length ? 'ambiguous' : 'empty', items: [] };
    const product = Number(ids[0]);
    if (!Number.isSafeInteger(product) || product <= 0) return { status: 'empty', items: [] };
    return {
      status: 'ok',
      items: [
        {
          product,
          scope: targetKind === 'printing' ? 'variant' : 'card',
          finish: target.finish ?? null,
          edition: target.edition ?? null,
          variant: target.variant ?? null,
          ...(refs[0]?.reverseHolo === true ? { reverseHolo: true } : {}),
        },
      ],
    };
  },
};
export const stockArgs = {
  cardId: v.string(),
  printingId: v.optional(v.string()),
  size: v.optional(v.number()),
  cursor: v.optional(v.union(v.string(), v.null())),
};
export function stockSize(args: any) {
  const size = args.size ?? 12;
  if (
    !Number.isInteger(size) ||
    size < 1 ||
    size > 48 ||
    args.cardId.length > 700 ||
    args.printingId?.length > 700 ||
    args.cursor?.length > 15000
  )
    throw Error('CATALOG_INVALID_QUERY');
  return size;
}

/** A deliberate stock edit, never a search/backfill heuristic. */
export const manualLinkArgs = {
  expectedRevision: v.number(),
  expectedProductRevision: v.optional(v.number()),
  action: v.union(v.literal('link'), v.literal('unlink')),
  gameId: v.optional(v.string()),
  cardId: v.optional(v.string()),
  printingId: v.optional(v.string()),
  catalogueVersion: v.optional(v.string()),
  language: v.optional(v.string()),
};
export function checkManualRevision(expected: number | undefined, current: number) {
  if (!Number.isSafeInteger(expected) || expected! < 0 || expected !== current)
    throw Error('REVISION_CONFLICT');
}
export async function manualCatalogTarget(ctx: any, args: any, product: any) {
  if (args.action === 'unlink') {
    if (['gameId','cardId','printingId','catalogueVersion','language'].some(key => args[key] !== undefined)) throw Error('CATALOG_INVALID_QUERY');
    return null;
  }
  if (!args.cardId || args.cardId.length > 700 || !args.catalogueVersion || args.catalogueVersion.length > 1500 || !args.language || args.language.length > 40 || (args.printingId?.length ?? 0) > 700)
    throw Error('CATALOG_INVALID_QUERY');
  if (!['pokemon', 'riftbound'].includes(args.gameId) || (product.tcg && args.gameId !== product.tcg)) throw Error('CATALOG_LINK_MISMATCH');
  const source = await ctx.db.query('catalogSources').withIndex('by_game', (q: any) => q.eq('gameId', args.gameId)).unique();
  if (!source?.publishedGeneration || source.publishedVersion !== args.catalogueVersion)
    throw Error('CATALOG_VERSION_NOT_PUBLISHED');
  const card = await resolvePublishedRecord(ctx, args.gameId, 'card', args.cardId);
  if (!card || card.gameId !== args.gameId || card.language !== args.language || !card.setId) throw Error('CATALOG_LINK_MISMATCH');
  if (product.language && product.language !== card.language && !(product.language === 'zh' && ['zh-Hans', 'zh-Hant'].includes(card.language)))
    throw Error('CATALOG_LINK_MISMATCH');
  const target = args.printingId ? await resolvePublishedRecord(ctx, args.gameId, 'printing', args.printingId) : card;
  if (!target || (args.printingId && (target.cardId !== card.id || target.gameId !== args.gameId || target.setId !== card.setId || target.language !== card.language)))
    throw Error('CATALOG_PRINTING_MISMATCH');
  // Public detail hydrates image references from the exact selected target's asset.
  const response = await detailDefinition.handler(ctx, {gameId: args.gameId, language: card.language, kind: args.printingId ? 'printing' : 'card', id: target.id, size: 1});
  return {
    reference: { provider: 'catalog' as const, cardId: card.id, setId: card.setId, printedLanguage: card.language, catalogueVersion: source.publishedVersion, ...(args.printingId ? { printingId: target.id } : {}) },
    language: card.language,
    gameId: args.gameId,
    imageUrl: catalogImage(response.item, 480),
  };
}
