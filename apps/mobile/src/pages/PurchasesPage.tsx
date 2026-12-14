import { HistoryFilters } from '../features/activity/HistoryFilters';
import { emptyHistoryFilters, salesHistoryQuery } from '../data/historyFilters';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useFinancialOperation } from '../hooks/useFinancialOperation';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../navigation/types';
import type { Purchase } from '../data/apiRepository';
import { usePagedData } from '../data/usePagedData';
import { usePageSearch } from '../providers/SearchProvider';
import { usePurchaseDraft } from '../features/purchases/PurchaseDraftProvider';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { RecordCard } from '../components/workspace/RecordCard';
import { Pagination } from '../components/workspace/Pagination';
import { LoadState } from '../components/workspace/LoadState';
import { formatShopDate } from '../theme/shopFormatting';
export function PurchasesPage({
  id: _id,
  historyOnly = false,
}: {
  id?: 'purchases';
  historyOnly?: boolean;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    { query, setQuery } = usePageSearch(historyOnly ? 'purchaseHistory' : 'purchases'),
    [filters, setFilters] = useState(emptyHistoryFilters),
    parsed = salesHistoryQuery({ ...filters, search: query }),
    data = usePagedData<Purchase>('/purchases', parsed.params ?? {}, !!parsed.params),
    drafts = usePurchaseDraft(),
    operation = useFinancialOperation('/purchases');
  return (
    <ScreenLayout
      search={
        <PageSearch
          id={historyOnly ? 'purchaseHistory' : 'purchases'}
          label="Contact ou référence"
        />
      }
    >
      <PageHeading
        title={historyOnly ? 'Historique des rachats' : 'Rachats'}
        description={
          historyOnly
            ? 'Retrouvez vos dossiers enregistrés.'
            : 'Préparez un rachat ou reprenez un brouillon.'
        }
      />
      {!historyOnly && (
        <>
          <Button
            isDisabled={!drafts.ready || operation.frozen}
            onPress={() => {
              drafts.start();
              navigation.navigate('purchaseContact');
            }}
          >
            <Button.Label>Nouveau rachat</Button.Label>
          </Button>
          <LoadState error={drafts.error} />
          {drafts.drafts.map((draft) => (
            <View key={draft.id} style={{ gap: 4 }}>
              <RecordCard
                title={draft.clientName || 'Rachat en préparation'}
                description={`Brouillon · ${draft.date} · ${draft.rows.length} article(s)`}
                onPress={() => {
                  if (operation.frozen) {
                    navigation.navigate('purchaseReview');
                    return;
                  }
                  drafts.resume(draft.id);
                  navigation.navigate(draft.clientId ? 'purchaseCards' : 'purchaseContact');
                }}
              />
              <Button
                variant="ghost"
                isDisabled={!drafts.ready || operation.frozen}
                onPress={() =>
                  Alert.alert(
                    'Supprimer ce brouillon ?',
                    'Ce rachat en préparation sera supprimé de cet appareil.',
                    [
                      { text: 'Conserver', style: 'cancel' },
                      {
                        text: 'Supprimer',
                        style: 'destructive',
                        onPress: () => drafts.remove(draft.id),
                      },
                    ],
                  )
                }
              >
                <Button.Label>Supprimer le brouillon</Button.Label>
              </Button>
            </View>
          ))}
          <PageHeading
            title="Dossiers enregistrés"
            description="Suivez les rachats en attente et validés."
          />
        </>
      )}
      <HistoryFilters
        showSearch={false}
        value={{ ...filters, search: query }}
        onChange={(value) => {
          setQuery(value.search);
          setFilters(value);
        }}
        options={{ statuses: ['pending', 'active', 'cancelled'] }}
      />
      <LoadState error={parsed.error} />
      <LoadState
        loading={data.loading}
        error={data.error}
        retry={data.reload}
        empty={!data.loading && !data.items.length ? 'Aucun dossier dans cette page.' : undefined}
      />
      {data.items.map((row) => (
        <RecordCard
          key={row._id}
          title={row.sellerName}
          description={`${row.reference} · ${formatShopDate(row.occurredAt)}`}
          value={
            row.status === 'pending' ? 'À terminer' : row.status === 'active' ? 'Validé' : 'Annulé'
          }
          onPress={() => navigation.navigate('PurchaseDetail', { id: row._id })}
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
