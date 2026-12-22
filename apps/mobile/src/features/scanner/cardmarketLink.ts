import type { CatalogueCard } from '@tcg-marge/domain';
import {
  cardmarketMappedProduct,
  cardmarketMappingQuery,
} from '../../../../../packages/domain/src/cardmarketLinks';

export {
  cardmarketOfferFilters,
  cardmarketProductUrl,
  cardmarketSearchUrl,
} from '../../../../../packages/domain/src/cardmarketLinks';

export type CardmarketProduct = { product: number; reverseHolo?: true; scope: 'variant' | 'card' };
const object = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
const productId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Never choose the first of several products or substitute another variant. */
export function cardmarketProduct(card: CatalogueCard, data: unknown): CardmarketProduct | null {
  const ref = card.reference;
  if (ref.provider !== 'cardcorpus') return null;
  const root = object(data);
  if (root?.set !== ref.setId) return null;
  const entry = object(object(root.cards)?.[ref.cardId]);
  if (!entry) return null;
  if (ref.variantId) {
    const variant = object(object(entry.variants)?.[ref.variantId]);
    const market = object(variant?.cardmarket);
    if (!productId(market?.product)) return null;
    return {
      product: market.product,
      scope: 'variant',
      ...(market.reverseHolo === true ? { reverseHolo: true } : {}),
    };
  }
  const ids = entry.cardmarket;
  if (!Array.isArray(ids) || !ids.length || !ids.every(productId)) return null;
  const unique = [...new Set(ids)];
  return unique.length === 1 ? { product: unique[0], scope: 'card' } : null;
}

/** Resolve only verified imported mappings through the configured shop instance. */
export async function resolveCardmarketProduct(
  card: CatalogueCard,
  signal: AbortSignal,
  transport: (path: string, init?: RequestInit) => Promise<Response> = async (path, init) =>
    (await import('../../auth/session')).instanceFetch(path, init),
): Promise<CardmarketProduct | null> {
  const params = cardmarketMappingQuery(card.reference);
  if (!params) return null;
  if (signal.aborted) throw new Error('Recherche annulée');
  const response = await transport('/card-catalog/market-links?' + params, { signal });
  if (signal.aborted) throw new Error('Recherche annulée');
  if (!response.ok) throw new Error('Correspondance Cardmarket indisponible');
  return cardmarketMappedProduct(card.reference, await response.json());
}
