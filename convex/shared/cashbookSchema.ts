import { defineTable } from 'convex/server';
import { v } from 'convex/values';
export const cashCountValidator = v.array(
  v.object({ denominationCents: v.number(), quantity: v.number() }),
);
export const cashbookTables = {
  cashbookDays: defineTable({
    day: v.string(),
    openingCents: v.number(),
    addedCents: v.number(),
    removedCents: v.number(),
    countedCents: v.union(v.number(), v.null()),
    cashCount: v.optional(v.union(cashCountValidator, v.null())),
    revision: v.number(),
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index('by_day', ['day']),
  purchaseSettlements: defineTable({
    revision: v.number(),
    purchaseId: v.id('purchases'),
    day: v.string(),
    cashCents: v.number(),
    bankCents: v.number(),
    updatedBy: v.string(),
    updatedAt: v.number(),
  })
    .index('by_purchase', ['purchaseId'])
    .index('by_day', ['day']),
};
