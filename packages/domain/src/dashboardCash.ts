export type DashboardCashEntry = {
  kind: 'opening' | 'contribution' | 'withdrawal' | 'expense';
  amountCents: number;
  day: string;
  cancelledAt?: number;
};
export type DashboardCashDay = { key: string; cashIn?: number; cashOut?: number };
const add = (a: number, b: number) => {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new Error('AMOUNT_OVERFLOW');
  return result;
};
export function dashboardCash(
  entries: DashboardCashEntry[],
  days: DashboardCashDay[],
  today: string,
) {
  const active = entries.filter((e) => e.cancelledAt === undefined && e.day <= today);
  const expenses = active.filter((e) => e.kind === 'expense');
  const expenseTotal = expenses.reduce((n, e) => add(n, e.amountCents), 0);
  const capital = active.reduce(
    (n, e) =>
      add(n, e.kind === 'expense' ? 0 : e.kind === 'withdrawal' ? -e.amountCents : e.amountCents),
    0,
  );
  const month = today.slice(0, 7);
  const monthlyCash =
    days
      .filter((d) => d.key.startsWith(month) && d.key <= today)
      .reduce((n, d) => add(add(n, d.cashIn ?? 0), -(d.cashOut ?? 0)), 0) -
    expenses.filter((e) => e.day.startsWith(month)).reduce((n, e) => add(n, e.amountCents), 0);
  return {
    expenses,
    expenseTotal,
    capital,
    monthlyCash,
    hasCapital: active.some((e) => e.kind === 'opening' || e.kind === 'contribution'),
  };
}
