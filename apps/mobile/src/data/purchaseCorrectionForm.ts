import {
  type CorrectionDraft,
  type CorrectionItem,
  correctionLine,
  correctionPurchaseCents,
} from '../../../../packages/domain/src/purchaseCorrection';
import type { PurchaseDraft } from './apiRepository';
import { emptyDraft } from './newPurchaseDraft';

export function correctionFormRow(row: CorrectionDraft): PurchaseDraft {
  return {
    ...emptyDraft(),
    ...row,
    key: row.key,
    series: row.series ?? '',
    identifier: row.identifier ?? '',
    language: row.language ?? 'fr',
    condition: row.condition ?? 'NM',
    marketValue: row.marketInput,
    discountPercent: row.percentInput,
    askingPrice: row.askingInput,
    catalogueImageUrl: row.catalogueImageUrl ?? '',
  };
}
const fields = [
  ['name', 'name'],
  ['productType', 'productType'],
  ['series', 'series'],
  ['identifier', 'identifier'],
  ['language', 'language'],
  ['condition', 'condition'],
  ['marketValue', 'marketInput'],
  ['discountPercent', 'percentInput'],
  ['askingPrice', 'askingInput'],
  ['catalogueReference', 'catalogueReference'],
  ['catalogueImageUrl', 'catalogueImageUrl'],
  ['gradingCompany', 'gradingCompany'],
  ['gradingGrade', 'gradingGrade'],
  ['gradingCertificate', 'gradingCertificate'],
  ['gradingNotes', 'gradingNotes'],
] as const;
/** Only edited fields are patched: display defaults must not rewrite historical metadata or prices. */
export function correctionFormChanges(
  row: CorrectionDraft,
  next: PurchaseDraft,
): Partial<CorrectionDraft> {
  const previous = correctionFormRow(row);
  const changes: Record<string, unknown> = {};
  for (const [source, target] of fields)
    if (previous[source] !== next[source]) changes[target] = next[source];
  return changes as Partial<CorrectionDraft>;
}
export function correctionFormCost(row: CorrectionDraft, original?: CorrectionItem): number | null {
  try {
    return correctionPurchaseCents(correctionLine(row), original);
  } catch {
    return null;
  }
}
