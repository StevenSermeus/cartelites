export const euroDenominations = [
  50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1,
] as const;
export type CashCount = { denominationCents: number; quantity: number }[];

export function cashCountTotal(count: CashCount): number {
  const seen = new Set<number>();
  let total = 0;
  for (const { denominationCents, quantity } of count) {
    if (
      !(euroDenominations as readonly number[]).includes(denominationCents) ||
      seen.has(denominationCents) ||
      !Number.isSafeInteger(quantity) ||
      quantity < 0
    )
      throw Error('CASHBOOK_INVALID_CASH_COUNT');
    seen.add(denominationCents);
    total += denominationCents * quantity;
    if (!Number.isSafeInteger(total)) throw Error('CASHBOOK_AMOUNT_OVERFLOW');
  }
  return total;
}

export function cashCountFromInputs(inputs: Record<number, string>): CashCount {
  const count = euroDenominations.map((denominationCents) => {
    const text = (inputs[denominationCents] ?? '').trim();
    if (text && !/^\d+$/.test(text))
      throw Error('Indiquez un nombre entier positif ou nul pour chaque coupure.');
    return { denominationCents, quantity: text ? Number(text) : 0 };
  });
  cashCountTotal(count);
  return count;
}

export function cashCountInputs(count?: CashCount | null): Record<number, string> {
  return Object.fromEntries(
    (count ?? []).map(({ denominationCents, quantity }) => [denominationCents, String(quantity)]),
  );
}
