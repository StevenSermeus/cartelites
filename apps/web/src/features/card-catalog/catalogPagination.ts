import type { CatalogPage } from '../../../../../packages/domain/src/localCatalog';

/** Preserve the server's collector/relevance order, including across page boundaries. */
export function appendCatalogPage(
  current: CatalogPage,
  next: CatalogPage,
  requestedCursor: string,
): CatalogPage {
  if (next.nextCursor === requestedCursor)
    throw new Error('La suite du catalogue est indisponible. Réessayez.');
  if (current.version && next.version && current.version !== next.version)
    throw new Error('Le catalogue a été mis à jour. Actualisez la page pour continuer.');
  const seen = new Set(current.items.map((item) => item.id));
  const additions = next.items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return {
    ...current,
    status: current.items.length + additions.length > 0 ? 'ok' : next.status,
    nextCursor: next.nextCursor,
    items: [...current.items, ...additions],
  };
}
