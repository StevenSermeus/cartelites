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
/**
 * Smallest starting capital that keeps the recorded cash balance at or above zero,
 * replaying trading cash and paid expenses up to `today`. Capital movements are ignored.
 */
export function impliedCapital(
  days: DashboardCashDay[],
  expenses: { day: string; amountCents: number }[],
  today: string,
) {
  const flows = new Map<string, number>();
  for (const d of days)
    if (d.key <= today)
      flows.set(d.key, add(flows.get(d.key) ?? 0, add(d.cashIn ?? 0, -(d.cashOut ?? 0))));
  for (const e of expenses)
    if (e.day <= today) flows.set(e.day, add(flows.get(e.day) ?? 0, -e.amountCents));
  let balance = 0,
    lowest = 0,
    lowestDay: string | null = null;
  for (const [day, flow] of [...flows].sort(([a], [b]) => a.localeCompare(b))) {
    balance = add(balance, flow);
    if (balance < lowest) {
      lowest = balance;
      lowestDay = day;
    }
  }
  return { capitalCents: 0 - lowest, lowestDay };
}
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
