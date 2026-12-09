import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../providers/AuthProvider';
import { useReadPage } from '../../useReadPage';
import type { SaleConflict } from '../../models';
import { PageHeading } from '../../components/workspace/PageHeading';
import { LoadState } from '../../components/workspace/LoadState';
import { Pagination } from '../../components/workspace/Pagination';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { formatMoney, formatDate } from '../../shopFormat';
export function Conflicts() {
  const { request } = useAuth(),
    data = useReadPage<SaleConflict>(request, '/conflicts', {}, true);
  return (
    <>
      <PageHeading
        title="À régulariser"
        description="Vérifiez chaque vente concurrente et indiquez comment elle a été traitée."
      />
      <LoadState
        loading={data.busy}
        error={data.error}
        retry={data.reload}
        empty={!data.busy && !data.items.length ? 'Aucun conflit dans cette page.' : undefined}
      />
      <div className="form-stack">
        {data.items.map((row) => (
          <Conflict key={row._id} row={row} onResolved={data.reload} />
        ))}
      </div>
      <Pagination
        page={data.number}
        previous={data.previous}
        next={data.next}
        hasPrevious={data.hasPrevious}
        hasNext={data.hasNext}
        busy={data.busy}
      />
    </>
  );
}
function Conflict({ row, onResolved }: { row: SaleConflict; onResolved: () => void }) {
  const { request } = useAuth(),
    [note, setNote] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function resolve() {
    if (busy || !note.trim()) return;
    setBusy(true);
    setError('');
    try {
      await request('/conflicts/resolve', {
        method: 'POST',
        body: JSON.stringify({ conflictId: row._id, resolutionNote: note.trim() }),
      });
      onResolved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Résolution non confirmée.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="detail-panel form-stack">
      <h2>{row.itemName}</h2>
      <p>
        {formatDate(row.occurredAt)} · {formatMoney(row.salePriceCents)}
      </p>
      <Link to={`/admin/stock/${encodeURIComponent(row.itemId)}`}>
        Vérifier le stock et son historique
      </Link>
      <label>
        Comment ce conflit a-t-il été traité ?
        <Input
          value={note}
          disabled={busy}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Ex. paiement restitué au client"
        />
      </label>
      <LoadState error={error} />
      <Button disabled={busy || !note.trim()} onClick={() => void resolve()}>
        {busy ? 'Enregistrement…' : 'Marquer comme traité'}
      </Button>
    </article>
  );
}
