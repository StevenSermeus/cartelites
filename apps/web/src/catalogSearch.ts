export const normalizeCardNumber = (value: string | number) => {
  const trimmed = String(value).trim().toLocaleLowerCase();
  return /^\d+$/.test(trimmed)
    ? trimmed.replace(/^0+(?=\d)/, '')
    : trimmed.replace(/[^a-z0-9]/g, '');
};
export const normalizeCardName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]/g, '');
export const parseCardSearch = (term: string) => {
  const collectorNumber = term.match(/(?:^|\s)([a-z0-9]+)\s*\/\s*(\d+)(?:\s|$)/i);
  if (collectorNumber)
    return {
      localId: collectorNumber[1],
      denominator: Number(collectorNumber[2]),
      name: term.replace(collectorNumber[0], ' ').trim(),
    };
  if (/^\d+$/.test(term) || /^[a-z]*\d+[a-z]*$/i.test(term))
    return { localId: term, denominator: undefined, name: '' };
  return { localId: undefined, denominator: undefined, name: term };
};
