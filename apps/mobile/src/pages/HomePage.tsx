import { useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import type { Purchase } from '../data/apiRepository';
import { formatShopDate } from '../theme/shopFormatting';
import type { ActivityHistoryPage } from '../../../../packages/domain/src/history';
import { FinancialRecovery } from '../features/shared/FinancialRecovery';
import { usePurchaseDraft } from '../features/purchases/PurchaseDraftProvider';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStack } from '../navigation/types';
import { Text, View } from 'react-native';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { DestinationCard } from '../components/workspace/DestinationCard';
import { RecordCard } from '../components/workspace/RecordCard';
import { LoadState } from '../components/workspace/LoadState';
import { useResource } from '../hooks/useResource';
import { formatShopMoney } from '../theme/shopFormatting';
import { usePalette } from '../theme/usePalette';
type Summary = {
  salesCents: number;
  pendingCents: number;
  dueCents: number;
  net: number;
  unknownCostCount?: number;
  unknownGiftCostCount?: number;
};
export function HomePage() {
  const drafts = usePurchaseDraft(),
    navigation = useNavigation<NativeStackNavigationProp<RootStack>>();
  const data = useResource<{ summary: Summary }>('/dashboard/summary'),
    colors = usePalette(),
    metrics = data.data?.summary;
  const pending = useResource<{ items: Purchase[] }>('/purchases?status=pending&size=5'),
    recentSales = useResource<ActivityHistoryPage>('/activity/sales?size=3'),
    recentPurchases = useResource<ActivityHistoryPage>('/activity/purchases?size=3');
  const recent = [...(recentSales.data?.items ?? []), ...(recentPurchases.data?.items ?? [])]
    .sort((a, b) => b.recordedAt - a.recordedAt)
    .slice(0, 5);
  useFocusEffect(
    useCallback(() => {
      data.reload();
      pending.reload();
      recentSales.reload();
      recentPurchases.reload();
    }, [data.reload, pending.reload, recentSales.reload, recentPurchases.reload]),
  );
  return (
    <ScreenLayout>
      <PageHeading title="Aujourd’hui" description="Votre boutique, en un coup d’œil." />
      <FinancialRecovery
        onRecovered={(attempt) => {
          if (attempt.context.purchaseDraftId) drafts.remove(attempt.context.purchaseDraftId);
          const result = attempt.result as
            | { purchaseId?: string; ids?: string[]; id?: string }
            | undefined;
          if (result?.purchaseId) navigation.navigate('PurchaseDetail', { id: result.purchaseId });
          else if (attempt.path.startsWith('/sales') && (result?.ids?.[0] || result?.id))
            navigation.navigate('salesHistory');
        }}
      />
      <DestinationCard id="sell" />
      <DestinationCard id="purchaseContact" />
      <LoadState loading={data.loading} error={data.error} retry={data.reload} />
      <Text style={{ color: colors.muted }}>
        Tout l’historique · résultat avant frais, après coûts vendus et dons.
      </Text>
      {metrics && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[
              ['Ventes encaissées', metrics.salesCents],
              ['Résultat brut', metrics.net],
              ['À encaisser', metrics.pendingCents],
              ['À reverser', metrics.dueCents],
            ].map(([label, value]) => (
              <View
                key={String(label)}
                style={{
                  width: '48%',
                  flexGrow: 1,
                  padding: 12,
                  gap: 6,
                  borderRadius: 14,
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text style={{ color: colors.muted, fontSize: 13 }}>{String(label)}</Text>
                <Text style={{ color: colors.foreground, fontSize: 20, fontWeight: '700' }}>
                  {formatShopMoney(Number(value) / 100)}
                </Text>
              </View>
            ))}
          </View>
          {!!(metrics.unknownCostCount || metrics.unknownGiftCostCount) && (
            <Text style={{ color: colors.muted }}>
              Certains coûts ne sont pas renseignés : le résultat est partiel.
            </Text>
          )}
        </>
      )}
      <PageHeading title="Rachats à terminer" description="Reprenez les dossiers en attente." />
      <LoadState
        loading={pending.loading}
        error={pending.error}
        retry={pending.reload}
        empty={
          !pending.loading && !pending.data?.items.length ? 'Aucun rachat en attente.' : undefined
        }
      />
      {pending.data?.items.map((row) => (
        <RecordCard
          key={row._id}
          title={row.sellerName || row.reference}
          description={row.reference}
          onPress={() => navigation.navigate('PurchaseDetail', { id: row._id })}
        />
      ))}
      <PageHeading
        title="Dernières ventes et rachats"
        description="Vos opérations les plus récentes."
      />
      <LoadState
        loading={recentSales.loading || recentPurchases.loading}
        error={recentSales.error || recentPurchases.error}
        retry={() => {
          recentSales.reload();
          recentPurchases.reload();
        }}
        empty={
          !recentSales.loading && !recentPurchases.loading && !recent.length
            ? 'Aucune opération récente.'
            : undefined
        }
      />
      {recent.map((row) => (
        <RecordCard
          key={`${row.source}:${row._id}`}
          title={row.title}
          description={`${row.sellerName || row.reference} · ${formatShopDate(row.recordedAt)}`}
          value={row.amountCents === null ? undefined : formatShopMoney(row.amountCents / 100)}
          onPress={() =>
            navigation.navigate(row.source === 'sales' ? 'SaleDetail' : 'PurchaseDetail', {
              id: row._id,
            })
          }
        />
      ))}
      <DestinationCard id="purchases" />
      <DestinationCard id="newDeposit" />
      <DestinationCard id="activity" />
    </ScreenLayout>
  );
}
