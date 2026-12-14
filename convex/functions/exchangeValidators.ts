import { v } from 'convex/values';
import { catalogueReference } from '../shared/catalogueReference';
import { allocation, productFields } from './inventoryValidators';
export const exchangeLineFields = {
  tcg: productFields.tcg,
  language: productFields.language,
  catalogueReference: v.optional(catalogueReference),
  catalogueImageUrl: v.optional(v.string()),
  vatRegime: v.optional(v.union(v.literal('margin'), v.literal('other'))),
  taxRateBps: v.optional(v.number()),
  name: v.string(),
  quantity: v.number(),
  valueCents: v.number(),
  productType: v.optional(v.union(v.literal('card'), v.literal('sealed'), v.literal('other'))),
  series: v.optional(v.string()),
  identifier: v.optional(v.string()),
  itemId: v.optional(v.id('items')),
  askingPriceCents: v.optional(v.number()),
  estimatedValueCents: v.optional(v.number()),
  discountPercent: v.optional(v.number()),
};
export const exchangeLine = v.object(exchangeLineFields);
export const exchangeStoredLine = v.object({
  ...exchangeLineFields,
  costCents: v.number(),
  sourceExchangeId: v.optional(v.id('exchanges')),
  allocations: v.optional(v.array(allocation)),
});
