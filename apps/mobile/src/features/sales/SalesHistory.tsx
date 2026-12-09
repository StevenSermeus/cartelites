import { HistoryFilters } from '../activity/HistoryFilters';
import {
  emptyHistoryFilters,
  salesHistoryQuery,
  saleHistoryOptions,
} from '../../data/historyFilters';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from 'heroui-native/button';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStack } from '../../navigation/types';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { PageHeading } from '../../components/workspace/PageHeading';
import { PageSearch } from '../../components/workspace/PageSearch';
import { RecordCard } from '../../components/workspace/RecordCard';
import { Pagination } from '../../components/workspace/Pagination';
import { LoadState } from '../../components/workspace/LoadState';
import { usePagedData } from '../../data/usePagedData';
import { usePageSearch } from '../../providers/SearchProvider';
import type { Sale } from '../../data/apiRepository';
import { formatShopDate, formatShopMoney } from '../../theme/shopFormatting';
export function SalesHistory() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    { query, setQuery } = usePageSearch('salesHistory'),
    [filters, setFilters] = useState(emptyHistoryFilters),
    parsed = salesHistoryQuery({ ...filters, search: query }),
    data = usePagedData<Sale>('/sales', parsed.params ?? {}, !!parsed.params);
  return (
    <ScreenLayout search={<PageSearch id="salesHistory" label="Article, client ou référence" />}>
      <PageHeading
        title="Historique des ventes"
        description="Derniers enregistrements d’abord. Les dates affichées sont celles des ventes."
      />
      <HistoryFilters
        showSearch={false}
        value={{ ...filters, search: query }}
        onChange={(value) => {
          setQuery(value.search);
          setFilters(value);
        }}
        options={saleHistoryOptions}
      />
      <LoadState error={parsed.error} />
      <LoadState loading={data.loading} error={data.error} retry={data.reload} />
      {data.items.map((sale) => (
        <RecordCard
          key={sale._id}
          title={sale.itemName}
          description={`${formatShopDate(sale.occurredAt)} · ${sale.status === 'cancelled' ? 'Annulée' : sale.paymentStatus === 'received' ? 'Encaissée' : sale.paymentStatus === 'pending' ? 'À encaisser' : 'Paiement non renseigné'}`}
          value={formatShopMoney(sale.salePriceCents / 100)}
          onPress={() => navigation.navigate('SaleDetail', { id: sale._id })}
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
