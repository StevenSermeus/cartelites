export type PurchaseSummary = {
  itemCount: number;
  totalCostCents: number | null;
  expectedSalesCents: number | null;
  potentialProfitCents: number | null;
  missingCosts: number;
  missingPrices: number;
  pricedItems?: {
    itemCount: number;
    costCents: number;
    salesCents: number;
    profitCents: number;
  };
  payment: { day: string; cashCents: number; bankCents: number; totalCents: number } | null;
  paymentNeedsReview: boolean;
};
export function summarizePurchase(
  items: Iterable<{ purchasePriceCents?: number | null; askingPriceCents?: number | null }>,
  payment?: { day: string; cashCents: number; bankCents: number } | null,
): PurchaseSummary {
  let itemCount = 0,
    cost = 0,
    sales = 0,
    missingCosts = 0,
    missingPrices = 0;
  const pricedItems = { itemCount: 0, costCents: 0, salesCents: 0, profitCents: 0 };
  const add = (a: number, b: number) => {
    if (!Number.isSafeInteger(b) || b < 0 || !Number.isSafeInteger(a + b))
      throw new Error('INVALID_PURCHASE_AMOUNT');
    return a + b;
  };
  for (const item of items) {
    itemCount++;
    if (item.purchasePriceCents == null) missingCosts++;
    else cost = add(cost, item.purchasePriceCents);
    if (item.askingPriceCents == null) missingPrices++;
    else sales = add(sales, item.askingPriceCents);
    if (item.purchasePriceCents != null && item.askingPriceCents != null) {
      pricedItems.itemCount++;
      pricedItems.costCents = add(pricedItems.costCents, item.purchasePriceCents);
      pricedItems.salesCents = add(pricedItems.salesCents, item.askingPriceCents);
    }
  }
  pricedItems.profitCents = pricedItems.salesCents - pricedItems.costCents;
  const paid = payment
    ? {
        day: payment.day,
        cashCents: payment.cashCents,
        bankCents: payment.bankCents,
        totalCents: add(payment.cashCents, payment.bankCents),
      }
    : null;
  return {
    itemCount,
    totalCostCents: missingCosts ? null : cost,
    expectedSalesCents: missingPrices ? null : sales,
    potentialProfitCents: missingCosts || missingPrices ? null : sales - cost,
    missingCosts,
    missingPrices,
    pricedItems,
    payment: paid,
    paymentNeedsReview: !!paid && (!!missingCosts || paid.totalCents !== cost),
  };
}
