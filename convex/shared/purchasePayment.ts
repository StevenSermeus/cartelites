import { v } from 'convex/values';
import { validCashbookDay } from '../../packages/domain/src/cashbook';
export const purchasePaymentValidator = v.object({
  day: v.string(),
  cashCents: v.number(),
  bankCents: v.number(),
});
export type PurchasePayment = { day: string; cashCents: number; bankCents: number };
/** Called inside creation's transaction, after its replay check: dossier and payment commit together. */
export async function insertPurchasePayment(
  ctx: any,
  purchaseId: any,
  by: string,
  prices: number[],
  payment?: PurchasePayment,
) {
  if (!payment) return;
  const total = prices.reduce((a, b) => a + b, 0);
  if (
    !validCashbookDay(payment.day) ||
    ![total, payment.cashCents, payment.bankCents].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    payment.cashCents + payment.bankCents !== total
  )
    throw Error('INVALID_PURCHASE_PAYMENT');
  await ctx.db.insert('purchaseSettlements', {
    purchaseId,
    ...payment,
    revision: 1,
    updatedAt: Date.now(),
    updatedBy: by,
  });
}
