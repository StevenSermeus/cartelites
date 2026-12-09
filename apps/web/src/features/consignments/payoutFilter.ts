import { seriesKey } from '../../../../../packages/domain/src/seriesFilter';

export type PayoutFilter = 'all' | 'due' | 'settled' | 'regularization';
type Balance = { sellerName: string; balanceCents: number; paidCents: number };

export function filterPayoutBalances<T extends Balance>(
  balances: readonly T[],
  status: PayoutFilter,
  search: string,
): T[] {
  const query = seriesKey(search);
  return balances.filter(
    (balance) =>
      seriesKey(balance.sellerName).includes(query) &&
      (status === 'all' ||
        (status === 'due'
          ? balance.balanceCents > 0
          : status === 'settled'
            ? balance.balanceCents === 0 && balance.paidCents > 0
            : balance.balanceCents < 0)),
  );
}
