import { useOpenPage } from '../../navigation/useOpenPage';
import { useState } from 'react';
import { Text } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../../navigation/types';
import { PurchaseLayout } from '../../layouts/PurchaseLayout';
import { PageHeading } from '../../components/workspace/PageHeading';
import { FormField } from '../../components/forms/FormField';
import { FinancialFeedback } from '../../components/forms/FinancialFeedback';
import { LoadState } from '../../components/workspace/LoadState';
import { RecordCard } from '../../components/workspace/RecordCard';
import { usePurchaseDraft, purchaseEntry } from './PurchaseDraftProvider';
import {
  purchaseEntriesTotal,
  purchaseEntryValue,
  purchaseEntryPayload,
} from '../../../../../packages/domain/src/purchaseEntry';
import { useFinancialOperation } from '../../hooks/useFinancialOperation';
import { shopDayTimestamp } from '../../data/shopCalendar';
import { formatShopMoney } from '../../theme/shopFormatting';
import { usePalette } from '../../theme/usePalette';
import type { Seller } from '../../data/apiRepository';
import { useResource } from '../../hooks/useResource';
export function PurchaseReview() {
  const open = useOpenPage();
  const drafts = usePurchaseDraft(),
    draft = drafts.active,
    navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    operation = useFinancialOperation<{ purchaseId: string; itemIds: string[] }>('/purchases'),
    [error, setError] = useState(''),
    colors = usePalette(),
    client = useResource<Seller>(
      draft.clientId ? `/sellers/${encodeURIComponent(draft.clientId)}` : null,
    );
  const total = purchaseEntriesTotal(draft.rows.map(purchaseEntry));
  async function submit() {
    setError('');
    try {
      let payload: object;
      const existing = operation.attempt;
      if (existing) payload = JSON.parse(existing.body);
      else {
        const occurredAt = shopDayTimestamp(draft.date);
        if (occurredAt === undefined || !draft.clientId || !draft.rows.length || !client.data)
          throw new Error('Choisissez un contact, une date et au moins une carte.');
        payload = {
          operationId: Crypto.randomUUID(),
          sellerId: draft.clientId,
          occurredAt,
          reference: `R-${Date.now()}`,
          buyerNote: draft.buyerNote,
          sellerNote: draft.sellerNote,
          items: draft.rows.map((row) => ({
            ...purchaseEntryPayload(purchaseEntry(row)),
            operationId: Crypto.randomUUID(),
          })),
        };
      }
      const result = await operation.submit(payload, {
        purchaseDraftId: draft.id,
        files: draft.rows.flatMap((row, index) =>
          row.photo
            ? [
                {
                  target: 'itemId' as const,
                  index,
                  file: row.photo,
                  operationId: Crypto.randomUUID(),
                },
              ]
            : [],
        ),
      });
      if (result) {
        await operation.release();
        drafts.remove(draft.id);
        navigation.replace('PurchaseDetail', { id: result.purchaseId });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Création impossible.');
    }
  }
  return (
    <PurchaseLayout
      id="purchaseReview"
      actions={
        <Button
          isDisabled={
            operation.busy ||
            !operation.ready ||
            (!operation.attempt && (total === null || !draft.rows.length || !client.data))
          }
          onPress={() => void submit()}
        >
          <Button.Label>
            {operation.busy
              ? 'Enregistrement…'
              : operation.attempt
                ? 'Reprendre la même création'
                : 'Créer le dossier de rachat'}
          </Button.Label>
        </Button>
      }
    >
      <PageHeading
        title="Vérifier le rachat"
        description={client.data?.name ?? draft.clientName ?? 'Contact à choisir'}
      />
      <LoadState loading={client.loading} error={client.error} retry={client.reload} />
      {draft.rows.map((row) => (
        <RecordCard
          key={row.key}
          title={row.name.trim() || 'Carte à compléter'}
          onPress={
            operation.attempt
              ? undefined
              : () => {
                  drafts.updateCardsUi({ editing: row.key });
                  open('purchaseCards');
                }
          }
          description={
            [row.series, row.identifier].filter(Boolean).join(' · ') ||
            'Touchez pour compléter cette carte'
          }
          value={
            purchaseEntryValue(row)
              ? `${formatShopMoney(purchaseEntryValue(row)!.purchaseCents / 100)} · ${row.discountPercent} % de la cote`
              : 'Prix à corriger'
          }
        />
      ))}
      <Text style={{ color: colors.foreground, fontSize: 24, fontWeight: '600' }}>
        À verser : {total === null ? 'Prix à corriger' : formatShopMoney(total / 100)}
      </Text>
      <FormField
        label="Note acheteur"
        editable={!operation.frozen}
        value={draft.buyerNote ?? ''}
        onChangeText={drafts.setBuyerNote}
      />
      <FormField
        label="Note vendeur"
        editable={!operation.frozen}
        value={draft.sellerNote ?? ''}
        onChangeText={drafts.setSellerNote}
      />
      <Text style={{ color: colors.muted }}>
        Le dossier sera créé en attente. Les signatures, justificatifs et la validation sont
        accessibles depuis son détail.
      </Text>
      <LoadState error={error} />
      <FinancialFeedback
        attempt={operation.attempt}
        error={operation.error}
        release={operation.release}
      />
    </PurchaseLayout>
  );
}
