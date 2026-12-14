import { makeFunctionReference } from 'convex/server';
import { v } from 'convex/values';
import {
  internalAction,
  internalMutation as baseInternalMutation,
  mutation as baseMutation,
} from './_generated/server';
import { stockSearchText, withStockSearch } from '../shared/stockSearch';
export const mutation = ((definition: any) =>
  baseMutation(withStockSearch(definition))) as typeof baseMutation;
export const internalMutation = ((definition: any) =>
  baseInternalMutation(withStockSearch(definition))) as typeof baseInternalMutation;

/** Resumable, idempotent migration. Never changes business fields or revisions. */
export const backfill = baseInternalMutation({
  args: { restart: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    let state = await ctx.db
      .query('stockSearchBuilds')
      .withIndex('by_version', (q) => q.eq('version', 1))
      .unique();
    if (args.restart && state) {
      await ctx.db.patch(state._id, { cursor: null, complete: false, processed: 0 });
      state = { ...state, cursor: null, complete: false, processed: 0 };
    }
    if (state?.complete) return { complete: true, processed: state.processed };
    const page = await ctx.db
      .query('items')
      .paginate({ cursor: state?.cursor ?? null, numItems: 50, maximumBytesRead: 1_000_000 });
    for (const item of page.page) {
      const text = stockSearchText(item);
      if (item.stockSearchText !== text) await ctx.db.patch(item._id, { stockSearchText: text });
    }
    const values = {
      version: 1,
      cursor: page.isDone ? null : page.continueCursor,
      complete: page.isDone,
      processed: (state?.processed ?? 0) + page.page.length,
    };
    if (state) await ctx.db.patch(state._id, values);
    else await ctx.db.insert('stockSearchBuilds', values);
    return { complete: values.complete, processed: values.processed };
  },
});

/** Deployment waits for the migration; a failed deployment resumes next time. */
export const build = internalAction({
  args: { restart: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<{ complete: boolean; processed: number }> => {
    let restart = args.restart ?? false;
    for (;;) {
      const result = await ctx.runMutation(
        makeFunctionReference<'mutation'>('stockSearch:backfill'),
        { restart },
      );
      restart = false;
      if (result.complete) return result;
    }
  },
});
