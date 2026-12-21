import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyBreakdown, dayRange, shiftDay } from '../src/dailyBreakdown';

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
