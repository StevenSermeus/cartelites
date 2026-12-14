import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateExchangeCost,
  discountedTradeValue,
  exchangeTotals,
  exchangeLinePayload,
  emptyExchangeLine,
} from '../src/exchange';
const line = (valueCents: number) => ({ name: 'Carte', quantity: 1, valueCents });
test('trade value is independent from the historical cost and resale target', () => {
  assert.deepEqual(
    exchangeTotals([line(1300)], [{ ...line(1300), askingPriceCents: 1800 }], 'none', 0, 0),
    { given: 1300, received: 1300, payment: 0 },
  );
  assert.deepEqual(allocateExchangeCost(1000, 'none', 0, [1300]), {
    costs: [1000],
    transferredCostCents: 1000,
    realizedGainCents: 0,
  });
});
test('mixed payments adjust cost in both directions and excess cash is realized once', () => {
  exchangeTotals([line(1800)], [line(1300)], 'received', 200, 300);
  assert.deepEqual(allocateExchangeCost(1000, 'received', 500, [1300]).costs, [500]);
  exchangeTotals([line(1300)], [line(1800)], 'paid', 200, 300);
  assert.deepEqual(allocateExchangeCost(1000, 'paid', 500, [1800]).costs, [1500]);
  assert.deepEqual(allocateExchangeCost(100, 'received', 500, [1300]), {
    costs: [0],
    transferredCostCents: 0,
    realizedGainCents: 400,
  });
});
test('allocation preserves every cent including large integer amounts', () => {
  assert.deepEqual(allocateExchangeCost(1000, 'none', 0, [1, 1, 1]).costs, [334, 333, 333]);
  for (let total = 0; total < 1000; total++)
    assert.equal(
      allocateExchangeCost(total, 'none', 0, [7, 13, 39]).costs.reduce((a, b) => a + b, 0),
      total,
    );
  assert.equal(
    allocateExchangeCost(Number.MAX_SAFE_INTEGER, 'none', 0, [100, 200, 900]).costs.reduce(
      (a, b) => a + b,
      0,
    ),
    Number.MAX_SAFE_INTEGER,
  );
});
test('invalid balances, zero values, fractional quantities and overflow are rejected', () => {
  assert.throws(() => exchangeTotals([line(1300)], [line(1200)], 'none', 0, 0), /équilibrées/);
  assert.throws(() => exchangeTotals([line(0)], [line(0)], 'none', 0, 0), /supérieure/);
  assert.throws(
    () => exchangeTotals([{ ...line(100), quantity: 1.5 }], [line(100)], 'none', 0, 0),
    /quantités/,
  );
  assert.throws(() => exchangeTotals([line(100)], [line(100)], 'none', 1, 0), /sens/);
  assert.throws(() => allocateExchangeCost(Number.MAX_SAFE_INTEGER, 'paid', 1, [1]), /élevé/);
});
test('optional discount computes trade value without changing resale price', () => {
  const result = exchangeLinePayload({
    ...emptyExchangeLine(),
    name: 'Carte',
    estimate: '20',
    discount: '35',
    asking: '18',
  });
  assert.equal(result.valueCents, 1300);
  assert.equal(result.askingPriceCents, 1800);
  assert.equal(discountedTradeValue(10000, 29.99), 7001);
  assert.throws(() => discountedTradeValue(1000, 100), /décote/);
  assert.throws(
    () =>
      exchangeTotals(
        [line(1300)],
        [{ ...line(1300), estimatedValueCents: 2000, discountPercent: 20 }],
        'none',
        0,
        0,
      ),
    /décote/,
  );
});
