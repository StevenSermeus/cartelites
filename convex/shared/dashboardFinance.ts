import { defineTable } from 'convex/server';
import { v } from 'convex/values';
export const financeKind = v.union(
  v.literal('opening'),
  v.literal('contribution'),
  v.literal('withdrawal'),
  v.literal('expense'),
);
export const dashboardFinanceTables = {
  dashboardCashEntries: defineTable({
    operationId: v.string(),
    kind: financeKind,
    amountCents: v.number(),
    day: v.string(),
    note: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
    cancelledAt: v.optional(v.number()),
  }).index('by_operation', ['operationId']),
  dashboardFinanceSettings: defineTable({
    reserveCents: v.number(),
    commitmentsCents: v.number(),
    discountPercent: v.number(),
    feesPercent: v.number(),
    revision: v.number(),
    updatedBy: v.string(),
  }),
};
const money = (n: number) => {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('INVALID_AMOUNT');
};
export function dashboardFinanceDefinitions(
  authenticate: (ctx: any, write?: boolean) => Promise<string>,
) {
  return {
    read: {
      args: {},
      handler: async (ctx: any) => {
        await authenticate(ctx);
        return {
          entries: await ctx.db.query('dashboardCashEntries').collect(),
          settings: await ctx.db.query('dashboardFinanceSettings').first(),
        };
      },
    },
    add: {
      args: {
        operationId: v.string(),
        kind: financeKind,
        amountCents: v.number(),
        day: v.string(),
        note: v.string(),
      },
      handler: async (ctx: any, args: any) => {
        const actor = await authenticate(ctx, true);
        money(args.amountCents);
        if (
          (args.amountCents === 0 && args.kind !== 'opening') ||
          !args.operationId.trim() ||
          args.operationId.length > 100 ||
          args.note.length > 300 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(args.day) ||
          !Number.isFinite(Date.parse(args.day)) ||
          new Date(args.day).toISOString().slice(0, 10) !== args.day
        )
          throw new Error('INVALID_ENTRY');
        const existing = await ctx.db
          .query('dashboardCashEntries')
          .withIndex('by_operation', (q: any) => q.eq('operationId', args.operationId))
          .unique();
        if (existing) {
          if (['kind', 'amountCents', 'day', 'note'].some((key) => existing[key] !== args[key]))
            throw new Error('CONFLICT');
          return existing._id;
        }
        if (
          args.kind === 'opening' &&
          (await ctx.db.query('dashboardCashEntries').collect()).some(
            (row: any) => row.kind === 'opening' && row.cancelledAt === undefined,
          )
        )
          throw new Error('OPENING_EXISTS');
        return ctx.db.insert('dashboardCashEntries', {
          ...args,
          createdBy: actor,
          createdAt: Date.now(),
        });
      },
    },
    cancel: {
      args: { id: v.id('dashboardCashEntries') },
      handler: async (ctx: any, args: any) => {
        await authenticate(ctx, true);
        const entry = await ctx.db.get(args.id);
        if (!entry) throw new Error('NOT_FOUND');
        if (entry.cancelledAt === undefined)
          await ctx.db.patch(args.id, { cancelledAt: Date.now() });
      },
    },
    save: {
      args: {
        reserveCents: v.number(),
        commitmentsCents: v.number(),
        discountPercent: v.number(),
        feesPercent: v.number(),
        revision: v.number(),
      },
      handler: async (ctx: any, args: any) => {
        const actor = await authenticate(ctx, true);
        money(args.reserveCents);
        money(args.commitmentsCents);
        for (const n of [args.discountPercent, args.feesPercent])
          if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('INVALID_PERCENT');
        const current = await ctx.db.query('dashboardFinanceSettings').first();
        if (args.revision !== (current?.revision ?? 0)) throw new Error('CONFLICT');
        const value = { ...args, revision: args.revision + 1, updatedBy: actor };
        if (current) await ctx.db.patch(current._id, value);
        else await ctx.db.insert('dashboardFinanceSettings', value);
      },
    },
  };
}
