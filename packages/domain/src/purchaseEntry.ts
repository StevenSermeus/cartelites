import { assertCatalogueBusinessLanguage, type CatalogueReference } from './cardCatalogue';
export type PurchaseEntry = {
  productType?: 'card' | 'sealed' | 'other';
  localPhoto?: { dataUrl: string; filename: string; operationId: string };
  key: string;
  name: string;
  tcg: 'pokemon' | 'riftbound' | 'other';
  series: string;
  identifier: string;
  language:
    | 'fr'
    | 'en'
    | 'ja'
    | 'zh'
    | 'zh-Hans'
    | 'zh-Hant'
    | 'ko'
    | 'th'
    | 'id'
    | 'de'
    | 'it'
    | 'es'
    | 'pt'
    | 'es-419'
    | 'nl'
    | 'ru'
    | 'pl';
  condition: 'M' | 'NM' | 'EX' | 'GD' | 'LP' | 'PL' | 'PO';
  marketValue: string;
  discountPercent: string;
  askingPrice: string;
  gradingCompany?: string;
  gradingGrade?: string;
  gradingCertificate?: string;
  gradingNotes?: string;
  catalogueReference?: CatalogueReference;
  catalogueCardId?: string;
  catalogueSetId?: string;
  catalogueImageUrl?: string;
};
export function moneyInput(text: string): number | null {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(text.trim())) return null;
  const cents = Math.round(Number(text.replace(',', '.')) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}
export function purchaseEntryValue(row: Pick<PurchaseEntry, 'marketValue' | 'discountPercent'>) {
  const market = moneyInput(row.marketValue),
    percent = moneyInput(row.discountPercent);
  if (market === null || percent === null || percent > 10000) return null;
  const purchase = Math.round((market * percent) / 10000);
  if (!Number.isSafeInteger(market * percent) || !Number.isSafeInteger(purchase)) return null;
  return { marketCents: market, purchaseCents: purchase };
}
export function purchaseEntriesTotal(rows: readonly PurchaseEntry[]) {
  let total = 0;
  for (const row of rows) {
    const value = purchaseEntryValue(row);
    if (!value) return null;
    total += value.purchaseCents;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}
export function purchaseEntryPayload(row: PurchaseEntry) {
  assertCatalogueBusinessLanguage(row.catalogueReference, row.language);
  const value = purchaseEntryValue(row),
    asking = moneyInput(row.askingPrice || row.marketValue);
  if (!row.name.trim() || !value || asking === null)
    throw new Error(
      `Vérifiez le nom, les prix et le pourcentage de « ${row.name || 'la carte'} ».`,
    );
  if (row.gradingCompany && !row.gradingGrade?.trim())
    throw new Error('Renseignez la note de la carte gradée.');
  return {
    name: row.name.trim(),
    productType: row.productType ?? 'card',
    tcg: row.tcg,
    series: row.series.trim() || undefined,
    identifier: row.identifier.trim() || undefined,
    language: row.language,
    condition: !row.productType || row.productType === 'card' ? row.condition : undefined,
    marketValueCents: value.marketCents,
    discountPercent: moneyInput(row.discountPercent)! / 100,
    purchasePriceCents: value.purchaseCents,
    askingPriceCents: asking,
    vatRegime: 'margin' as const,
    gradingCompany: row.gradingCompany || undefined,
    gradingGrade: row.gradingGrade?.trim() || undefined,
    gradingCertificate: row.gradingCertificate?.trim() || undefined,
    gradingNotes: row.gradingNotes?.trim() || undefined,
    catalogueReference: row.catalogueReference,
    catalogueCardId: row.catalogueReference ? undefined : row.catalogueCardId,
    catalogueSetId: row.catalogueSetId,
    catalogueImageUrl: row.catalogueImageUrl || undefined,
  };
}
