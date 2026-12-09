import { useState } from 'react';
import {
  moneyInput,
  purchaseEntriesTotal,
  type PurchaseEntry,
} from '../../../../../packages/domain/src/purchaseEntry';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { formatMoney } from '../../shopFormat';
export function PurchaseValuation({
  rows,
  onChange,
}: {
  rows: PurchaseEntry[];
  onChange: (rows: PurchaseEntry[]) => void;
}) {
  const [percent, setPercent] = useState('80'),
    [selected, setSelected] = useState<string[]>([]);
  const cents = moneyInput(percent),
    valid = cents !== null && cents <= 10000;
  const next = rows.map((row) =>
      selected.includes(row.key) ? { ...row, discountPercent: percent } : row,
    ),
    total = purchaseEntriesTotal(next);
  return (
    <details className="detail-panel">
      <summary>Estimation et pourcentage de reprise en lot</summary>
      <p>Sélectionnez les cartes auxquelles appliquer le même pourcentage.</p>
      <Button variant="outline" onClick={() => setSelected(rows.map((row) => row.key))}>
        Sélectionner toutes les cartes
      </Button>
      {rows.map((row) => (
        <label key={row.key} className="record-row">
          <input
            type="checkbox"
            checked={selected.includes(row.key)}
            onChange={(event) =>
              setSelected((previous) =>
                event.target.checked
                  ? [...previous, row.key]
                  : previous.filter((key) => key !== row.key),
              )
            }
          />
          {row.name} · {row.discountPercent} %
        </label>
      ))}
      <label>
        Pourcentage de reprise
        <Input
          inputMode="decimal"
          value={percent}
          onChange={(event) => setPercent(event.target.value)}
        />
      </label>
      <p>
        Nouveau total :{' '}
        {valid && total !== null
          ? formatMoney(total)
          : 'Vérifiez les cotes et le pourcentage (0 à 100 %).'}
      </p>
      <Button
        disabled={!selected.length || !valid || total === null}
        onClick={() => onChange(next)}
      >
        Appliquer aux cartes sélectionnées
      </Button>
    </details>
  );
}
