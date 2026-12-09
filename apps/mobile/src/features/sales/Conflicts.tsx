import { useState } from 'react';
import { View } from 'react-native';
import { Button } from 'heroui-native/button';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { PageHeading } from '../../components/workspace/PageHeading';
import { RecordCard } from '../../components/workspace/RecordCard';
import { LoadState } from '../../components/workspace/LoadState';
import { Pagination } from '../../components/workspace/Pagination';
import { FormField } from '../../components/forms/FormField';
import { usePagedData } from '../../data/usePagedData';
import { request } from '../../data/apiRepository';
import { formatShopMoney, formatShopDate } from '../../theme/shopFormatting';
type Conflict = { _id: string; itemName: string; occurredAt: number; salePriceCents: number };
export function Conflicts() {
  const data = usePagedData<Conflict>('/conflicts', {});
  return (
    <ScreenLayout>
      <PageHeading
        title="À régulariser"
        description="Vérifiez la situation réelle puis expliquez le traitement de chaque conflit."
      />
      <LoadState
        loading={data.loading}
        error={data.error}
        retry={data.reload}
        empty={!data.loading && !data.items.length ? 'Aucun conflit dans cette page.' : undefined}
      />
      {data.items.map((row) => (
        <ConflictRow key={row._id} row={row} reload={data.reload} />
      ))}
      <Pagination
        page={data.page}
        hasPrevious={data.hasPrevious}
        hasNext={!!data.nextCursor && !data.isDone}
        previous={data.previous}
        next={data.next}
        busy={data.loading}
      />
    </ScreenLayout>
  );
}
function ConflictRow({ row, reload }: { row: Conflict; reload: () => void }) {
  const [note, setNote] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function resolve() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await request('/conflicts/resolve', { conflictId: row._id, resolutionNote: note.trim() });
      reload();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <RecordCard
        title={row.itemName}
        description={formatShopDate(row.occurredAt)}
        value={formatShopMoney(row.salePriceCents / 100)}
      />
      <FormField
        label="Comment le conflit a-t-il été traité ?"
        value={note}
        onChangeText={setNote}
        editable={!busy}
      />
      <LoadState error={error} />
      <Button isDisabled={busy || !note.trim()} onPress={() => void resolve()}>
        <Button.Label>Marquer comme traité</Button.Label>
      </Button>
    </View>
  );
}
