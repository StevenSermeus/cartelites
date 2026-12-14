import { PurchasePaymentFields } from './PurchasePaymentFields';
import { purchasePaymentPayload } from '../../data/purchasePayment';
import { useOpenPage } from '../../navigation/useOpenPage';
import { useState } from 'react';
import { Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../../navigation/types';
import { PurchaseLayout } from '../../layouts/PurchaseLayout';
import { PageHeading, SectionTitle } from '../../components/workspace/PageHeading';
import { FormField } from '../../components/forms/FormField';
import { FormSection } from '../../components/forms/FormSection';
import { FinancialFeedback } from '../../components/forms/FinancialFeedback';
import { LoadState } from '../../components/workspace/LoadState';
import { RecordCard } from '../../components/workspace/RecordCard';
import { ResultCard } from '../../components/flow/ResultCard';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import { usePurchaseDraft, purchaseEntry } from './PurchaseDraftProvider';
import {
  purchaseEntriesTotal,
  purchaseEntryValue,
  purchaseEntryPayload,
} from '../../../../../packages/domain/src/purchaseEntry';
import { useFinancialOperation } from '../../hooks/useFinancialOperation';
import { shopDayTimestamp } from '../../data/shopCalendar';
import { formatShopDate, formatShopMoney } from '../../theme/shopFormatting';
import { usePalette } from '../../theme/usePalette';
import type { Seller } from '../../data/apiRepository';
import { useResource } from '../../hooks/useResource';
import { purchaseValuation } from '../../data/purchaseValuation';
const money = (cents: number) => formatShopMoney(cents / 100);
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
  const total = purchaseEntriesTotal(draft.rows.map(purchaseEntry)),
    valuation = purchaseValuation(draft.rows),
    incomplete = draft.rows.filter((row) => !purchaseEntryValue(row)).length,
    occurredAt = shopDayTimestamp(draft.date);
  const paymentDraft = draft.payment ?? { mode: '' as const, cash: '', day: draft.date };
  async function submit() {
    setError('');
    try {
      let payload: object;
      const existing = operation.attempt;
      if (existing) payload = JSON.parse(existing.body);
      else {
        if (occurredAt === undefined || !draft.clientId || !draft.rows.length || !client.data)
          throw new Error('Choisissez un contact, une date et au moins un article.');
        payload = {
          operationId: Crypto.randomUUID(),
          sellerId: draft.clientId,
          occurredAt,
          reference: `R-${Date.now()}`,
          buyerNote: draft.buyerNote,
          sellerNote: draft.sellerNote,
          payment: purchasePaymentPayload(paymentDraft, total),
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
  const sellerName = client.data?.name ?? draft.clientName ?? 'Vendeur à choisir';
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
        title="Tout est bon ?"
        description="Vérifiez le montant avant de créer le dossier."
      />
      <LoadState loading={client.loading} error={client.error} retry={client.reload} />
      <ResultCard
        label="À verser au vendeur"
        value={total === null ? 'Prix à corriger' : money(total)}
        rows={[
          ['Vendeur', sellerName],
          ['Date', occurredAt === undefined ? '—' : formatShopDate(occurredAt)],
          ['Articles', String(draft.rows.length)],
          ...(valuation
            ? ([['Gain théorique', money(valuation.theoreticalGainCents)]] as [string, string][])
            : []),
        ]}
        note="Le dossier sera créé en attente. Signatures, justificatifs et validation se font depuis son détail."
      />
      <PurchasePaymentFields
        value={paymentDraft}
        onChange={drafts.setPayment}
        total={total}
        disabled={operation.frozen}
      />
      {incomplete > 0 && (
        <Text accessibilityRole="alert" style={{ color: colors.primary, fontWeight: '600' }}>
          {incomplete === 1
            ? '1 article n’a pas de prix valide : touchez-le pour la corriger.'
            : `${incomplete} articles n’ont pas de prix valide : touchez-les pour les corriger.`}
        </Text>
      )}
      <SectionTitle label={`Articles (${draft.rows.length})`} />
      {draft.rows.map((row) => {
        const value = purchaseEntryValue(row);
        return (
          <RecordCard
            key={row.key}
            leading={
              <CatalogueThumbnail
                image={row.catalogueImageUrl || undefined}
                name={row.name}
                size="small"
              />
            }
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
              [row.series, row.identifier, value && `${row.discountPercent} % de la cote`]
                .filter(Boolean)
                .join(' · ') || 'Touchez pour compléter cet article'
            }
            value={value ? money(value.purchaseCents) : 'Prix à corriger'}
          />
        );
      })}
      <View>
        <FormSection
          title="Notes"
          summary={
            [draft.buyerNote && 'Note acheteur', draft.sellerNote && 'Note vendeur']
              .filter(Boolean)
              .join(' · ') || 'Aucune note'
          }
        >
          <View style={{ gap: 12 }}>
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
          </View>
        </FormSection>
      </View>
      <LoadState error={error} />
      <FinancialFeedback
        attempt={operation.attempt}
        error={operation.error}
        release={operation.release}
      />
    </PurchaseLayout>
  );
}
