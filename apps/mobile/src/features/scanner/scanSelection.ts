import {
  CatalogueReferenceSchema,
  checkScanLanguage,
  type CatalogueCard,
  type BusinessLanguage,
} from '@tcg-marge/domain';
import { finishLabel } from './resultChoices';
import type { AttachmentFile } from '../../data/apiRepository';
export type ScanSelection = {
  recognition: { card: CatalogueCard; language: BusinessLanguage };
};
/** Unknown OCR language may be explicitly confirmed by the user for this exact reference. */
export function selectionLanguageDecision(
  card: CatalogueCard,
  detected: string | undefined,
  selected: readonly string[],
  confirmedLanguage?: string,
) {
  const detectedDecision = checkScanLanguage(detected, selected);
  if (
    !detectedDecision.ok &&
    detectedDecision.code === 'unknown_language' &&
    confirmedLanguage === card.reference.printedLanguage
  ) {
    return checkScanLanguage(confirmedLanguage, selected);
  }
  return detectedDecision;
}
export function confirmedSelection(
  _photo: AttachmentFile,
  card: CatalogueCard,
  detected: string | undefined,
  selected: readonly string[],
  finish?: string,
  confirmedLanguage?: string,
): ScanSelection {
  const decision = selectionLanguageDecision(card, detected, selected, confirmedLanguage);
  if (!decision.ok) throw new Error(decision.message);
  const reference = CatalogueReferenceSchema.parse(card.reference);
  if (reference.provider !== 'cardcorpus' || reference.printedLanguage !== decision.printedLanguage)
    throw new Error('La langue détectée ne correspond pas à cette référence. Reprenez la photo.');
  const label = finish?.trim() ? finishLabel(finish.trim()) : undefined;
  const suffix = label ? ` — ${label}` : '';
  const name =
    suffix && !card.name.toLowerCase().endsWith(suffix.toLowerCase())
      ? `${card.name}${suffix}`
      : card.name;
  return { recognition: { card: { ...card, name, reference }, language: decision.language } };
}
