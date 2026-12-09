import { usePalette } from '../theme/usePalette';
import { ItemThumbnail } from '../features/shared/ItemThumbnail';
import { BulkVisibility } from '../features/stock/BulkVisibility';
import { StockFilters } from '../features/stock/StockFilters';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../navigation/types';
import type { Item } from '../data/apiRepository';
import { usePagedData } from '../data/usePagedData';
import { usePageSearch } from '../providers/SearchProvider';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { RecordCard } from '../components/workspace/RecordCard';
import { Pagination } from '../components/workspace/Pagination';
import { LoadState } from '../components/workspace/LoadState';
import { formatShopMoney } from '../theme/shopFormatting';
import { InventoryManager } from '../features/inventory/InventoryManager';
import { LabelsPage } from './LabelsPage';
export function StockPage({ id = 'stock' }: { id?: 'stock' | 'inventory' | 'labels' }) {
  if (id === 'labels') return <LabelsPage />;
  if (id === 'inventory')
    return (
      <ScreenLayout>
        <PageHeading
          title="Entrées et sorties"
          description="Réceptions fournisseur, dons et ouvertures."
        />
        <InventoryManager onChanged={async () => {}} />
      </ScreenLayout>
    );
  return <StockList />;
}
function StockList() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    colors = usePalette(),
    { query } = usePageSearch('stock'),
    [filters, setFilters] = useState<Record<string, string>>({});
  const data = usePagedData<Item>('/stock', { search: query, ...filters });
  return (
    <ScreenLayout search={<PageSearch id="stock" label="Nom, série ou numéro" />}>
      <PageHeading title="Stock" description="Les articles disponibles dans votre boutique." />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <StockFilters value={filters} onChange={setFilters} />
        <Button variant="secondary" onPress={() => navigation.navigate('inventory')}>
          <Button.Label>Entrée stock</Button.Label>
        </Button>
        <Button variant="secondary" onPress={() => navigation.navigate('labels')}>
          <Button.Label>Étiquettes</Button.Label>
        </Button>
      </View>
      <BulkVisibility items={data.items} onSaved={data.reload} />
      <LoadState
        loading={data.loading}
        error={data.error}
        retry={data.reload}
        empty={
          !data.loading && !data.items.length
            ? data.nextCursor && !data.isDone
              ? 'Aucun article sur cette page. Continuez avec Suivant.'
              : 'Aucun article affiché. Modifiez la recherche ou les filtres.'
            : undefined
        }
      />
      {!data.loading && !data.error && data.items.length > 0 && (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.muted }}>
          {data.items.length} article{data.items.length > 1 ? 's' : ''} affiché
          {data.items.length > 1 ? 's' : ''}
        </Text>
      )}
      {data.items.map((item) => (
        <RecordCard
          key={item._id}
          leading={<ItemThumbnail item={item} style={{ width: 64, height: 88, borderRadius: 8 }} />}
          title={item.name}
          description={[
            item.series,
            item.identifier,
            item.condition,
            [item.gradingCompany, item.gradingGrade?.replace('.', ',')].filter(Boolean).join(' '),
            item.origin === 'supplier'
              ? `${item.quantity ?? 0} en stock`
              : ({
                  available: 'Disponible',
                  sold: 'Vendu',
                  cancelled: 'Annulé',
                  pending: 'En attente',
                }[item.status] ?? item.status),
          ]
            .filter(Boolean)
            .join(' · ')}
          value={
            item.askingPriceCents == null
              ? 'Prix à définir'
              : formatShopMoney(item.askingPriceCents / 100)
          }
          onPress={() => navigation.navigate('StockDetail', { id: item._id })}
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
    </ScreenLayout>
  );
}
