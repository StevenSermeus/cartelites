import { z } from '@hono/zod-openapi';
const identifier = z.string().trim().min(1).max(300);
export const CatalogueReferenceSchema = z.discriminatedUnion('provider', [
  z
    .object({
      provider: z.literal('cardcorpus'),
      setId: identifier,
      cardId: identifier,
      printedLanguage: z.enum(['fr', 'en', 'ja', 'zh-Hans', 'zh-Hant']),
      catalogueVersion: identifier,
      variantId: identifier.optional(),
    })
    .strict(),
  z
    .object({
      provider: z.literal('tcgdex'),
      cardId: identifier,
      setId: identifier.optional(),
      printedLanguage: identifier,
    })
    .strict(),
]);
export function assertCatalogueBusinessLanguage(
  reference: z.infer<typeof CatalogueReferenceSchema> | undefined,
  language: string | undefined,
) {
  if (reference?.provider !== 'cardcorpus') return;
  const expected = reference.printedLanguage.startsWith('zh-') ? 'zh' : reference.printedLanguage;
  if (language !== expected)
    throw new Error('La langue du dossier ne correspond pas à la carte reconnue.');
}
