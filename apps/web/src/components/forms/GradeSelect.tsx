import type { ComponentProps } from 'react';
import { catalogueGrades } from '../../../../../packages/domain/src/catalogueFilters';

export function GradeSelect({
  value,
  ...props
}: Omit<ComponentProps<'select'>, 'value' | 'children'> & { value: string }) {
  return (
    <select value={value} {...props}>
      <option value="">Non renseignée</option>
      {value && !catalogueGrades.includes(value) && (
        <option value={value}>{value} (valeur existante)</option>
      )}
      {catalogueGrades.map((grade) => (
        <option key={grade} value={grade}>
          {grade === 'A' ? 'A — Authentifié' : grade.replace('.', ',')}
        </option>
      ))}
    </select>
  );
}
