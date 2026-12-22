import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateExchangeCost,
  discountedTradeValue,
  exchangeTotals,
  exchangeLinePayload,
  exchangeLinesPayload,
  exchangeComplement,
  emptyExchangeLine,
  updateExchangeDraftLine,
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
test('a shared discount applies to the lot total instead of rounding every card up', () => {
  const cards = (count: number, estimate: string, discount: string) =>
    Array.from({ length: count }, () => ({
      ...emptyExchangeLine(),
      name: 'Carte',
      estimate,
      discount,
    }));
  const ten = exchangeLinesPayload(cards(10, '1.25', '30'));
  assert.equal(
    ten.reduce((n, l) => n + l.valueCents, 0),
    875,
  );
  assert.ok(ten.every((l) => l.valueCents === 87 || l.valueCents === 88));
  assert.equal(
    exchangeLinesPayload(cards(20, '0.15', '50')).reduce((n, l) => n + l.valueCents, 0),
    150,
  );
  const mixed = exchangeLinesPayload([
    ...cards(2, '1.25', '30'),
    ...cards(1, '10', '20'),
    { ...emptyExchangeLine(), name: 'Carte', value: '3' },
  ]);
  assert.deepEqual(
    mixed.map((l) => l.valueCents),
    [88, 87, 800, 300],
  );
  assert.deepEqual(exchangeTotals([line(1625)], mixed, 'received', 350, 0), {
    given: 1625,
    received: 1275,
    payment: 350,
  });
  const legacy = cards(2, '1.25', '30').map(exchangeLinePayload);
  assert.equal(exchangeTotals([line(176)], legacy, 'none', 0, 0).received, 176);
  assert.throws(
    () =>
      exchangeTotals(
        [line(176)],
        [
          { ...legacy[0], valueCents: 89 },
          { ...legacy[1], valueCents: 87 },
        ],
        'none',
        0,
        0,
      ),
    /décote/,
  );
});
test('stock lot value follows the quantity until the value is edited by hand', () => {
  const booster = { ...emptyExchangeLine(), name: 'Booster', unitPriceCents: 500, value: '5.00' };
  const three = updateExchangeDraftLine(booster, 'quantity', '3');
  assert.equal(exchangeLinePayload(three).valueCents, 1500);
  const cleared = updateExchangeDraftLine(three, 'quantity', '');
  assert.equal(updateExchangeDraftLine(cleared, 'quantity', '2').value, '10.00');
  const manual = updateExchangeDraftLine(three, 'value', '12');
  assert.equal(updateExchangeDraftLine(manual, 'quantity', '4').value, '12');
});
test('expected complement and balance errors state the remaining gap', () => {
  assert.deepEqual(exchangeComplement(1237, 1000), { direction: 'received', cents: 237 });
  assert.deepEqual(exchangeComplement(1000, 1237), { direction: 'paid', cents: 237 });
  assert.deepEqual(exchangeComplement(1000, 1000), { direction: 'none', cents: 0 });
  assert.throws(
    () => exchangeTotals([line(1237)], [line(1000)], 'received', 200, 0),
    /Écart de 0,37 €/,
  );
});
