import test from 'node:test';
import assert from 'node:assert/strict';
import { stockAgeBuckets, addStockPotential, estimatedStockCash } from '../src/stockCashPotential';
test('stock aging preserves costs and quantities at exact boundaries, including missing prices', () => {
  const buckets = stockAgeBuckets(),
    now = 100 * 86400000;
  for (const age of [0, 29, 30, 59, 60, 89, 90, 100])
    addStockPotential(buckets, now, now - age * 86400000, 2, 101, 200);
  assert.deepEqual(
    buckets.map((b) => b.units),
    [4, 4, 4, 4],
  );
  assert.deepEqual(
    buckets.map((b) => b.costCents),
    [202, 202, 202, 202],
  );
  assert.deepEqual(
    buckets.map((b) => b.askingCents),
    [800, 800, 800, 800],
  );
  addStockPotential(buckets, now, now, 3, null, null);
  assert.equal(buckets[0].unknownCostUnits, 3);
  assert.equal(buckets[0].unpricedUnits, 3);
  addStockPotential(buckets, now, now, 0, 1000, 1000);
  assert.equal(buckets[0].askingCents, 800);
});
test('remaining cash applies discount then selling fees, without subtracting sunk purchase costs', () => {
  assert.equal(estimatedStockCash(100000, 10, 5), 85500);
  assert.equal(estimatedStockCash(100000, 100, 5), 0);
  assert.equal(estimatedStockCash(100000, 0, 0), 100000);
});
test('stock values cannot silently overflow integer cents', () => {
  assert.throws(
    () => addStockPotential(stockAgeBuckets(), 0, 0, 2, 1, Number.MAX_SAFE_INTEGER),
    /AMOUNT_OVERFLOW/,
  );
});
