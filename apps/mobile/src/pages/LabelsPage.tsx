import { useState } from 'react';
import { ItemThumbnail } from '../features/shared/ItemThumbnail';
import { formatLabelPrice } from '../../../../packages/domain/src/cardLabels';
import { Button } from 'heroui-native/button';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { RecordCard } from '../components/workspace/RecordCard';
import { Pagination } from '../components/workspace/Pagination';
import { LoadState } from '../components/workspace/LoadState';
import { LabelToolbar, LabelPrintSheet } from '../features/labels/CardLabels';
import type { PrintRequest } from '../data/cardLabels';
import type { Item } from '../data/apiRepository';
import { usePagedData } from '../data/usePagedData';
import { usePageSearch } from '../providers/SearchProvider';
export function LabelsPage() {
  const { query } = usePageSearch('labels'),
    data = usePagedData<Item>('/stock', { search: query }),
    [selected, setSelected] = useState<string[]>([]),
    [print, setPrint] = useState<PrintRequest | null>(null),
    [notice, setNotice] = useState('');
  return (
    <ScreenLayout
      search={<PageSearch id="labels" label="Articles à étiqueter" />}
      footer={
        <Button
          isDisabled={!selected.length}
          onPress={() => setPrint({ mode: 'items', itemIds: selected })}
        >
          <Button.Label>{`Imprimer la sélection (${selected.length})`}</Button.Label>
        </Button>
      }
    >
      <PageHeading title="Étiquettes" description="Sélectionnez les articles à imprimer." />
      <LabelToolbar onPrint={setPrint} notice={notice} />
      <LoadState loading={data.loading} error={data.error} retry={data.reload} />
      {data.items.map((item) => (
        <RecordCard
          key={item._id}
          title={item.name}
          leading={<ItemThumbnail item={item} style={{ width: 56, height: 78, borderRadius: 8 }} />}
          description={[
            [item.series, item.identifier && `N° ${item.identifier}`, item.condition]
              .filter(Boolean)
              .join(' · '),
            `Réf. ${item.publicId ?? item._id}`,
          ].join('\n')}
          value={formatLabelPrice(item.askingPriceCents ?? null)}
          checked={selected.includes(item._id)}
          onPress={() =>
            setSelected((previous) =>
              previous.includes(item._id)
                ? previous.filter((id) => id !== item._id)
                : previous.length < 500
                  ? [...previous, item._id]
                  : previous,
            )
          }
        />
      ))}
      <Pagination
        page={data.page}
        hasPrevious={data.hasPrevious}
        hasNext={!!data.nextCursor && !data.isDone}
        previous={data.previous}
        next={data.next}
        busy={data.loading}
      />
      {print && (
        <LabelPrintSheet
          print={print}
          onClose={() => setPrint(null)}
          onRecorded={(message) => {
            setNotice(message);
            data.reload();
          }}
        />
      )}
    </ScreenLayout>
  );
}
