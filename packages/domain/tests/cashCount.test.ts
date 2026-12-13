import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cashCountFromInputs,
  cashCountInputs,
  cashCountTotal,
  euroDenominations,
} from '../src/cashCount';
import { cashbookTotals } from '../src/cashbook';

test('all euro denominations and the real cash count preserve every cent', () => {
  assert.deepEqual(
    euroDenominations,
    [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1],
  );
  const count = cashCountFromInputs({
    5000: '14',
    2000: '25',
    1000: '12',
    500: '24',
    200: '14',
    100: '31',
    50: '40',
    20: '1',
  });
  assert.equal(cashCountTotal(count), 151920);
  assert.deepEqual(cashCountFromInputs(cashCountInputs(count)), count);
  assert.equal(cashCountTotal(cashCountFromInputs({})), 0);
  const after = cashCountFromInputs({ ...cashCountInputs(count), 2000: '27', 50: '41' });
  assert.equal(cashCountTotal(after), 155970);
  // Personal cash added to the till must not disguise the original shortage.
  assert.equal(
    cashbookTotals(7380, 8670, 69880, 13700, {
      openingCents: 218570,
      addedCents: 4050,
      removedCents: 0,
      countedCents: cashCountTotal(after),
      revision: 0,
    }).differenceCents,
    -4150,
  );
});
test('cash quantities reject fractions, negatives, unsupported coins, duplicates and overflow', () => {
  for (const value of ['-1', '1.5', '1,5', '1e2', 'NaN', '99999999999999999'])
    assert.throws(() => cashCountFromInputs({ 1: value }));
  for (const count of [
    [{ denominationCents: 3, quantity: 1 }],
    [
      { denominationCents: 1, quantity: 1 },
      { denominationCents: 1, quantity: 2 },
    ],
    [{ denominationCents: 50000, quantity: Number.MAX_SAFE_INTEGER }],
  ])
    assert.throws(() => cashCountTotal(count));
});
