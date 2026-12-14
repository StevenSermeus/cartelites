import * as Crypto from 'expo-crypto';
import { Button } from 'heroui-native/button';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import {
  type CorrectionDraft,
  type CorrectionSnapshot,
  correctionDraft,
  correctionError,
  correctionPlan,
  correctionPricePatch,
  newCorrectionDraft,
} from '../../../../../packages/domain/src/purchaseCorrection';
import { FinancialFeedback } from '../../components/forms/FinancialFeedback';
import { FormField } from '../../components/forms/FormField';
import { LoadState } from '../../components/workspace/LoadState';
import { NativeDetail } from '../../components/workspace/NativeDetail';
import { PageHeading } from '../../components/workspace/PageHeading';
import { RecordCard } from '../../components/workspace/RecordCard';
import type { PurchaseDraft } from '../../data/apiRepository';
import {
  correctionFormChanges,
  correctionFormCost,
  correctionFormRow,
} from '../../data/purchaseCorrectionForm';
import { useFinancialOperation } from '../../hooks/useFinancialOperation';
import { useResource } from '../../hooks/useResource';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { formatShopMoney } from '../../theme/shopFormatting';
import { usePalette } from '../../theme/usePalette';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import { ItemThumbnail } from '../shared/ItemThumbnail';
import { ProductEditorSheet } from '../shared/ProductEditorSheet';
import { ProductPicker } from '../shared/ProductPicker';
import { PurchaseLineForm } from './PurchaseLineForm';
export function PurchaseCorrection({
  id,
  onClose,
  onSaved,
}: {
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const path = `/purchases/${encodeURIComponent(id)}/edit`,
    data = useResource<CorrectionSnapshot>(path),
    operation = useFinancialOperation(path),
    [rows, setRows] = useState<CorrectionDraft[]>([]),
    [error, setError] = useState(''),
    [editing, setEditing] = useState(''),
    [review, setReview] = useState<ReturnType<typeof correctionPlan> | null>(null),
    colors = usePalette();
  useEffect(() => {
    const snapshot = data.data;
    if (!snapshot) return;
    try {
      setRows(
        snapshot.items
          .filter((item) => !snapshot.lockedIds.includes(item._id))
          .map((item) => correctionDraft(item, Crypto.randomUUID)),
      );
      setError('');
      setReview(null);
    } catch (reason) {
      setError(correctionError(reason));
    }
  }, [data.data]);
  const selectedRow = rows.find((row) => row.key === editing);
  const original = (row: CorrectionDraft) =>
    data.data?.items.find((item) => item._id === row.itemId);
  const thumbnail = (row: CorrectionDraft, large = false) =>
    row.itemId ? (
      <ItemThumbnail
        item={{
          _id: row.itemId,
          name: row.name,
          catalogueImageUrl: row.catalogueImageUrl,
          photos: original(row)?.photos,
        }}
        style={{ width: large ? 110 : 40, height: large ? 153 : 56, borderRadius: 6 }}
      />
    ) : (
      <CatalogueThumbnail
        image={row.catalogueImageUrl}
        name={row.name}
        size={large ? 'large' : 'small'}
      />
    );
  function patch(key: string, changes: Partial<CorrectionDraft>) {
    setRows((previous) =>
      previous.map((row) =>
        row.key === key ? { ...row, ...correctionPricePatch(row, changes) } : row,
      ),
    );
  }
  function check() {
    try {
      if (!data.data) return;
      const next = correctionPlan(data.data, rows);
      if (!next.items.length && !next.removedIds.length)
        throw new Error('Aucune modification à enregistrer.');
      setReview(next);
      setError('');
    } catch (reason) {
      setError(correctionError(reason));
    }
  }
  async function save() {
    setError('');
    try {
      let payload: object;
      if (operation.attempt) payload = JSON.parse(operation.attempt.body);
      else {
        if (!review) return;
        payload = {
          operationId: Crypto.randomUUID(),
          expectedDigest: review.expectedDigest,
          items: review.items,
          removedIds: review.removedIds,
        };
      }
      const result = await operation.submit(payload);
      if (result) {
        await operation.release();
        onSaved();
        onClose();
      }
    } catch (reason) {
      setError(correctionError(reason));
    }
  }
  return (
    <NativeDetail id={`correction:${id}`} title="Corriger le rachat" onClose={onClose}>
      <ScreenLayout>
        <PageHeading
          title="Correction du dossier"
          description="Les articles déjà mouvementés sont protégés. Les documents précédents restent archivés."
        />
        <LoadState loading={data.loading} error={data.error} retry={data.reload} />
        {data.data?.lockedIds.length ? (
          <Text style={{ color: colors.muted }}>
            {data.data.lockedIds.length} article(s) protégé(s), conservé(s) sans modification.
          </Text>
        ) : null}
        {!review && !operation.frozen && (
          <>
            <ProductPicker
              disabled={!data.data || rows.length + (data.data?.lockedIds.length ?? 0) >= 500}
              onSelect={(product) => {
                const row: CorrectionDraft = {
                  ...newCorrectionDraft(Crypto.randomUUID),
                  name: product.name,
                  productType: product.productType,
                  tcg: product.tcg,
                  language: product.language as PurchaseDraft['language'],
                  series: product.series,
                  identifier: product.number,
                  catalogueReference: product.reference,
                  catalogueImageUrl: product.image,
                };
                setRows((previous) => [...previous, row]);
                setEditing(row.key);
              }}
            />
            {rows.map((row) => {
              const cost = correctionFormCost(row, original(row));
              return (
                <RecordCard
                  key={row.key}
                  leading={thumbnail(row)}
                  title={row.name || 'Article à compléter'}
                  description={
                    [
                      row.series,
                      row.identifier,
                      row.productType === 'sealed' ? 'Scellé' : undefined,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Touchez pour compléter'
                  }
                  value={cost === null ? 'Prix à compléter' : formatShopMoney(cost / 100)}
                  onPress={() => setEditing(row.key)}
                />
              );
            })}
            <Button isDisabled={!data.data || !!data.error} onPress={check}>
              <Button.Label>Vérifier la correction</Button.Label>
            </Button>
          </>
        )}
        <ProductEditorSheet
          visible={!!selectedRow && !review && !operation.frozen}
          title="Article du rachat"
          onClose={() => setEditing('')}
        >
          {selectedRow && (
            <PurchaseLineForm
              key={selectedRow.key}
              row={correctionFormRow(selectedRow)}
              onChange={(next) => patch(selectedRow.key, correctionFormChanges(selectedRow, next))}
              onRemove={() => {
                setRows((previous) => previous.filter((row) => row.key !== selectedRow.key));
                setEditing('');
              }}
              correction={{
                image: thumbnail(selectedRow, true),
                existing: !!selectedRow.itemId,
                purchaseCents: correctionFormCost(selectedRow, original(selectedRow)),
                priceEditor: (
                  <FormField
                    label="Prix d’achat corrigé (facultatif)"
                    keyboardType="decimal-pad"
                    placeholder="Coût conservé sauf changement de cote ou de part"
                    value={selectedRow.purchaseInput ?? ''}
                    onChangeText={(purchaseInput) => patch(selectedRow.key, { purchaseInput })}
                  />
                ),
              }}
            />
          )}
        </ProductEditorSheet>
        {review && (
          <>
            <Text style={{ color: colors.foreground, fontSize: 20, fontWeight: '600' }}>
              {formatShopMoney(review.beforeCents / 100)} →{' '}
              {formatShopMoney(review.afterCents / 100)}
            </Text>
            <Text style={{ color: colors.muted }}>
              {review.addedCount} ajout(s), {review.updatedCount} modification(s),{' '}
              {review.removedIds.length} retrait(s).
            </Text>
            {!operation.frozen && (
              <Button variant="secondary" onPress={() => setReview(null)}>
                <Button.Label>Revenir à la saisie</Button.Label>
              </Button>
            )}
          </>
        )}
        {(review || operation.attempt) && (
          <Button isDisabled={operation.busy || !operation.ready} onPress={() => void save()}>
            <Button.Label>
              {operation.attempt ? 'Reprendre la même correction' : 'Confirmer la correction'}
            </Button.Label>
          </Button>
        )}
        <FinancialFeedback
          attempt={operation.attempt}
          error={operation.error}
          release={async () => {
            await operation.release();
            setReview(null);
            data.reload();
          }}
        />
        <LoadState error={error} />
      </ScreenLayout>
    </NativeDetail>
  );
}
