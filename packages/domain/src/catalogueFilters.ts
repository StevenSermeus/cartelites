export const catalogueGrades = [
  ...Array.from({ length: 19 }, (_, index) => String(1 + index / 2)),
  'A',
];
/** A selected grade is exact: 1 must not match 10, nor 9 match 9.5. */
export function matchesCatalogueGrade(actual: string | undefined, selected: string) {
  const normalize = (value: string) => value.trim().replace(',', '.').toUpperCase();
  return !selected || normalize(actual ?? '') === normalize(selected);
}
