import { z } from '@hono/zod-openapi';
const identifier = z.string().trim().min(1).max(300);
export const CatalogueReferenceSchema = z.discriminatedUnion('provider', [
  z
    .object({
      provider: z.literal('catalog'),
      cardId: identifier,
      setId: identifier,
      printedLanguage: identifier,
      catalogueVersion: identifier,
      printingId: identifier.optional(),
    })
    .strict(),
  z
    .object({
      provider: z.literal('cardcorpus'),
      setId: identifier,
      cardId: identifier,
      printedLanguage: identifier,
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
  if (!reference || reference.provider === 'tcgdex') return;
  const expected =
    reference.provider === 'cardcorpus' &&
    reference.printedLanguage.startsWith('zh-') &&
    language === 'zh'
      ? 'zh'
      : reference.printedLanguage;
  if (language !== expected)
    throw new Error('La langue du dossier ne correspond pas à la carte reconnue.');
}
