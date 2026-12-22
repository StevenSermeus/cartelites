import type { CatalogueCard, CatalogueReference } from './cardCatalogue';

const productId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** A catalogue search, never an invented product URL. Keep LV.X as part of the name. */
export function cardmarketSearchUrl(
  card: Pick<CatalogueCard, 'name' | 'printedNumber'>,
  nameOnly = false,
): string {
  const name = card.name
    .replace(/\b(?:lv\.?|level|niveau|niv\.?)\s*\d+\b/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const number = card.printedNumber.split('/')[0].trim().replace(/^#\s*/, '');
  const query = [name || card.name.trim(), nameOnly ? '' : number].filter(Boolean).join(' ');
  return `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(query)}`;
}

// Product-link recipe published in https://pokemon.cardcorpus.com/v1/index.json.
export function cardmarketProductUrl(product: number): string {
  if (!productId(product)) throw new Error('Identifiant Cardmarket invalide');
  return `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${product}`;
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

/** Query for `/card-catalog/market-links`; null when the reference has no verified mapping source. */
export function cardmarketMappingQuery(ref: CatalogueReference): URLSearchParams | null {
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
  return params;
}

/** Product id from a market-links response, only when it is unique and matches the variant. */
export function cardmarketMappedProduct(ref: CatalogueReference, data: unknown) {
  const root = data as { status?: unknown; items?: unknown } | null;
  if (root?.status === 'unavailable') throw new Error('Correspondance Cardmarket indisponible');
  if (root?.status !== 'ok' || !Array.isArray(root.items) || root.items.length !== 1) return null;
  const mapping = root.items[0] as {
    product?: unknown;
    scope?: unknown;
    reverseHolo?: unknown;
    finish?: unknown;
    edition?: unknown;
    variant?: unknown;
  };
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
    ...(typeof mapping.finish === 'string' && mapping.finish.trim()
      ? { finish: mapping.finish.trim() }
      : {}),
    ...(mapping.edition !== undefined ? { edition: mapping.edition } : {}),
    ...(mapping.variant !== undefined ? { variant: mapping.variant } : {}),
    ...(mapping.reverseHolo === true ? { reverseHolo: true as const } : {}),
  };
}

/** Match worker profile flags; unknown catalogue editions/variants cannot reuse another profile. */
export function cardmarketMappedVariantFlags(
  mapping: { edition?: unknown; variant?: unknown } | null,
): string[] | null {
  const token = (value: unknown) =>
    value == null ? '' : typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s_-]+/g, '-') : null;
  const edition = token(mapping?.edition);
  const variant = token(mapping?.variant);
  if (edition === null || variant === null) return null;
  let flags: string[];
  if (['first-edition', '1st-edition'].includes(edition)) flags = ['firstEdition'];
  else if (['', 'unlimited', 'regular', 'normal'].includes(edition)) flags = [];
  else return null;
  if (!['', 'regular', 'normal', 'standard', 'reverse', 'reverse-holo', 'holo', 'holofoil', 'foil'].includes(variant))
    return null;
  return flags;
}

/** Convert explicit catalogue/scan finish labels to the worker's profile keys. */
export function canonicalCardmarketFinish(value: unknown): 'regular' | 'holo' | 'reverse' | null {
  if (typeof value !== 'string') return null;
  const token = value.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (
    ['reverse', 'reverse-holo', 'reverse-holographic', 'reverse-holofoil', 'reverse-foil'].includes(
      token,
    )
  )
    return 'reverse';
  if (['holo', 'holographic', 'holofoil', 'foil'].includes(token)) return 'holo';
  if (
    ['regular', 'normal', 'non-holo', 'nonholo', 'non-holographic', 'non-holofoil'].includes(token)
  )
    return 'regular';
  return null;
}

export function cardmarketMappedFinish(
  mapping: { finish?: string; reverseHolo?: boolean } | null,
  trustedScanFinish?: string,
): 'regular' | 'holo' | 'reverse' | null {
  if (mapping?.reverseHolo) return 'reverse';
  return canonicalCardmarketFinish(mapping?.finish) ?? canonicalCardmarketFinish(trustedScanFinish);
}

export type CardmarketStockItem = {
  name: string;
  identifier?: string;
  language?: string;
  tcg?: 'pokemon' | 'riftbound' | 'other';
  productType?: 'card' | 'sealed' | 'other';
  catalogueReference?: CatalogueReference;
};

export const hasCardmarketLink = (item: CardmarketStockItem) =>
  (item.tcg ?? ((item.productType ?? 'card') === 'card' ? 'pokemon' : 'other')) === 'pokemon';

/** Exact product when one is mapped, otherwise a name and number search, in the item's language. */
export function stockCardmarketUrl(item: CardmarketStockItem, product: number | null) {
  const card = (item.productType ?? 'card') === 'card';
  const url =
    card && product
      ? cardmarketProductUrl(product)
      : cardmarketSearchUrl({ name: item.name, printedNumber: item.identifier ?? '' }, !card);
  return cardmarketOfferFilters(url, item.language ?? '');
}
