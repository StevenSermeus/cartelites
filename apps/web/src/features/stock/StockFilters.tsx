import '../sales/sales-workspace.css';
import {
  stockFilterChoices,
  type StockFilterValues,
} from '../../../../../packages/domain/src/stockFilters';
import { catalogueGrades } from '../../../../../packages/domain/src/catalogueFilters';
import { useResource } from '../../hooks/useResource';
import { LoadState } from '../../components/workspace/LoadState';
import { Button } from '../../components/ui/button';
export function StockFilters({
  value,
  onChange,
}: {
  value: StockFilterValues;
  onChange: (value: StockFilterValues) => void;
}) {
  const options = useResource<{ series: string[]; companies: string[] }>('/stock/filter-options');
  const active = Object.values(value).filter((entry) => entry && entry !== 'all').length;
  return (
    <details className="detail-panel stock-filter-panel">
      <summary>Filtres{active > 0 ? ` (${active} actif${active > 1 ? 's' : ''})` : ''}</summary>
      <div className="filter-bar">
        {stockFilterChoices.map((field) => (
          <label key={field.key}>
            {field.label}
            <select
              value={value[field.key] || 'all'}
              onChange={(event) => onChange({ ...value, [field.key]: event.target.value })}
            >
              {field.options.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ))}
        {[
          { key: 'series', label: 'Série / extension', options: options.data?.series ?? [] },
          {
            key: 'gradingCompany',
            label: 'Société de gradation',
            options: options.data?.companies ?? [],
          },
          { key: 'gradingGrade', label: 'Note', options: catalogueGrades },
        ].map((field) => (
          <label key={field.key}>
            {field.label}
            <select
              value={value[field.key] || ''}
              onChange={(event) => onChange({ ...value, [field.key]: event.target.value })}
            >
              <option value="">Toutes</option>
              {value[field.key] && !field.options.includes(value[field.key]) && (
                <option value={value[field.key]}>{value[field.key]}</option>
              )}
              {field.options.map((option) => (
                <option key={option} value={option}>
                  {field.key === 'gradingGrade'
                    ? option === 'A'
                      ? 'A — Authentifié'
                      : option.replace('.', ',')
                    : option}
                </option>
              ))}
            </select>
          </label>
        ))}
        <LoadState loading={options.loading} error={options.error} retry={options.reload} />
        <Button variant="outline" onClick={() => onChange({})}>
          Réinitialiser les filtres
        </Button>
      </div>
    </details>
  );
}
