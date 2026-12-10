/** Printed languages remain exact; legacy zh remains readable but is never emitted by recognition. */
export const recognitionCatalogs = {
  en: 'english',
  ja: 'japanese',
  'zh-Hans': 'zh-hans',
  ko: 'korean',
  'zh-Hant': 'zh-hant',
  th: 'thai',
  id: 'indonesian',
  fr: 'french',
  de: 'german',
  it: 'italian',
  es: 'spanish',
  pt: 'portuguese',
  'es-419': 'latin-american-spanish',
  nl: 'dutch',
  ru: 'russian',
  pl: 'polish',
} as const;
export type RecognitionLanguage = keyof typeof recognitionCatalogs;
export const recognitionLanguageLabels: Record<RecognitionLanguage, string> = {
  en: 'Anglais',
  ja: 'Japonais',
  'zh-Hans': 'Chinois simplifié',
  ko: 'Coréen',
  'zh-Hant': 'Chinois traditionnel',
  th: 'Thaï',
  id: 'Indonésien',
  fr: 'Français',
  de: 'Allemand',
  it: 'Italien',
  es: 'Espagnol',
  pt: 'Portugais',
  'es-419': 'Espagnol latino-américain',
  nl: 'Néerlandais',
  ru: 'Russe',
  pl: 'Polonais',
};
export type BusinessLanguage = RecognitionLanguage | 'zh';
// Default recognition packs; additional published languages may be selected.
export const defaultRecognitionLanguages: readonly RecognitionLanguage[] = [
  'fr',
  'en',
  'ja',
  'zh-Hans',
  'zh-Hant',
];
export function isRecognitionLanguage(value: string): value is RecognitionLanguage {
  return Object.prototype.hasOwnProperty.call(recognitionCatalogs, value);
}
export function validateRecognitionSelection(values: readonly string[]): RecognitionLanguage[] {
  if (!values.length) throw new Error('Sélectionnez au moins une langue.');
  if (values.some((value) => !isRecognitionLanguage(value)))
    throw new Error('Langue de reconnaissance inconnue.');
  return [...new Set(values)] as RecognitionLanguage[];
}
export type ScanLanguageDecision =
  | { ok: true; language: BusinessLanguage; printedLanguage: RecognitionLanguage }
  | {
      ok: false;
      code: 'unsupported_language' | 'disabled_language' | 'unknown_language';
      message: string;
    };
/** Run on receipt AND confirmation. The caller must pass the actual detected language,
 * never infer it from the selected catalog. Conflicting evidence is passed as undefined. */
export function checkScanLanguage(
  detected: string | undefined,
  selected: readonly string[],
): ScanLanguageDecision {
  const selection = validateRecognitionSelection(selected);
  if (!detected || !isRecognitionLanguage(detected))
    return {
      ok: false,
      code: 'unknown_language',
      message: 'Langue non déterminée. Reprenez la photo ou vérifiez la carte.',
    };
  const language: BusinessLanguage = detected;
  if (!language)
    return {
      ok: false,
      code: 'unsupported_language',
      message: `Langue non prise en charge (${recognitionLanguageLabels[detected]}). Cette carte ne peut pas être ajoutée au rachat ou au dépôt-vente.`,
    };
  if (!selection.includes(detected))
    return {
      ok: false,
      code: 'disabled_language',
      message: `La langue ${recognitionLanguageLabels[detected]} est désactivée. Activez-la puis relancez le scan.`,
    };
  return { ok: true, language, printedLanguage: detected };
}
