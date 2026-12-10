import { v } from 'convex/values';
export const allocation = v.object({
  lotId: v.id('stockLots'),
  quantity: v.number(),
  costCents: v.number(),
});
export const productFields = {
  tcg: v.optional(v.union(v.literal('pokemon'), v.literal('riftbound'), v.literal('other'))),
  name: v.string(),
  productType: v.union(v.literal('card'), v.literal('sealed'), v.literal('other')),
  format: v.optional(
    v.union(v.literal('display'), v.literal('booster'), v.literal('box'), v.literal('other')),
  ),
  packSize: v.optional(v.number()),
  series: v.optional(v.string()),
  identifier: v.optional(v.string()),
  language: v.optional(
    v.union(
      v.literal('fr'),
      v.literal('en'),
      v.literal('ja'),
      v.literal('zh'),
      v.literal('zh-Hans'),
      v.literal('zh-Hant'),
      v.literal('ko'),
      v.literal('th'),
      v.literal('id'),
      v.literal('de'),
      v.literal('it'),
      v.literal('es'),
      v.literal('pt'),
      v.literal('es-419'),
      v.literal('nl'),
      v.literal('ru'),
      v.literal('pl'),
    ),
  ),
  condition: v.optional(
    v.union(
      v.literal('M'),
      v.literal('NM'),
      v.literal('EX'),
      v.literal('GD'),
      v.literal('LP'),
      v.literal('PL'),
      v.literal('PO'),
    ),
  ),
  gradingCompany: v.optional(v.string()),
  gradingGrade: v.optional(v.string()),
  gradingCertificate: v.optional(v.string()),
  askingPriceCents: v.number(),
  taxRateBps: v.number(),
};
