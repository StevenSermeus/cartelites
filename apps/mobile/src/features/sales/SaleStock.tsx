import { ScanLine } from 'lucide-react-native';
import { usePalette } from '../../theme/usePalette';
import { View } from 'react-native';
import { SaleStockItem } from './SaleStockItem';
import { useState } from 'react';
import { StockFilters } from '../stock/StockFilters';
import { BasketScanner } from './BasketScanner';
import { Button } from 'heroui-native/button';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStack } from '../../navigation/types';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { PageHeading } from '../../components/workspace/PageHeading';
import { PageSearch } from '../../components/workspace/PageSearch';
import { LoadState } from '../../components/workspace/LoadState';
import { Pagination } from '../../components/workspace/Pagination';
import { usePagedData } from '../../data/usePagedData';
import type { Item } from '../../data/apiRepository';
import { usePageSearch } from '../../providers/SearchProvider';
import { useCart } from './CartProvider';
import { useFinancialOperation } from '../../hooks/useFinancialOperation';
export function SaleStock() {
  const [filters, setFilters] = useState<Record<string, string>>({}),
    [cameraRequest, setCameraRequest] = useState(0);
  const colors = usePalette();
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    { query } = usePageSearch('sell'),
    data = usePagedData<Item>('/stock', { search: query, ...filters }),
    { cart, add, update } = useCart(),
    operation = useFinancialOperation('/sales/bulk');
  return (
    <ScreenLayout
      search={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <PageSearch id="sell" label="Rechercher dans le stock" />
          </View>
          <Button
            isIconOnly
            accessibilityLabel="Scanner une étiquette"
            isDisabled={operation.frozen || !!cart.confirmed}
            onPress={() => setCameraRequest((value) => value + 1)}
            style={{ width: 48, height: 48 }}
          >
            <ScanLine size={24} color={colors.dark ? '#271c0c' : '#ffffff'} />
          </Button>
        </View>
      }
      footer={
        <Button onPress={() => navigation.navigate('cart')}>
          <Button.Label>{`Panier (${cart.rows.length})${operation.attempt ? ' · à confirmer' : ''}`}</Button.Label>
        </Button>
      }
    >
      <PageHeading title="Vendre" description="Ajoutez les articles puis vérifiez le panier." />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button
          variant="secondary"
          style={{ minHeight: 44 }}
          onPress={() => navigation.navigate('salesHistory')}
        >
          <Button.Label>Historique</Button.Label>
        </Button>
        <StockFilters value={filters} onChange={setFilters} />
      </View>
      <BasketScanner
        cameraRequest={cameraRequest}
        basketIds={cart.rows.map((row) => row.itemId)}
        disabled={operation.frozen || !!cart.confirmed}
        onAdd={(item: Item) => {
          if (operation.frozen || !!cart.confirmed || cart.rows.length >= 100) return 'blocked';
          add(item);
          return 'added';
        }}
      />
      <LoadState
        loading={data.loading}
        error={data.error}
        retry={data.reload}
        empty={!data.loading && !data.items.length ? 'Aucun article dans cette page.' : undefined}
      />
      {data.items.map((item) => {
        const selected = cart.rows.find((row) => row.itemId === item._id);
        const maximum =
          item.origin === 'supplier' ? (item.quantity ?? 0) : item.quantity === 0 ? 0 : 1;
        return (
          <SaleStockItem
            key={item._id}
            item={item}
            quantity={selected?.quantity}
            maximum={maximum}
            disabled={operation.frozen || !!cart.confirmed}
            onChange={(delta) => {
              if (delta === 1) add(item);
              else
                update({
                  rows: cart.rows.flatMap((row) =>
                    row.itemId !== item._id
                      ? [row]
                      : Number(row.quantity) > 1
                        ? [{ ...row, quantity: String(Number(row.quantity) - 1) }]
                        : [],
                  ),
                });
            }}
          />
        );
      })}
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
