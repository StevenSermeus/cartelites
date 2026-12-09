import { useSearchParams } from 'react-router';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { shopDateTimestamp } from '../../shopFormat';
export function salesFilters(params: URLSearchParams) {
  const from = params.get('from') || '',
    to = params.get('to') || '';
  const lower = from ? shopDateTimestamp(from) : undefined;
  const next = to ? new Date(`${to}T12:00:00Z`) : null;
  if (next) next.setUTCDate(next.getUTCDate() + 1);
  const upper =
    next && Number.isFinite(next.getTime())
      ? shopDateTimestamp(next.toISOString().slice(0, 10)) - 1
      : undefined;
  const error =
    (from && !Number.isFinite(lower)) ||
    (to && !Number.isFinite(upper)) ||
    (from && to && from > to)
      ? 'Vérifiez la période.'
      : '';
  return {
    error,
    query: {
      status: params.get('status') || 'all',
      origin: params.get('origin') || 'all',
      ...(lower === undefined ? {} : { from: String(lower) }),
      ...(upper === undefined ? {} : { to: String(upper) }),
    },
  };
}
export function HistoryFilters() {
  const [params, setParams] = useSearchParams();
  function change(key: string, value: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }
  return (
    <div className="filter-bar">
      {[
        {
          key: 'status',
          label: 'Statut',
          options: [
            ['all', 'Tous'],
            ['active', 'Actives'],
            ['cancelled', 'Annulées'],
          ],
        },
        {
          key: 'origin',
          label: 'Origine',
          options: [
            ['all', 'Toutes'],
            ['purchase', 'Rachats'],
            ['supplier', 'Fournisseurs'],
            ['consignment', 'Dépôts'],
          ],
        },
      ].map((field) => (
        <label key={field.key}>
          {field.label}
          <select
            value={params.get(field.key) || 'all'}
            onChange={(event) => change(field.key, event.target.value)}
          >
            {field.options.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {['from', 'to'].map((key) => (
        <label key={key}>
          {key === 'from' ? 'Du' : 'Au'}
          <Input
            type="date"
            value={params.get(key) || ''}
            onChange={(event) => change(key, event.target.value)}
          />
        </label>
      ))}
      <Button
        variant="outline"
        onClick={() =>
          setParams(
            (previous) => {
              const next = new URLSearchParams(previous);
              for (const key of ['status', 'origin', 'from', 'to', 'paymentStatus'])
                next.delete(key);
              return next;
            },
            { replace: true },
          )
        }
      >
        Effacer les filtres
      </Button>
    </div>
  );
}
