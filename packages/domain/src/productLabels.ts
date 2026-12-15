const languages: Record<string, string> = {
  fr: 'Français',
  en: 'Anglais',
  ja: 'Japonais',
  zh: 'Chinois',
};
const conditions: Record<string, string> = {
  M: 'Mint',
  NM: 'Near Mint',
  EX: 'Excellent',
  GD: 'Good',
  LP: 'Light Played',
  PL: 'Played',
  PO: 'Poor',
};
export const languageLabel = (value?: string) => (value ? (languages[value] ?? value) : '');
export const conditionLabel = (value?: string) => (value ? (conditions[value] ?? value) : '');
