import { type PurchaseDraft } from '../data/apiRepository';
const amount = (v: string) => Number(v.replace(',', '.')) || 0;
export const purchaseTotal = (rows: PurchaseDraft[]) =>
  rows
    .filter((r) => r.included)
    .reduce((s, r) => s + Math.round(amount(r.marketValue) * amount(r.discountPercent)), 0) / 100;
