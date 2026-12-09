import { useState } from 'react';
import { Alert, Text } from 'react-native';
import { useTheme } from '../theme/useFeatureTheme';
import * as Crypto from 'expo-crypto';
import { Button } from 'heroui-native/button';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStack } from '../navigation/types';
import type { Sale } from '../data/apiRepository';
import { useResource } from '../hooks/useResource';
import { useFinancialOperation } from '../hooks/useFinancialOperation';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { FinancialFeedback } from '../components/forms/FinancialFeedback';
import { SalePaymentFields } from '../features/sales/SalePaymentFields';
import { SalePaymentRevisions } from '../features/sales/SalePaymentRevisions';
import { SaleTicket } from '../features/sales/SaleTicket';
import { emptyPaymentDraft, buildSaleSettlement } from '../data/salePayment';
import { formatShopDate, formatShopMoney } from '../theme/shopFormatting';
export function SaleDetailPage({
  route,
  navigation,
}: NativeStackScreenProps<RootStack, 'SaleDetail'>) {
  const { colors } = useTheme();
  const id = route.params.id,
    data = useResource<Sale>(`/sales/${encodeURIComponent(id)}`),
    [payment, setPayment] = useState(emptyPaymentDraft),
    [editing, setEditing] = useState(false),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(''),
    collect = useFinancialOperation('/sales/payment'),
    cancel = useFinancialOperation('/sales/cancel'),
    sale = data.data;
  async function save() {
    setError('');
    try {
      if (!sale) return;
      const payload = collect.attempt
        ? JSON.parse(collect.attempt.body)
        : {
            operationId: Crypto.randomUUID(),
            saleId: id,
            ...buildSaleSettlement(payment, sale.salePriceCents).payment,
          };
      if (payload.saleId !== id)
        throw new Error('Un encaissement d’une autre vente est à vérifier dans l’accueil.');
      const result = await collect.submit(payload);
      if (result) {
        await collect.release();
        setEditing(false);
        setRevision((value) => value + 1);
        data.reload();
      }
    } catch (reason) {
      setError(String(reason));
    }
  }
  async function cancelSale() {
    setError('');
    try {
      const payload = cancel.attempt
        ? JSON.parse(cancel.attempt.body)
        : { operationId: Crypto.randomUUID(), saleId: id };
      if (payload.saleId !== id)
        throw new Error('Une autre annulation est à vérifier dans l’accueil.');
      const result = await cancel.submit(payload);
      if (result) {
        await cancel.release();
        setRevision((value) => value + 1);
        data.reload();
      }
    } catch (reason) {
      setError(String(reason));
    }
  }
  return (
    <ScreenLayout>
      <LoadState loading={data.loading} error={data.error} retry={data.reload} />
      {sale && (
        <>
          <PageHeading
            title={sale.itemName}
            description={`${formatShopDate(sale.occurredAt)} · ${formatShopMoney(sale.salePriceCents / 100)} · ${sale.status === 'cancelled' ? 'Annulée' : 'Confirmée'}`}
          />
          <Text selectable style={{ color: colors.secondary, fontSize: 12 }}>
            Réf. {sale._id}
          </Text>
          {sale.status === 'active' && (
            <>
              <Button
                accessibilityState={{ expanded: editing }}
                onPress={() => setEditing(!editing)}
              >
                <Button.Label>
                  {sale.paymentStatus === 'pending'
                    ? 'Encaisser la vente'
                    : 'Modifier l’encaissement'}
                </Button.Label>
              </Button>
              {(editing || collect.attempt) && (
                <>
                  <SalePaymentFields
                    value={payment}
                    onChange={setPayment}
                    totalCents={sale.salePriceCents}
                    allowPending={false}
                    disabled={collect.frozen}
                  />
                  <FinancialFeedback
                    attempt={collect.attempt}
                    error={collect.error}
                    release={collect.release}
                  />
                  <Button isDisabled={collect.busy || !collect.ready} onPress={() => void save()}>
                    <Button.Label>
                      {collect.attempt
                        ? 'Reprendre le même encaissement'
                        : 'Enregistrer l’encaissement'}
                    </Button.Label>
                  </Button>
                </>
              )}
            </>
          )}
          <Button
            variant="secondary"
            onPress={() => navigation.navigate('StockDetail', { id: sale.itemId })}
          >
            <Button.Label>Article et traçabilité</Button.Label>
          </Button>
          <SalePaymentRevisions saleId={id} revision={String(revision)} />
          <SaleTicket saleIds={[id]} />
          {sale.status === 'active' && (
            <>
              <FinancialFeedback
                attempt={cancel.attempt}
                error={cancel.error}
                release={cancel.release}
              />
              <Button
                variant="secondary"
                style={{ borderWidth: 1, borderColor: colors.danger }}
                isDisabled={cancel.busy || collect.busy || !cancel.ready}
                onPress={() =>
                  Alert.alert(
                    'Annuler la vente ?',
                    'Le stock sera rétabli et l’historique conservé. Cette action ne rembourse pas le client.',
                    [
                      { text: 'Conserver', style: 'cancel' },
                      {
                        text: 'Annuler la vente',
                        style: 'destructive',
                        onPress: () => void cancelSale(),
                      },
                    ],
                  )
                }
              >
                <Button.Label style={{ color: colors.danger }}>
                  {cancel.attempt ? 'Reprendre l’annulation' : 'Annuler la vente'}
                </Button.Label>
              </Button>
            </>
          )}
          <LoadState error={error} />
        </>
      )}
    </ScreenLayout>
  );
}
