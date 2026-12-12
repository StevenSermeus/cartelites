import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Button } from 'heroui-native/button';
import {
  correctionDraft,
  correctionPlan,
  correctionError,
  correctionPricePatch,
  newCorrectionDraft,
  type CorrectionDraft,
  type CorrectionSnapshot,
} from '../../../../../packages/domain/src/purchaseCorrection';
import { useResource } from '../../hooks/useResource';
import { useFinancialOperation } from '../../hooks/useFinancialOperation';
import { ScreenLayout } from '../../layouts/ScreenLayout';
import { NativeDetail } from '../../components/workspace/NativeDetail';
import { PageHeading } from '../../components/workspace/PageHeading';
import { FormField } from '../../components/forms/FormField';
import { GradeField } from '../../components/forms/GradeField';
import { FinancialFeedback } from '../../components/forms/FinancialFeedback';
import { LoadState } from '../../components/workspace/LoadState';
import { usePalette } from '../../theme/usePalette';
import { formatShopMoney } from '../../theme/shopFormatting';
import { GradingCompanyPicker } from './PurchaseEditor';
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
    [review, setReview] = useState<ReturnType<typeof correctionPlan> | null>(null),
    colors = usePalette();
  useEffect(() => {
    if (!data.data) return;
    try {
      setRows(
        data.data.items
          .filter((item) => !data.data!.lockedIds.includes(item._id))
          .map((item) => correctionDraft(item, Crypto.randomUUID)),
      );
      setError('');
      setReview(null);
    } catch (reason) {
      setError(correctionError(reason));
    }
  }, [data.data]);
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
        {!review &&
          !operation.frozen &&
          rows.map((row) => (
            <View
              key={row.key}
              style={{ padding: 16, gap: 12, backgroundColor: colors.surface, borderRadius: 16 }}
            >
              <FormField
                label="Désignation"
                value={row.name}
                onChangeText={(name) => patch(row.key, { name })}
              />
              <FormField
                label="Série"
                value={row.series ?? ''}
                onChangeText={(series) => patch(row.key, { series })}
              />
              <FormField
                label="Numéro"
                value={row.identifier ?? ''}
                onChangeText={(identifier) => patch(row.key, { identifier })}
              />
              <FormField
                label="Cote"
                keyboardType="decimal-pad"
                value={row.marketInput}
                onChangeText={(marketInput) => patch(row.key, { marketInput })}
              />
              <FormField
                label="Part reversée (%)"
                keyboardType="decimal-pad"
                value={row.percentInput}
                onChangeText={(percentInput) => patch(row.key, { percentInput })}
              />
              <FormField
                label="Prix d’achat"
                keyboardType="decimal-pad"
                placeholder="Vide = cote × part reversée"
                value={row.purchaseInput ?? ''}
                onChangeText={(purchaseInput) => patch(row.key, { purchaseInput })}
              />
              <FormField
                label="Prix de revente"
                keyboardType="decimal-pad"
                value={row.askingInput}
                onChangeText={(askingInput) => patch(row.key, { askingInput })}
              />
              <GradingCompanyPicker
                value={row.gradingCompany}
                onChange={(gradingCompany) => patch(row.key, { gradingCompany })}
              />
              {!!row.gradingCompany && (
                <GradeField
                  value={row.gradingGrade ?? ''}
                  onChange={(gradingGrade) => patch(row.key, { gradingGrade })}
                />
              )}
              <Button
                variant="secondary"
                onPress={() =>
                  setRows((previous) => previous.filter((value) => value.key !== row.key))
                }
              >
                <Button.Label>Retirer du dossier</Button.Label>
              </Button>
            </View>
          ))}
        {!review && !operation.frozen && (
          <>
            <Button
              variant="secondary"
              onPress={() =>
                setRows((previous) => [...previous, newCorrectionDraft(Crypto.randomUUID)])
              }
            >
              <Button.Label>Ajouter une carte</Button.Label>
            </Button>
            <Button isDisabled={!data.data || !!data.error} onPress={check}>
              <Button.Label>Vérifier la correction</Button.Label>
            </Button>
          </>
        )}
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
