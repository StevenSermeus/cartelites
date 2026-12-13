import { euroDenominations } from '../../../../../packages/domain/src/cashCount';
import { Input } from '../ui/input';
import { formatMoney } from '../../shopFormat';

export function CashCountFields({
  values,
  onChange,
}: {
  values: Record<number, string>;
  onChange: (values: Record<number, string>) => void;
}) {
  return (
    <div className="cash-count-groups">
      {[
        { title: 'Billets', values: euroDenominations.filter((n) => n >= 500) },
        { title: 'Pièces', values: euroDenominations.filter((n) => n < 500) },
      ].map((group) => (
        <div key={group.title}>
          <h3>{group.title}</h3>
          <div className="cash-count-grid">
            {group.values.map((n) => (
              <label key={n}>
                {formatMoney(n)}
                <Input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  aria-label={`Nombre de ${n >= 500 ? 'billets' : 'pièces'} de ${formatMoney(n)}`}
                  value={values[n] ?? ''}
                  onChange={(e) => onChange({ ...values, [n]: e.target.value })}
                />
                <small>
                  {/^\d+$/.test(values[n] ?? '') && Number.isSafeInteger(Number(values[n]) * n)
                    ? formatMoney(Number(values[n]) * n)
                    : formatMoney(0)}
                </small>
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
