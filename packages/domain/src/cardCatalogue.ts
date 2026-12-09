import { z } from 'zod';
import { createTcgdexSearch } from './tcgdexSearch';
const identifier = z.string().trim().min(1).max(300);
export const CatalogueReferenceSchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('cardcorpus'),
    setId: identifier,
    cardId: identifier,
    printedLanguage: identifier,
    catalogueVersion: identifier,
    variantId: identifier.optional(),
  }),
  z.object({
    provider: z.literal('tcgdex'),
    cardId: identifier,
    setId: identifier.optional(),
    printedLanguage: identifier,
  }),
]);
export type CatalogueReference = z.infer<typeof CatalogueReferenceSchema>;
export type CatalogueCard = {
  reference: CatalogueReference;
  name: string;
  setName: string;
  printedNumber: string;
  image?: string;
};
/** JSON encoding avoids delimiter collisions and includes the printed language. */
export function catalogueKey(input: CatalogueReference): string {
  const ref = CatalogueReferenceSchema.parse(input);
  return JSON.stringify([
    ref.provider,
    ref.setId ?? null,
    ref.cardId,
    ref.printedLanguage,
    ref.provider === 'cardcorpus' ? (ref.variantId ?? null) : null,
  ]);
}
export type CatalogueSearchInput = {
  query: string;
  language: string;
  page?: number;
  pageSize?: number;
};
export type CatalogueSearchResult = {
  cards: CatalogueCard[];
  hasMore: boolean;
  page: number;
  status: 'ok' | 'empty' | 'unsupported' | 'unavailable';
  message: string;
};
export interface CatalogueSearchAdapter {
  search(input: CatalogueSearchInput): Promise<CatalogueSearchResult>;
}
/** Compatibility adapter; selecting CardCorpus never silently falls back here. */
export function createTcgdexCatalogue(transport: typeof fetch = fetch): CatalogueSearchAdapter {
  const search = createTcgdexSearch(transport);
  return {
    async search(input) {
      const result = await search(input);
      return {
        ...result,
        cards: result.cards.map((card) => ({
          reference: {
            provider: 'tcgdex' as const,
            cardId: card.id,
            setId: card.setId,
            printedLanguage: card.language,
          },
          name: card.name,
          setName: card.setName,
          printedNumber: card.printedNumber,
          image: card.image,
        })),
      };
    },
  };
}

/** Validate scanner identity independently of legacy catalogueCardId fields. */
export function assertCatalogueBusinessLanguage(reference: CatalogueReference | undefined, language: string | undefined) {
  if (!reference) return;
  reference = CatalogueReferenceSchema.parse(reference);
  if (reference.provider !== 'cardcorpus') return;
  const expected = ({fr:'fr', en:'en', ja:'ja', 'zh-Hans':'zh', 'zh-Hant':'zh'} as Record<string,string>)[reference.printedLanguage];
  if (!expected) throw new Error('Langue de carte non prise en charge.');
  if (language !== expected) throw new Error('La langue du dossier ne correspond pas à la carte reconnue.');
}
