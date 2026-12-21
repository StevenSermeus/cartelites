import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyBreakdown, dayRange, monthValue, shiftDay } from '../src/dailyBreakdown';

test('month value treats stock bought with cash as neutral and counts margins', () => {
  const days = [
    { key: '2026-01-20', cashOut: 5000, stockDelta: 5000 },
    { key: '2026-02-03', cashOut: 2000, stockDelta: 2000 },
    { key: '2026-02-10', cashIn: 1500, stockDelta: -1000 },
  ];
  const current = { stockValueCents: 6000, stockUnits: 0 };
  const expenses = [{ day: '2026-02-11', amountCents: 100 }];
  const feb = monthValue(days, expenses, current, '2026-02', '2026-02-15');
  assert.deepEqual(feb, {
    stockStartCents: 5000,
    stockEndCents: 6000,
    stockDeltaCents: 1000,
    cashCents: -600,
    createdCents: 400,
  });
  const jan = monthValue(days, [], current, '2026-01', '2026-02-15');
  assert.equal(jan.stockEndCents, 5000);
  assert.equal(jan.createdCents, 0);
});

test('day ranges cross month, year and leap-day boundaries', () => {
  assert.equal(shiftDay('2028-03-01', -1), '2028-02-29');
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(dayRange('2026-03-30', 3), ['2026-03-28', '2026-03-29', '2026-03-30']);
});

test('stock history walks back from the current valuation and daily profit nets losses', () => {
  const days = [
    { key: '2026-02-01', purchases: 1000, stockDelta: 1000, unitsDelta: 4 },
    {
      key: '2026-02-03',
      revenue: 1500,
      sales: 1000,
      soldUnits: 2,
      soldCost: 500,
      commissions: 100,
      gains: 1100,
      losses: 50,
      stockDelta: -600,
      unitsDelta: -3,
    },
    { key: '2026-02-10', stockDelta: 300, unitsDelta: 1 },
  ];
  const [before, purchase, quiet, sale] = dailyBreakdown(
    days,
    { stockValueCents: 2700, stockUnits: 12 },
    ['2026-01-31', '2026-02-01', '2026-02-02', '2026-02-03'],
  );
  assert.equal(before.stockEndCents, 2000);
  assert.equal(purchase.stockStartCents, 2000);
  assert.equal(purchase.stockEndCents, 3000);
  assert.equal(purchase.unitsEnd, 14);
  assert.equal(quiet.stockDeltaCents, 0);
  assert.equal(quiet.stockEndCents, 3000);
  assert.equal(sale.stockEndCents, 2400);
  assert.equal(sale.unitsStart, 14);
  assert.equal(sale.unitsEnd, 11);
  assert.equal(sale.revenueCents, 1500);
  assert.equal(sale.paidSalesCents, 1000);
  assert.equal(sale.profitCents, 1050);
  assert.equal(sale.commissionCents, 100);
});
