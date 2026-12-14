import { purchaseQuantity } from '../../../../../packages/domain/src/purchaseQuantity';
import {
  catalogLanguageName,
  manualCatalogLanguages,
} from '../../../../../packages/domain/src/localCatalog';
import { SelectionField } from '../../components/forms/SelectionField';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import { AttachmentPreview } from '../shared/AttachmentPreview';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import { FormField } from '../../components/forms/FormField';
import { FormSection } from '../../components/forms/FormSection';
import { GradeField } from '../../components/forms/GradeField';
import { ChipSelect } from '../../components/forms/ChipSelect';
import { PercentChips } from '../../components/flow/PercentChips';
import { ResultCard } from '../../components/flow/ResultCard';
import { SectionTitle } from '../../components/workspace/PageHeading';
import { usePalette } from '../../theme/usePalette';
import { useTheme } from '../../theme/useFeatureTheme';
import { formatShopMoney } from '../../theme/shopFormatting';
import { purchaseEntryValue } from '../../../../../packages/domain/src/purchaseEntry';
import type { PurchaseDraft } from '../../data/apiRepository';
import { GradingCompanyPicker } from './PurchaseEditor';
import { pickAttachments } from '../../data/pickAttachment';
import { LoadState } from '../../components/workspace/LoadState';
const conditions = ['M', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'] as const;
const money = (cents: number) => formatShopMoney(cents / 100);
export function PurchaseLineForm({
  row,
  onChange,
  onRemove,
  onQuantity,
  rowCount = 1,
}: {
  row: PurchaseDraft;
  onChange: (row: PurchaseDraft) => void;
  onRemove: () => void;
  onQuantity?: (quantity: string) => void;
  rowCount?: number;
}) {
  const [quantity, setQuantity] = useState('1');
  const count = purchaseQuantity(quantity, rowCount);
  const [quantityApplied, setQuantityApplied] = useState(false);
  const colors = usePalette(),
    { colors: feature } = useTheme(),
    [error, setError] = useState(''),
    value = purchaseEntryValue(row);
  const details = [
    row.series,
    row.identifier,
    row.condition,
    row.language && catalogLanguageName(row.language),
  ].filter(Boolean);
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
        {!row.photo && row.catalogueImageUrl ? (
          <CatalogueThumbnail image={row.catalogueImageUrl} name={row.name} size="large" />
        ) : null}
        <View style={{ flex: 1, gap: 8 }}>
          <FormField
            label="Carte"
            value={row.name}
            onChangeText={(name) => onChange({ ...row, name })}
          />
          {!!details.length && (
            <Text style={{ color: colors.muted, fontSize: 13 }}>{details.join(' · ')}</Text>
          )}
          {row.catalogueReference && (
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <Text
                style={{
                  color: colors.primary,
                  backgroundColor: colors.selected,
                  fontSize: 11,
                  fontWeight: '600',
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 6,
                  overflow: 'hidden',
                }}
              >
                {row.catalogueReference.provider === 'cardcorpus' ? 'CardCorpus' : 'Catalogue'} ·{' '}
                {catalogLanguageName(row.catalogueReference.printedLanguage)}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  onChange({
                    ...row,
                    catalogueReference: undefined,
                    catalogueCardId: undefined,
                    catalogueSetId: undefined,
                    catalogueImageUrl: '',
                  })
                }
                style={{ minHeight: 32, justifyContent: 'center' }}
              >
                <Text
                  style={{ color: colors.muted, fontSize: 13, textDecorationLine: 'underline' }}
                >
                  Détacher du catalogue
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
      <SectionTitle label="Prix" />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <FormField
            label="Cote"
            placeholder="0,00"
            keyboardType="decimal-pad"
            value={row.marketValue}
            onChangeText={(marketValue) => onChange({ ...row, marketValue })}
          />
        </View>
        <View style={{ flex: 1 }}>
          <FormField
            label="Part vendeur (%)"
            keyboardType="decimal-pad"
            value={row.discountPercent}
            onChangeText={(discountPercent) => onChange({ ...row, discountPercent })}
          />
        </View>
      </View>
      <PercentChips
        label="Part vendeur"
        values={[50, 60, 70, 75, 80, 85, 90]}
        value={row.discountPercent}
        onChange={(discountPercent) => onChange({ ...row, discountPercent })}
      />
      <ResultCard
        label="À verser au vendeur"
        value={value ? money(value.purchaseCents) : 'Saisissez la cote'}
        rows={
          value
            ? [
                ['Cote', money(value.marketCents)],
                ['Marge théorique', money(value.marketCents - value.purchaseCents)],
              ]
            : []
        }
      />
      <FormField
        label="Prix de revente (facultatif)"
        placeholder="Par défaut : la cote"
        keyboardType="decimal-pad"
        value={row.askingPrice}
        onChangeText={(askingPrice) => onChange({ ...row, askingPrice })}
      />
      <View>
        <FormSection
          title="Détails de la carte"
          summary={details.join(' · ') || 'Série, numéro, état et langue'}
        >
          <View style={{ gap: 12 }}>
            <FormField
              label="Série"
              value={row.series}
              onChangeText={(series) => onChange({ ...row, series })}
            />
            <FormField
              label="Numéro"
              value={row.identifier}
              onChangeText={(identifier) => onChange({ ...row, identifier })}
            />
            <ChipSelect
              label="État"
              value={row.condition ?? 'NM'}
              options={conditions.map((condition) => ({ value: condition, label: condition }))}
              onChange={(condition) => onChange({ ...row, condition })}
            />
            <SelectionField
              label="Langue"
              value={row.language}
              options={manualCatalogLanguages
                .filter((language) => !row.catalogueReference || language === row.language)
                .map((language) => ({ value: language, label: catalogLanguageName(language) }))}
              onChange={(language) =>
                onChange({ ...row, language: language as PurchaseDraft['language'] })
              }
            />
          </View>
        </FormSection>
        <FormSection
          title="Gradation"
          summary={
            [row.gradingCompany, row.gradingGrade, row.gradingCertificate]
              .filter(Boolean)
              .join(' · ') || 'Carte non gradée'
          }
        >
          <View style={{ gap: 12 }}>
            <GradingCompanyPicker
              value={row.gradingCompany}
              onChange={(gradingCompany) => onChange({ ...row, gradingCompany })}
            />
            {!!row.gradingCompany && (
              <>
                <GradeField
                  value={row.gradingGrade ?? ''}
                  onChange={(gradingGrade) => onChange({ ...row, gradingGrade })}
                />
                <FormField
                  label="Certificat"
                  value={row.gradingCertificate ?? ''}
                  onChangeText={(gradingCertificate) => onChange({ ...row, gradingCertificate })}
                />
              </>
            )}
            <FormField
              label="Notes privées de gradation"
              value={row.gradingNotes || ''}
              onChangeText={(gradingNotes) => onChange({ ...row, gradingNotes })}
            />
          </View>
        </FormSection>
        <FormSection title="Photo" summary={row.photo ? 'Photo ajoutée' : 'Aucune photo'}>
          <View style={{ gap: 12 }}>
            <AttachmentPreview current={row.photo} onUse={(photo) => onChange({ ...row, photo })} />
            <Button
              variant="secondary"
              onPress={() => {
                void pickAttachments()
                  .then((files) => {
                    if (files[0]) onChange({ ...row, photo: files[0] });
                  })
                  .catch((reason) => setError(String(reason)));
              }}
            >
              <Button.Label>{row.photo ? 'Remplacer la photo' : 'Ajouter une photo'}</Button.Label>
            </Button>
            {row.photo && (
              <Button variant="ghost" onPress={() => onChange({ ...row, photo: null })}>
                <Button.Label>Retirer la photo</Button.Label>
              </Button>
            )}
            <LoadState error={error} />
          </View>
        </FormSection>
      </View>
      {onQuantity && (
        <View style={{ gap: 8 }}>
          <FormField
            label="Quantité (carte actuelle comprise)"
            keyboardType="number-pad"
            value={quantity}
            onChangeText={(text) => {
              setQuantity(text);
              setQuantityApplied(false);
            }}
          />
          <Text style={{ color: colors.muted }}>
            Les prix sont unitaires. Chaque exemplaire aura sa propre fiche dans le stock.
          </Text>
          {count === null && (
            <Text accessibilityRole="alert" style={{ color: feature.danger }}>
              Quantité entière positive requise, maximum {Math.max(1, 501 - rowCount)}.
            </Text>
          )}
          <Button
            variant="secondary"
            isDisabled={count === null || count <= 1}
            onPress={() => {
              onQuantity(quantity);
              setQuantity('1');
              setQuantityApplied(true);
            }}
          >
            <Button.Label>
              Ajouter {count && count > 1 ? count - 1 : 'les'} autre(s) exemplaire(s)
            </Button.Label>
          </Button>
          {quantityApplied && (
            <Text accessibilityLiveRegion="polite" style={{ color: colors.muted }}>
              Exemplaires ajoutés séparément au rachat.
            </Text>
          )}
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={onRemove}
        style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}
      >
        <Text style={{ color: feature.danger, fontWeight: '600' }}>
          Retirer cette carte du rachat
        </Text>
      </Pressable>
    </View>
  );
}
