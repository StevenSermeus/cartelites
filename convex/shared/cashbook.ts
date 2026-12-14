import { cashCountValidator } from './cashbookSchema';
import { cashCountTotal } from '../../packages/domain/src/cashCount';
import { v } from 'convex/values';
import { shopDay } from '../functions/shopCalendar';
import {
  cashbookTotals,
  validCashbookDay,
  type CashbookPurchase,
} from '../../packages/domain/src/cashbook';
const money = (n: number) => {
  if (!Number.isSafeInteger(n) || n < 0) throw Error('CASHBOOK_INVALID_AMOUNT');
  return n;
};
const sum = (ns: number[]) => ns.reduce((a, b) => money(a + money(b)), 0);
const date = (day: string) => {
  if (!validCashbookDay(day)) throw Error('CASHBOOK_INVALID_DAY');
  return day;
};
// Fail explicitly instead of returning silently truncated financial totals.
async function bounded(query: any): Promise<any[]> {
  const rows = await query.take(5001);
  if (rows.length > 5000) throw Error('CASHBOOK_TOO_MANY_RECORDS');
  return rows;
}
async function dayRows(ctx: any, table: string, index: string, field: string, day: string) {
  const noon = Date.parse(`${date(day)}T12:00:00Z`);
  const rows = await bounded(
    ctx.db
      .query(table)
      .withIndex(index, (q: any) =>
        q.gte(field, noon - 36 * 3600000).lt(field, noon + 36 * 3600000),
      ),
  );
  return rows.filter((r) => {
    const time = field.split('.').reduce((value: any, key: string) => value?.[key], r);
    return typeof time === 'number' && shopDay(time) === day;
  });
}
async function purchaseInfo(
  ctx: any,
  purchase: any,
  canonical: boolean,
): Promise<CashbookPurchase> {
  const lines = await bounded(
    ctx.db
      .query(canonical ? 'purchaseLines' : 'items')
      .withIndex('by_purchase', (q: any) => q.eq('purchaseId', purchase._id)),
  );
  const values = lines
    .filter((l) => l.removedAt === undefined)
    .map((l) => (canonical ? l.costCents : l.purchasePriceCents));
  const totalCents = values.some((n) => n == null) ? null : sum(values);
  const saved = await ctx.db
    .query('purchaseSettlements')
    .withIndex('by_purchase', (q: any) => q.eq('purchaseId', purchase._id))
    .unique();
  const payment = saved
    ? {
        day: saved.day,
        cashCents: saved.cashCents,
        bankCents: saved.bankCents,
        revision: saved.revision,
      }
    : null;
  return {
    id: purchase._id,
    reference: purchase.reference,
    day: shopDay(purchase.occurredAt),
    totalCents,
    payment,
    needsReview: !!payment && payment.cashCents + payment.bankCents !== totalCents,
  };
}
export function cashbookDefinitions(
  authorize: (ctx: any, write?: boolean) => Promise<string>,
  canonical: boolean,
) {
  return {
    day: {
      args: { day: v.string() },
      handler: async (ctx: any, { day }: { day: string }) => {
        await authorize(ctx);
        date(day);
        const saved = await ctx.db
          .query('cashbookDays')
          .withIndex('by_day', (q: any) => q.eq('day', day))
          .unique();
        const settings = saved
          ? {
              openingCents: saved.openingCents,
              addedCents: saved.addedCents,
              removedCents: saved.removedCents,
              countedCents: saved.countedCents,
              cashCount: saved.cashCount ?? null,
              revision: saved.revision,
            }
          : null;
        const saleRows = await dayRows(
          ctx,
          canonical ? 'salePayments' : 'sales',
          'by_cashbook_payment_date',
          canonical ? 'occurredAt' : 'payment.receivedAt',
          day,
        );
        let salesCashCents = 0,
          salesBankCents = 0;
        for (const row of saleRows) {
          const sale = canonical ? await ctx.db.get(row.saleId) : row;
          if (!sale || sale.status !== (canonical ? 'confirmed' : 'active')) continue;
          if (
            canonical
              ? row.status !== 'active' ||
                row.collectionStatus === 'pending' ||
                row.collectionStatus === 'unknown'
              : row.paymentStatus !== 'received'
          )
            continue;
          const payment = canonical ? row : row.payment;
          salesCashCents = sum([salesCashCents, payment.cashCents]);
          salesBankCents = sum([salesBankCents, payment.transferCents]);
        }
        let unknownSales = 0,
          pendingSales = 0;
        for (const sale of await dayRows(
          ctx,
          'sales',
          canonical ? 'by_date' : 'by_cashbook_date',
          'occurredAt',
          day,
        )) {
          if (sale.status !== (canonical ? 'confirmed' : 'active')) continue;
          const status = canonical
            ? (
                await ctx.db
                  .query('saleLines')
                  .withIndex('by_sale', (q: any) => q.eq('saleId', sale._id))
                  .first()
              )?.paymentStatus
            : sale.paymentStatus;
          if (status === 'pending') pendingSales++;
          else if (status !== 'received') unknownSales++;
        }
        const payments = await bounded(
          ctx.db.query('purchaseSettlements').withIndex('by_day', (q: any) => q.eq('day', day)),
        );
        const purchases = new Map<string, CashbookPurchase>();
        let purchasesCashCents = 0,
          purchasesBankCents = 0;
        for (const payment of payments) {
          const purchase = await ctx.db.get(payment.purchaseId);
          if (!purchase || purchase.status !== 'active') continue;
          purchasesCashCents = sum([purchasesCashCents, payment.cashCents]);
          purchasesBankCents = sum([purchasesBankCents, payment.bankCents]);
          purchases.set(purchase._id, await purchaseInfo(ctx, purchase, canonical));
        }
        for (const purchase of await dayRows(
          ctx,
          'purchases',
          canonical ? 'by_date' : 'by_cashbook_date',
          'occurredAt',
          day,
        )) {
          if (purchase.status === 'active' && !purchases.has(purchase._id))
            purchases.set(purchase._id, await purchaseInfo(ctx, purchase, canonical));
        }
        let exchangesCashReceivedCents = 0, exchangesBankReceivedCents = 0, exchangesCashPaidCents = 0, exchangesBankPaidCents = 0;
        if (!canonical) for (const exchange of await dayRows(ctx, 'exchanges', 'by_date', 'occurredAt', day)) {
          if (exchange.direction === 'received') {
            exchangesCashReceivedCents = sum([exchangesCashReceivedCents, exchange.cashCents]);
            exchangesBankReceivedCents = sum([exchangesBankReceivedCents, exchange.bankCents]);
          } else if (exchange.direction === 'paid') {
            exchangesCashPaidCents = sum([exchangesCashPaidCents, exchange.cashCents]);
            exchangesBankPaidCents = sum([exchangesBankPaidCents, exchange.bankCents]);
          }
        }
        const list = [...purchases.values()];
        return {
          day,
          settings,
          salesCashCents,
          salesBankCents,
          purchasesCashCents,
          purchasesBankCents,
          exchangesCashReceivedCents, exchangesBankReceivedCents, exchangesCashPaidCents, exchangesBankPaidCents,
          ...cashbookTotals(
            sum([salesCashCents, exchangesCashReceivedCents]),
            sum([salesBankCents, exchangesBankReceivedCents]),
            sum([purchasesCashCents, exchangesCashPaidCents]),
            sum([purchasesBankCents, exchangesBankPaidCents]),
            settings,
          ),
          unknownSales,
          pendingSales,
          incompletePurchases: list.filter((p) => !p.payment || p.needsReview).length,
          purchases: list,
        };
      },
    },
    saveDay: {
      args: {
        day: v.string(),
        openingCents: v.number(),
        addedCents: v.number(),
        removedCents: v.number(),
        countedCents: v.union(v.number(), v.null()),
        cashCount: v.optional(v.union(cashCountValidator, v.null())),
        revision: v.number(),
      },
      handler: async (ctx: any, args: any) => {
        const by = await authorize(ctx, true);
        date(args.day);
        for (const n of [args.openingCents, args.addedCents, args.removedCents, args.revision])
          money(n);
        if (args.countedCents !== null) money(args.countedCents);
        if (args.cashCount != null && cashCountTotal(args.cashCount) !== args.countedCents)
          throw Error('CASHBOOK_COUNT_MISMATCH');
        const old = await ctx.db
          .query('cashbookDays')
          .withIndex('by_day', (q: any) => q.eq('day', args.day))
          .unique();
        if ((old?.revision ?? 0) !== args.revision) throw Error('CASHBOOK_CONFLICT');
        const row = {
          ...args,
          cashCount:
            args.cashCount === undefined
              ? old?.countedCents === args.countedCents
                ? (old?.cashCount ?? null)
                : null
              : args.cashCount,
          revision: args.revision + 1,
          updatedAt: Date.now(),
          updatedBy: by,
        };
        if (old) await ctx.db.patch(old._id, row);
        else await ctx.db.insert('cashbookDays', row);
        return { ok: true };
      },
    },
    savePurchase: {
      args: {
        purchaseId: v.id('purchases'),
        day: v.string(),
        cashCents: v.number(),
        bankCents: v.number(),
        expectedTotalCents: v.number(),
        revision: v.number(),
      },
      handler: async (ctx: any, args: any) => {
        const by = await authorize(ctx, true);
        date(args.day);
        money(args.expectedTotalCents);
        money(args.revision);
        const purchase = await ctx.db.get(args.purchaseId);
        if (!purchase || purchase.status !== 'active') throw Error('CASHBOOK_PURCHASE_NOT_ACTIVE');
        const info = await purchaseInfo(ctx, purchase, canonical);
        if (info.totalCents === null || info.totalCents !== args.expectedTotalCents)
          throw Error('CASHBOOK_PURCHASE_CHANGED');
        if (sum([args.cashCents, args.bankCents]) !== info.totalCents)
          throw Error('CASHBOOK_PAYMENT_TOTAL_MISMATCH');
        const old = await ctx.db
          .query('purchaseSettlements')
          .withIndex('by_purchase', (q: any) => q.eq('purchaseId', args.purchaseId))
          .unique();
        if ((old?.revision ?? 0) !== args.revision) throw Error('CASHBOOK_CONFLICT');
        const { expectedTotalCents, ...payment } = args;
        const row = {
          ...payment,
          revision: args.revision + 1,
          updatedAt: Date.now(),
          updatedBy: by,
        };
        if (old) await ctx.db.patch(old._id, row);
        else await ctx.db.insert('purchaseSettlements', row);
        return { ok: true };
      },
    },
  };
}
