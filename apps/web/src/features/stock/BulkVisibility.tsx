import { useState } from 'react';
import type { Item } from '../../models';
import { useOperation } from '../../hooks/useOperation';
import { OperationFeedback } from '../../components/forms/OperationFeedback';
import { Button } from '../../components/ui/button';
export function BulkVisibility({ items, onSaved }: { items: Item[]; onSaved: () => void }) {
  const [selected, setSelected] = useState<string[]>([]),
    [message, setMessage] = useState('');
  const op = useOperation<{ updatedCount: number }>('stock-visibility');
  async function save(hidden: boolean) {
    const result = await op.submit('/stock/visibility', {
      operationId: crypto.randomUUID(),
      itemIds: selected,
      hidden,
    });
    if (result) {
      setMessage(`${result.updatedCount} article(s) mis à jour.`);
      setSelected([]);
      op.release();
      onSaved();
    }
  }
  return (
    <details className="detail-panel">
      <summary>Visibilité en lot ({selected.length})</summary>
      <p>
        Les articles masqués restent vendables en boutique. La sélection est indépendante du panier.
      </p>
      <fieldset disabled={op.frozen}>
        <div className="filter-bar">
          <Button
            variant="outline"
            onClick={() =>
              setSelected((previous) =>
                [...new Set([...previous, ...items.map((item) => item._id)])].slice(0, 500),
              )
            }
          >
            Sélectionner cette page
          </Button>
          <Button variant="ghost" onClick={() => setSelected([])}>
            Effacer la sélection
          </Button>
        </div>
        <div className="record-list">
          {items.map((item) => (
            <label className="record-row" key={item._id}>
              <input
                type="checkbox"
                checked={selected.includes(item._id)}
                disabled={!selected.includes(item._id) && selected.length >= 500}
                onChange={(event) =>
                  setSelected((previous) =>
                    event.target.checked
                      ? [...previous, item._id]
                      : previous.filter((id) => id !== item._id),
                  )
                }
              />
              <span>
                {item.name}
                <small>{item.hiddenFromCatalogue ? 'Masqué' : 'Visible'}</small>
              </span>
            </label>
          ))}
        </div>
        <div className="filter-bar">
          <Button disabled={!selected.length} onClick={() => void save(false)}>
            Afficher la sélection
          </Button>
          <Button variant="outline" disabled={!selected.length} onClick={() => void save(true)}>
            Masquer la sélection
          </Button>
        </div>
      </fieldset>
      {op.current && (
        <Button disabled={op.busy} onClick={() => void save(false)}>
          Vérifier la même opération
        </Button>
      )}
      <OperationFeedback {...op} />
      <p role="status">{message}</p>
    </details>
  );
}
