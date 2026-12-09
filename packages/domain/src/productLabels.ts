const languages: Record<string, string> = {
  fr: 'Français',
  en: 'Anglais',
  ja: 'Japonais',
  zh: 'Chinois',
};
const conditions: Record<string, string> = {
  M: 'Neuf',
  NM: 'Quasi neuf',
  EX: 'Excellent',
  GD: 'Bon état',
  LP: 'Légèrement joué',
  PL: 'Joué',
  PO: 'Abîmé',
};
export const languageLabel = (value?: string) => (value ? (languages[value] ?? value) : '');
export const conditionLabel = (value?: string) => (value ? (conditions[value] ?? value) : '');
