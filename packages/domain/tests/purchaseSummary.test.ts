import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizePurchase } from '../src/purchaseSummary';
test('purchase summary keeps recorded payment separate from acquisition cost and estimates gross profit', () => {
  const summary = summarizePurchase(
    [
      { purchasePriceCents: 5000, askingPriceCents: 8000 },
      { purchasePriceCents: 2000, askingPriceCents: 4000 },
    ],
    { day: '2026-12-14', cashCents: 3000, bankCents: 4000 },
  );
  assert.equal(summary.totalCostCents, 7000);
  assert.equal(summary.expectedSalesCents, 12000);
  assert.equal(summary.potentialProfitCents, 5000);
  assert.equal(summary.payment?.totalCents, 7000);
  assert.equal(summary.paymentNeedsReview, false);
});
test('unknown amounts are never shown as zero or as full totals; recorded payments survive price corrections', () => {
  const summary = summarizePurchase([{ purchasePriceCents: 100 }, { askingPriceCents: 200 }]);
  assert.equal(summary.totalCostCents, null);
  assert.equal(summary.expectedSalesCents, null);
  assert.equal(summary.potentialProfitCents, null);
  assert.equal(summary.payment, null);
  assert.equal(summary.missingCosts, 1);
  assert.equal(summary.missingPrices, 1);
  assert.equal(
    summarizePurchase([{ purchasePriceCents: 200, askingPriceCents: 100 }], {
      day: '2026-12-14',
      cashCents: 100,
      bankCents: 0,
    }).paymentNeedsReview,
    true,
  );
  assert.equal(
    summarizePurchase([{ purchasePriceCents: 200, askingPriceCents: 100 }]).potentialProfitCents,
    -100,
  );
});
test('zero prices remain valid and unsafe amounts fail explicitly', () => {
  assert.equal(
    summarizePurchase([{ purchasePriceCents: 0, askingPriceCents: 0 }]).potentialProfitCents,
    0,
  );
  assert.throws(
    () =>
      summarizePurchase([
        { purchasePriceCents: Number.MAX_SAFE_INTEGER },
        { purchasePriceCents: 1 },
      ]),
    /INVALID_PURCHASE_AMOUNT/,
  );
});

test('partial estimates compare sales and costs on the same priced articles only', () => {
  const summary = summarizePurchase([
    { purchasePriceCents: 500, askingPriceCents: 800 },
    { purchasePriceCents: 200, askingPriceCents: 0 },
    { purchasePriceCents: 900 },
    { askingPriceCents: 1000 },
  ]);
  assert.equal(summary.potentialProfitCents, null);
  assert.equal(summary.expectedSalesCents, null);
  assert.deepEqual(summary.pricedItems, {
    itemCount: 2, costCents: 700, salesCents: 800, profitCents: 100,
  });
  assert.deepEqual(summarizePurchase([{ purchasePriceCents: 100 }]).pricedItems, {
    itemCount: 0, costCents: 0, salesCents: 0, profitCents: 0,
  });
});
