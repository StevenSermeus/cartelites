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

export async function resolveCardmarketProduct(
  card: CatalogueCard,
  signal: AbortSignal,
  transport: typeof fetch = fetch,
): Promise<CardmarketProduct | null> {
  const ref = card.reference;
  if (ref.provider !== 'cardcorpus') return null;
  async function load(kind: string, id: string): Promise<Record<string, unknown> | undefined> {
    const segments = id.split('/');
    if (segments.some((part) => !part || part === '.' || part === '..')) return undefined;
    const response = await transport(
      `https://pokemon.cardcorpus.com/v1/${kind}/${segments.map(encodeURIComponent).join('/')}.json`,
      { signal },
    );
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error('Correspondance Cardmarket indisponible');
    return object(await response.json());
  }
  if (ref.setId.split('/').length !== 2) return null;
  const direct = cardmarketProduct(card, await load('marketplaces', ref.setId));
  if (direct) return direct;
  // Western-language offers share products. Follow explicit counterpart links, never names,
  // card numbers, reprintOf or an assumed French-to-English id substitution.
  if (!['fr', 'de', 'es', 'it', 'pt'].includes(ref.printedLanguage)) return null;
  const sourceSet = await load('sets', ref.setId);
  if (sourceSet?.id !== ref.setId || !Array.isArray(sourceSet.cards)) return null;
  const source = sourceSet.cards.map(object).find((value) => value?.id === ref.cardId);
  const paintingId = object(source?.painting)?.id;
  if (!source || typeof paintingId !== 'string') return null;
  const painting = await load('paintings', paintingId);
  if (painting?.id !== paintingId) return null;
  const print = object(object(object(painting.prints)?.[ref.setId])?.[ref.cardId]);
  const counterpart = object(object(object(print?.links)?.counterparts)?.english);
  if (
    !counterpart ||
    counterpart.via ||
    counterpart.$kind !== 'card' ||
    typeof counterpart.set !== 'string' ||
    !counterpart.set.startsWith('english/') ||
    typeof counterpart.id !== 'string'
  )
    return null;
  if (
    !Array.isArray(sourceSet.links) ||
    !sourceSet.links.some((value) => {
      const link = object(value);
      return link?.id === counterpart.set && link?.relation === 'equivalent';
    })
  )
    return null;
  const targetSet = await load('sets', counterpart.set);
  if (targetSet?.id !== counterpart.set || !Array.isArray(targetSet.cards)) return null;
  const target = targetSet.cards.map(object).find((value) => value?.id === counterpart.id);
  if (!target || !Array.isArray(source.variants) || !Array.isArray(target.variants)) return null;
  const sourceVariant = source.variants
    .map(object)
    .find((value) => value?.id === (ref.variantId ?? source.defaultVariant));
  if (!sourceVariant) return null;
  const variants = target.variants
    .map(object)
    .filter(
      (value) =>
        value &&
        ['finish', 'material', 'edition'].every((key) => value[key] === sourceVariant[key]) &&
        (!sourceVariant.stamp || value.stamp === sourceVariant.stamp),
    );
  if (variants.length !== 1 || typeof variants[0]?.id !== 'string') return null;
  const mappedCard: CatalogueCard = {
    ...card,
    reference: {
      ...ref,
      setId: counterpart.set,
      cardId: counterpart.id,
      variantId: variants[0].id,
    },
  };
  return cardmarketProduct(mappedCard, await load('marketplaces', counterpart.set));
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
