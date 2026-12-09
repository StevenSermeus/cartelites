import { moneyInput } from './purchaseEntry';
export type SaleItemDetails = {
  publicId?: string;
  series?: string;
  identifier?: string;
  language?: string;
  condition?: string;
  gradingCompany?: string;
  gradingGrade?: string;
  purchaseReference?: string;
  catalogueImageUrl?: string;
  photos?: { _id: string; filename: string; contentType?: string }[];
};
/** Display snapshot only: never included in the financial API payload. */
export function saleItemDetails(item: SaleItemDetails): SaleItemDetails {
  const {
    publicId,
    series,
    identifier,
    language,
    condition,
    gradingCompany,
    gradingGrade,
    purchaseReference,
    catalogueImageUrl,
    photos,
  } = item;
  return {
    publicId,
    series,
    identifier,
    language,
    condition,
    gradingCompany,
    gradingGrade,
    purchaseReference,
    catalogueImageUrl,
    photos,
  };
}
export function saleEntryDescription(row: SaleEntry) {
  const d = row.details;
  return d
    ? [
        d.series,
        d.identifier,
        d.language?.toUpperCase(),
        d.condition,
        [d.gradingCompany, d.gradingGrade?.replace('.', ',')].filter(Boolean).join(' '),
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
}
export type SaleEntry = {
  details?: SaleItemDetails;
  itemId: string;
  name: string;
  unitPrice: string;
  quantity: string;
  maximum: number;
};
export function saleEntryPayload(row: SaleEntry) {
  const unit = moneyInput(row.unitPrice),
    quantity = /^\d+$/.test(row.quantity) ? Number(row.quantity) : NaN;
  if (
    unit === null ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > row.maximum ||
    quantity > 100000
  )
    throw new Error(`Vérifiez le prix et la quantité de « ${row.name} ».`);
  const salePriceCents = unit * quantity;
  if (!Number.isSafeInteger(salePriceCents)) throw new Error('Montant trop élevé.');
  // The API expects the complete line amount, not the unit price.
  return { itemId: row.itemId, quantity, salePriceCents };
}
export function saleEntriesTotal(rows: readonly SaleEntry[]): number | null {
  try {
    const total = rows.reduce((sum, row) => sum + saleEntryPayload(row).salePriceCents, 0);
    return Number.isSafeInteger(total) ? total : null;
  } catch {
    return null;
  }
}
