export type BreakdownDay = {
  key: string;
  purchases?: number;
  sales?: number;
  revenue?: number;
  soldUnits?: number;
  soldCost?: number;
  commissions?: number;
  gains?: number;
  losses?: number;
  stockDelta?: number;
  unitsDelta?: number;
};
export type DailyRow = {
  key: string;
  revenueCents: number;
  paidSalesCents: number;
  soldUnits: number;
  soldCostCents: number;
  commissionCents: number;
  lossCents: number;
  profitCents: number;
  purchaseCents: number;
  stockStartCents: number;
  stockEndCents: number;
  stockDeltaCents: number;
  unitsStart: number;
  unitsEnd: number;
};
const add = (a: number, b: number) => {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new Error('AMOUNT_OVERFLOW');
  return result;
};
/** Calendar arithmetic on ISO dates, independent of the operator's timezone. */
export function shiftDay(key: string, offset: number) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
}
export function dayRange(lastKey: string, length: number) {
  return Array.from({ length }, (_, i) => shiftDay(lastKey, i - length + 1));
}
/**
 * Stock at the end of a day is the current stock minus every later movement, so the
 * history always lands on today's valuation, including future-dated operations.
 */
export function dailyBreakdown(
  days: BreakdownDay[],
  current: { stockValueCents: number; stockUnits: number },
  keys: string[],
): DailyRow[] {
  const byKey = new Map(days.map((d) => [d.key, d]));
  const later = [...days].sort((a, b) => b.key.localeCompare(a.key));
  return keys.map((key) => {
    let stockEndCents = current.stockValueCents,
      unitsEnd = current.stockUnits;
    for (const d of later) {
      if (d.key <= key) break;
      stockEndCents = add(stockEndCents, -(d.stockDelta ?? 0));
      unitsEnd = add(unitsEnd, -(d.unitsDelta ?? 0));
    }
    const d = byKey.get(key) ?? { key };
    const stockDeltaCents = d.stockDelta ?? 0;
    const gains = d.gains ?? 0,
      losses = d.losses ?? 0;
    return {
      key,
      revenueCents: d.revenue ?? 0,
      paidSalesCents: d.sales ?? 0,
      soldUnits: d.soldUnits ?? 0,
      soldCostCents: d.soldCost ?? 0,
      commissionCents: d.commissions ?? 0,
      lossCents: losses,
      profitCents: add(gains, -losses),
      purchaseCents: d.purchases ?? 0,
      stockStartCents: add(stockEndCents, -stockDeltaCents),
      stockEndCents,
      stockDeltaCents,
      unitsStart: add(unitsEnd, -(d.unitsDelta ?? 0)),
      unitsEnd,
    };
  });
}
