import type { CashCount } from './cashCount';
export type CashbookPurchase = {
  id: string;
  reference: string;
  day: string;
  totalCents: number | null;
  payment: { day: string; cashCents: number; bankCents: number; revision: number } | null;
  needsReview: boolean;
};
export type CashbookDay = {
  day: string;
  settings: {
    openingCents: number;
    addedCents: number;
    removedCents: number;
    countedCents: number | null;
    cashCount?: CashCount | null;
    revision: number;
  } | null;
  exchangesCashReceivedCents?: number;
  exchangesBankReceivedCents?: number;
  exchangesCashPaidCents?: number;
  exchangesBankPaidCents?: number;
  salesCashCents: number;
  salesBankCents: number;
  purchasesCashCents: number;
  purchasesBankCents: number;
  cashNetCents: number;
  bankNetCents: number;
  expectedCashCents: number | null;
  differenceCents: number | null;
  unknownSales: number;
  pendingSales: number;
  incompletePurchases: number;
  purchases: CashbookPurchase[];
};
export function validCashbookDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}
export function moneyInput(text: string): number {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(text.trim()))
    throw Error('Indiquez un montant positif avec deux décimales maximum.');
  const cents = Math.round(Number(text.trim().replace(',', '.')) * 100);
  if (!Number.isSafeInteger(cents)) throw Error('Montant trop élevé.');
  return cents;
}
export const moneyDraft = (cents: number) => (cents / 100).toFixed(2);
export function cashbookTotals(
  salesCashCents: number,
  salesBankCents: number,
  purchasesCashCents: number,
  purchasesBankCents: number,
  settings: CashbookDay['settings'],
) {
  const cashNetCents = salesCashCents - purchasesCashCents;
  const bankNetCents = salesBankCents - purchasesBankCents;
  const expectedCashCents = settings
    ? settings.openingCents + cashNetCents + settings.addedCents - settings.removedCents
    : null;
  const differenceCents =
    settings?.countedCents != null && expectedCashCents !== null
      ? settings.countedCents - expectedCashCents
      : null;
  for (const value of [cashNetCents, bankNetCents, expectedCashCents, differenceCents])
    if (value !== null && !Number.isSafeInteger(value)) throw Error('CASHBOOK_AMOUNT_OVERFLOW');
  return { cashNetCents, bankNetCents, expectedCashCents, differenceCents };
}
