import { internalMutation } from "./_generated/server";
import { cardmarketDispatch } from "../../shared/cardmarketRefresh";
import { v } from "convex/values";
export const dispatch = internalMutation({
  args: { operation: v.string(), payload: v.any() },
  handler: cardmarketDispatch,
});
