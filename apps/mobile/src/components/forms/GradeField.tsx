import { catalogueGrades } from '../../../../../packages/domain/src/catalogueFilters';
import { SelectionField } from './SelectionField';

export function GradeField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <SelectionField
      label="Note"
      searchLabel="Rechercher une note"
      value={value}
      options={[
        { value: '', label: 'Non renseignée' },
        ...(value && !catalogueGrades.includes(value) ? [{ value, label: value }] : []),
        ...catalogueGrades.map((grade) => ({
          value: grade,
          label: grade === 'A' ? 'A — Authentifié' : grade.replace('.', ','),
        })),
      ]}
      onChange={onChange}
    />
  );
}
