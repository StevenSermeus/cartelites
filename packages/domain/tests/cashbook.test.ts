import test from 'node:test';
import assert from 'node:assert/strict';
import { cashbookTotals, moneyInput, validCashbookDay } from '../src/cashbook';
test('cashbook input accepts cents and valid civil days without rounding extra decimals', () => {
  assert.equal(moneyInput(' 12,34 '), 1234);
  assert.equal(moneyInput('0'), 0);
  for (const input of ['', '-1', '1.999', 'NaN', '1e3', '999999999999999999'])
    assert.throws(() => moneyInput(input));
  assert.equal(validCashbookDay('2024-02-29'), true);
  for (const day of ['2026-02-29', '2026-02-30', '2026-13-01', 'bad'])
    assert.equal(validCashbookDay(day), false);
});
test('cashbook never assumes an opening float and retains negative cash balances', () => {
  assert.equal(cashbookTotals(0, 0, 1000, 0, null).expectedCashCents, null);
  const result = cashbookTotals(0, 5000, 1000, 100, {
    openingCents: 500,
    addedCents: 0,
    removedCents: 0,
    countedCents: 0,
    revision: 1,
  });
  assert.equal(result.expectedCashCents, -500);
  assert.equal(result.differenceCents, 500);
  assert.equal(result.bankNetCents, 4900);
  assert.throws(
    () =>
      cashbookTotals(Number.MAX_SAFE_INTEGER, 0, 0, 0, {
        openingCents: 1,
        addedCents: 0,
        removedCents: 0,
        countedCents: null,
        revision: 1,
      }),
    /OVERFLOW/,
  );
});
