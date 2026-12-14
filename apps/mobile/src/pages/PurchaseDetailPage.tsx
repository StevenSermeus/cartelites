import { AttachmentTile } from '../features/shared/AttachmentTile';
import { PurchaseCorrection } from '../features/purchases/PurchaseCorrection';
import { DateField } from '../features/shared/DateField';
import { shopDay, shopDayTimestamp } from '../data/shopCalendar';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Button } from 'heroui-native/button';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStack } from '../navigation/types';
import {
  request,
  openAttachment,
  uploadPurchaseAttachment,
  type Purchase,
  type Attachment,
} from '../data/apiRepository';
import { useResource } from '../hooks/useResource';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { RecordCard } from '../components/workspace/RecordCard';
import { ReceiptSigning } from '../features/documents/ReceiptSigning';
import { formatShopDate, formatShopMoney } from '../theme/shopFormatting';
import { pickAttachments } from '../data/pickAttachment';
export function PurchaseDetailPage({
  route,
  navigation,
}: NativeStackScreenProps<RootStack, 'PurchaseDetail'>) {
  const id = route.params.id,
    data = useResource<Purchase>(`/purchases/${encodeURIComponent(id)}`),
    files = useResource<Attachment[]>(`/purchases/${encodeURIComponent(id)}/attachments`),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [editing, setEditing] = useState(false),
    [date, setDate] = useState('');
  async function action(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
      data.reload();
      files.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Action non confirmée.');
    } finally {
      setBusy(false);
    }
  }
  const purchase = data.data;
  return (
    <ScreenLayout>
      <LoadState loading={data.loading} error={data.error} retry={data.reload} />
      {purchase && (
        <>
          <PageHeading
            title={purchase.reference}
            description={`${purchase.sellerName} · ${formatShopDate(purchase.occurredAt)} · ${purchase.status === 'pending' ? 'À terminer' : purchase.status === 'active' ? 'Validé' : 'Annulé'}`}
          />
          <RecordCard
            title="Contact"
            description={purchase.sellerName}
            onPress={() => navigation.navigate('ContactDetail', { id: purchase.sellerId })}
          />
          <RecordCard
            title="Montant du rachat"
            value={
              purchase.summary?.totalCostCents != null
                ? formatShopMoney(purchase.summary.totalCostCents / 100)
                : 'Coût à compléter'
            }
            description={`${purchase.summary?.itemCount ?? purchase.items.length} article(s)`}
          />
          <RecordCard
            title="Versement enregistré"
            value={
              purchase.summary?.payment
                ? formatShopMoney(purchase.summary.payment.totalCents / 100)
                : 'Non renseigné'
            }
            description={
              purchase.summary?.payment
                ? `Espèces ${formatShopMoney(purchase.summary.payment.cashCents / 100)} · Virement ${formatShopMoney(purchase.summary.payment.bankCents / 100)}${purchase.summary.paymentNeedsReview ? ' · Montant différent du rachat : à vérifier dans le livre de caisse.' : ''}`
                : 'Aucun règlement renseigné dans le livre de caisse.'
            }
          />
          <RecordCard
            title="Bénéfice potentiel brut"
            value={
              purchase.summary?.potentialProfitCents != null
                ? formatShopMoney(purchase.summary.potentialProfitCents / 100)
                : 'À compléter'
            }
            description={`${purchase.summary?.expectedSalesCents != null ? `Ventes prévues ${formatShopMoney(purchase.summary.expectedSalesCents / 100)}` : `${purchase.summary?.missingPrices ?? 0} prix de vente à renseigner`}. Pour tout le rachat aux prix affichés, avant TVA et frais.`}
          />
          <ReceiptSigning
            kind="purchase"
            targetId={id}
            allowSigning={purchase.status !== 'cancelled'}
          />
          {purchase.items.map((item) => (
            <RecordCard
              key={item._id}
              title={item.name}
              description={[item.series, item.identifier].filter(Boolean).join(' · ')}
              value={
                item.purchasePriceCents === null
                  ? 'Coût non renseigné'
                  : formatShopMoney(item.purchasePriceCents / 100)
              }
              onPress={() => navigation.navigate('StockDetail', { id: item._id })}
            />
          ))}
          {purchase.status !== 'cancelled' && (
            <>
              <Button variant="secondary" onPress={() => setEditing(true)}>
                <Button.Label>Corriger les articles et les prix</Button.Label>
              </Button>
              <DateField
                label="Date du rachat"
                value={date || shopDay(purchase.occurredAt)}
                onChange={setDate}
                disabled={busy}
              />
              {!!date && (
                <Button
                  isDisabled={busy}
                  onPress={() =>
                    void action(async () => {
                      const occurredAt = shopDayTimestamp(date);
                      if (occurredAt === undefined) throw new Error('Date invalide.');
                      await request(
                        `/purchases/${encodeURIComponent(id)}`,
                        { occurredAt },
                        'PATCH',
                      );
                      setDate('');
                    })
                  }
                >
                  <Button.Label>Enregistrer la date</Button.Label>
                </Button>
              )}
            </>
          )}
          {editing && (
            <PurchaseCorrection id={id} onClose={() => setEditing(false)} onSaved={data.reload} />
          )}
          {purchase.status === 'pending' && (
            <>
              <Button
                isDisabled={busy}
                onPress={() =>
                  Alert.alert(
                    'Valider le rachat ?',
                    'Les articles seront disponibles dans le stock.',
                    [
                      { text: 'Revenir', style: 'cancel' },
                      {
                        text: 'Valider',
                        onPress: () =>
                          void action(() =>
                            request(`/purchases/${encodeURIComponent(id)}/validate`, {}),
                          ),
                      },
                    ],
                  )
                }
              >
                <Button.Label>Valider le rachat</Button.Label>
              </Button>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() =>
                  Alert.alert('Annuler le rachat ?', 'Le dossier restera dans l’historique.', [
                    { text: 'Conserver', style: 'cancel' },
                    {
                      text: 'Annuler le rachat',
                      style: 'destructive',
                      onPress: () =>
                        void action(() =>
                          request(`/purchases/${encodeURIComponent(id)}/cancel`, {}),
                        ),
                    },
                  ])
                }
              >
                <Button.Label>Annuler le dossier</Button.Label>
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() =>
              void action(async () => {
                const selected = await pickAttachments(true);
                if (selected[0]) await uploadPurchaseAttachment(id, selected[0]);
              })
            }
          >
            <Button.Label>Ajouter un justificatif</Button.Label>
          </Button>
          <LoadState loading={files.loading} error={files.error} retry={files.reload} />
          {files.data?.map((file) => (
            <AttachmentTile
              key={file._id}
              file={file}
              onPress={() =>
                void action(() => openAttachment(file._id, file.filename, file.contentType))
              }
            />
          ))}
          <LoadState error={error} />
        </>
      )}
    </ScreenLayout>
  );
}
