import type { CatalogueReference } from '../../../../../packages/domain/src/cardCatalogue';
import type { CatalogPage, CatalogRecord } from '../../../../../packages/domain/src/localCatalog';
export type ManualCatalogItem = {
  _id: string;
  name: string;
  identifier?: string;
  series?: string;
  tcg?: string;
  language?: string;
  revision?: number;
  productRevision?: number;
  catalogueReference?: CatalogueReference;
  catalogueCardId?: string;
  catalogueSetId?: string;
};
export function mappingLanguages(language: string | undefined, available: readonly string[]) {
  if (language === 'zh')
    return available.filter((value) => value === 'zh-Hans' || value === 'zh-Hant');
  if (language) return [language];
  return available.filter((value) => value !== 'zh' && value !== 'all');
}
export function manualCatalogLinkPayload(
  item: ManualCatalogItem,
  card: CatalogRecord,
  version: string,
  printing?: CatalogRecord,
) {
  const gameId = item.tcg ?? card.gameId;
  if (
    !['pokemon', 'riftbound'].includes(gameId) ||
    card.gameId !== gameId ||
    !card.setId ||
    !version ||
    !card.language ||
    (item.language &&
      item.language !== card.language &&
      !(item.language === 'zh' && ['zh-Hans', 'zh-Hant'].includes(card.language)))
  )
    throw new Error('La carte choisie ne correspond pas au jeu ou à la langue de cet article.');
  if (
    printing &&
    (printing.kind !== 'printing' ||
      printing.cardId !== card.id ||
      printing.setId !== card.setId ||
      printing.language !== card.language ||
      printing.gameId !== gameId)
  )
    throw new Error('Cette variante ne correspond pas à la carte choisie.');
  return {
    action: 'link' as const,
    itemId: item._id,
    expectedRevision: item.revision ?? 0,
    ...(item.productRevision === undefined
      ? {}
      : { expectedProductRevision: item.productRevision }),
    gameId,
    language: card.language,
    cardId: card.id,
    catalogueVersion: version,
    ...(printing ? { printingId: printing.id } : {}),
  };
}
export function manualCatalogUnlinkPayload(item: ManualCatalogItem) {
  return {
    action: 'unlink' as const,
    itemId: item._id,
    expectedRevision: item.revision ?? 0,
    ...(item.productRevision === undefined
      ? {}
      : { expectedProductRevision: item.productRevision }),
  };
}
export function manualCatalogLinkError(reason: unknown) {
  const code = reason && typeof reason === 'object' && 'code' in reason ? String(reason.code) : '';
  if (code === 'REVISION_CONFLICT')
    return 'Cet article a été modifié. Actualisez-le avant de refaire votre choix.';
  if (code === 'CATALOG_VERSION_NOT_PUBLISHED')
    return 'Le catalogue a été mis à jour. Actualisez l’article puis recherchez à nouveau la carte.';
  if (code === 'CATALOG_PRINTING_MISMATCH')
    return 'La variante ne correspond plus à la carte choisie. Actualisez puis vérifiez votre sélection.';
  if (code === 'CATALOG_LINK_MISMATCH')
    return 'La carte choisie ne correspond pas au jeu ou à la langue de cet article.';
  if (['ITEM_UNAVAILABLE', 'ITEM_NOT_FOUND', 'PRODUCT_NOT_FOUND'].includes(code))
    return 'Cet article n’est plus disponible pour cette modification. Actualisez sa fiche.';
  const status =
    reason && typeof reason === 'object' && 'status' in reason ? reason.status : undefined;
  if (status === 401)
    return 'Votre session a expiré. Reconnectez-vous puis actualisez cet article.';
  if (status === 403)
    return 'Vous n’avez pas accès à cet article. Actualisez la page avec le bon compte.';
  return 'Impossible de confirmer l’association. Actualisez l’article pour vérifier son état avant de réessayer.';
}

/** Filtered indexes may produce empty pages. Bound each user action, never drop its continuation. */
export async function searchManualCatalogPage(
  fetchPage: (cursor?: string) => Promise<CatalogPage>,
  initialCursor?: string,
  isActive: () => boolean = () => true,
): Promise<CatalogPage> {
  const seen = new Set<string>();
  if (initialCursor) seen.add(initialCursor);
  let cursor = initialCursor;
  let version: string | undefined;
  for (let count = 0; count < 8; count++) {
    if (!isActive()) throw new Error('SEARCH_CANCELLED');
    const page = await fetchPage(cursor);
    if (!isActive()) throw new Error('SEARCH_CANCELLED');
    if (version && page.version && version !== page.version)
      throw new Error('CATALOG_VERSION_CHANGED');
    version ??= page.version;
    if (page.nextCursor && seen.has(page.nextCursor)) throw new Error('CATALOG_REPEATED_CURSOR');
    if (
      page.items.length ||
      !page.nextCursor ||
      !['ok', 'empty'].includes(page.status) ||
      count === 7
    )
      return page;
    seen.add(page.nextCursor);
    cursor = page.nextCursor;
  }
  throw new Error('CATALOG_SEARCH_LIMIT');
}
