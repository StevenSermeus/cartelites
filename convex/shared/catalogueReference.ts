import { v } from 'convex/values';
import {
  CatalogueReferenceSchema,
  assertCatalogueBusinessLanguage,
  type CatalogueReference,
} from '../../packages/domain/src/cardCatalogue';
const text = v.optional(v.string());
export const catalogueReference = v.union(
  v.object({
    provider: v.literal('catalog'),
    cardId: v.string(),
    setId: v.string(),
    printedLanguage: v.string(),
    catalogueVersion: v.string(),
    printingId: text,
  }),
  v.object({
    provider: v.literal('cardcorpus'),
    setId: v.string(),
    cardId: v.string(),
    printedLanguage: v.string(),
    catalogueVersion: v.string(),
    variantId: text,
  }),
  v.object({
    provider: v.literal('tcgdex'),
    cardId: v.string(),
    setId: text,
    printedLanguage: v.string(),
  }),
);
export function productCatalogue(input: {
  catalogueReference?: CatalogueReference;
  language?: string;
  catalogueImageUrl?: string;
  catalogueCardId?: string;
  catalogueSetId?: string;
}) {
  const reference = input.catalogueReference;
  if (reference) {
    assertCatalogueBusinessLanguage(reference, input.language);
    for (const value of Object.values(reference))
      if (typeof value === 'string' && (!value.trim() || value.length > 300))
        throw new Error('INVALID_CATALOGUE_REFERENCE');
    if (input.catalogueCardId || input.catalogueSetId)
      throw new Error('AMBIGUOUS_CATALOGUE_REFERENCE');
    return { ...reference, imageUrl: input.catalogueImageUrl };
  }
  return input.catalogueImageUrl || input.catalogueCardId || input.catalogueSetId
    ? {
        imageUrl: input.catalogueImageUrl,
        provider: 'tcgdex',
        cardId: input.catalogueCardId,
        setId: input.catalogueSetId,
      }
    : undefined;
}

export function restoredCatalogueReference(value: unknown): CatalogueReference | undefined {
  return value &&
    typeof value === 'object' &&
    'provider' in value &&
    (value.provider === 'cardcorpus' || value.provider === 'catalog')
    ? CatalogueReferenceSchema.parse(value)
    : undefined;
}
