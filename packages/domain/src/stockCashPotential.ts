export type StockAgeBucket = {
  label: string;
  costCents: number;
  askingCents: number;
  units: number;
  unknownCostUnits: number;
  unpricedUnits: number;
};
export const stockAgeBuckets = (): StockAgeBucket[] =>
  ['Moins de 30 jours', '30–59 jours', '60–89 jours', '90 jours et plus'].map((label) => ({
    label,
    costCents: 0,
    askingCents: 0,
    units: 0,
    unknownCostUnits: 0,
    unpricedUnits: 0,
  }));
export function addStockPotential(
  buckets: StockAgeBucket[],
  now: number,
  acquiredAt: number,
  quantity: number,
  cost: number | null | undefined,
  unitPrice: number | null | undefined,
) {
  if (quantity <= 0) return;
  const age = Math.max(0, Math.floor((now - acquiredAt) / 86400000));
  const bucket = buckets[age < 30 ? 0 : age < 60 ? 1 : age < 90 ? 2 : 3];
  const add = (a: number, b: number) => {
    const result = a + b;
    if (!Number.isSafeInteger(result)) throw new Error('AMOUNT_OVERFLOW');
    return result;
  };
  bucket.units = add(bucket.units, quantity);
  if (cost == null) bucket.unknownCostUnits = add(bucket.unknownCostUnits, quantity);
  else bucket.costCents = add(bucket.costCents, cost);
  if (unitPrice == null) bucket.unpricedUnits = add(bucket.unpricedUnits, quantity);
  else bucket.askingCents = add(bucket.askingCents, unitPrice * quantity);
}
export function estimatedStockCash(cents: number, discountPercent: number, feesPercent: number) {
  return Math.round(cents * (1 - discountPercent / 100) * (1 - feesPercent / 100));
}
