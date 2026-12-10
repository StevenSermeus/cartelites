import type { CatalogueCard } from '@tcg-marge/domain';

/** A catalogue search, never an invented product URL. Keep LV.X as part of the name. */
export function cardmarketSearchUrl(card: CatalogueCard, nameOnly = false): string {
  const name = card.name
    .replace(/\b(?:lv\.?|level|niveau|niv\.?)\s*\d+\b/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const number = card.printedNumber.split('/')[0].trim().replace(/^#\s*/, '');
  const query = [name || card.name.trim(), nameOnly ? '' : number].filter(Boolean).join(' ');
  return `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(query)}`;
}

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

// Product-link recipe published in https://pokemon.cardcorpus.com/v1/index.json.
export function cardmarketProductUrl(product: number): string {
  if (!productId(product)) throw new Error('Identifiant Cardmarket invalide');
  return `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${product}`;
}

/** Resolve only verified imported mappings through the configured shop instance. */
export async function resolveCardmarketProduct(
  card: CatalogueCard,
  signal: AbortSignal,
  transport: (path: string, init?: RequestInit) => Promise<Response> = async (path, init) =>
    (await import('../../auth/session')).instanceFetch(path, init),
): Promise<CardmarketProduct | null> {
  const ref = card.reference;
  if (ref.provider !== 'cardcorpus' && ref.provider !== 'catalog') return null;
  const params = new URLSearchParams({
    gameId: 'pokemon',
    language: ref.printedLanguage,
    provider: ref.provider,
    setId: ref.setId,
    cardId: ref.cardId,
  });
  if (ref.provider === 'cardcorpus' && ref.variantId) params.set('variantId', ref.variantId);
  if (ref.provider === 'catalog' && ref.printingId) params.set('printingId', ref.printingId);
  if (signal.aborted) throw new Error('Recherche annulée');
  const response = await transport('/card-catalog/market-links?' + params, { signal });
  if (signal.aborted) throw new Error('Recherche annulée');
  if (!response.ok) throw new Error('Correspondance Cardmarket indisponible');
  const data = object(await response.json());
  if (data?.status === 'unavailable') throw new Error('Correspondance Cardmarket indisponible');
  if (data?.status !== 'ok' || !Array.isArray(data.items) || data.items.length !== 1) return null;
  const mapping = object(data.items[0]);
  if (!productId(mapping?.product) || !['card', 'variant'].includes(String(mapping?.scope)))
    return null;
  if (
    ((ref.provider === 'cardcorpus' && ref.variantId) ||
      (ref.provider === 'catalog' && ref.printingId)) &&
    mapping.scope !== 'variant'
  )
    return null;
  return {
    product: mapping.product,
    scope: mapping.scope as 'variant' | 'card',
    ...(mapping.reverseHolo === true ? { reverseHolo: true } : {}),
  };
}

/** Website offer filters (distinct from the authenticated API parameter names). */
export function cardmarketOfferFilters(link: string, printedLanguage: string): string {
  const url = new URL(link);
  const language = (
    {
      en: 1,
      fr: 2,
      de: 3,
      es: 4,
      it: 5,
      'zh-Hans': 6,
      ja: 7,
      pt: 8,
      ru: 9,
      ko: 10,
      'zh-Hant': 11,
    } as Record<string, number>
  )[printedLanguage];
  if (language) url.searchParams.set('language', String(language));
  url.searchParams.set('minCondition', '2');
  return url.toString();
}
