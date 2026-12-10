import {
  catalogLanguageName,
  manualCatalogLanguages,
} from '../../../../../packages/domain/src/localCatalog';
import { SelectionField } from '../../components/forms/SelectionField';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import { AttachmentPreview } from '../shared/AttachmentPreview';
import { useState } from 'react';
import { View, Text } from 'react-native';
import { Button } from 'heroui-native/button';
import { FormField } from '../../components/forms/FormField';
import { GradeField } from '../../components/forms/GradeField';
import { usePalette } from '../../theme/usePalette';
import { formatShopMoney } from '../../theme/shopFormatting';
import { purchaseEntryValue } from '../../../../../packages/domain/src/purchaseEntry';
import type { PurchaseDraft } from '../../data/apiRepository';
import { GradingCompanyPicker } from './PurchaseEditor';
import { pickAttachments } from '../../data/pickAttachment';
import { LoadState } from '../../components/workspace/LoadState';
export function PurchaseLineForm({
  row,
  onChange,
  onRemove,
}: {
  row: PurchaseDraft;
  onChange: (row: PurchaseDraft) => void;
  onRemove: () => void;
}) {
  const colors = usePalette(),
    [advanced, setAdvanced] = useState(false),
    [error, setError] = useState(''),
    value = purchaseEntryValue(row);
  return (
    <View
      style={{
        padding: 16,
        gap: 12,
        borderRadius: 16,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      {!row.photo && row.catalogueImageUrl && (
        <CatalogueThumbnail image={row.catalogueImageUrl} name={row.name} />
      )}
      {row.catalogueReference && (
        <Text style={{ color: colors.muted }}>
          {row.catalogueReference.provider === 'cardcorpus' ? 'CardCorpus' : 'Catalogue'} ·{' '}
          {catalogLanguageName(row.catalogueReference.printedLanguage)} ·{' '}
          {row.catalogueReference.cardId}
        </Text>
      )}
      {row.catalogueReference && (
        <Button
          variant="ghost"
          onPress={() =>
            onChange({
              ...row,
              catalogueReference: undefined,
              catalogueCardId: undefined,
              catalogueSetId: undefined,
              catalogueImageUrl: '',
            })
          }
        >
          <Button.Label>Détacher du catalogue</Button.Label>
        </Button>
      )}
      <FormField
        label="Carte"
        value={row.name}
        onChangeText={(name) => onChange({ ...row, name })}
      />
      <FormField
        label="Cote"
        keyboardType="decimal-pad"
        value={row.marketValue}
        onChangeText={(marketValue) => onChange({ ...row, marketValue })}
      />
      <FormField
        label="Part reversée au client (%)"
        keyboardType="decimal-pad"
        value={row.discountPercent}
        onChangeText={(discountPercent) => onChange({ ...row, discountPercent })}
      />
      <Text style={{ color: colors.foreground, fontSize: 18, fontWeight: '600' }}>
        À verser : {value ? formatShopMoney(value.purchaseCents / 100) : 'Prix à compléter'}
      </Text>
      <FormField
        label="Prix de revente (facultatif, sinon cote)"
        keyboardType="decimal-pad"
        value={row.askingPrice}
        onChangeText={(askingPrice) => onChange({ ...row, askingPrice })}
      />
      <Button variant="secondary" onPress={() => setAdvanced(!advanced)}>
        <Button.Label>
          {advanced ? 'Masquer les détails' : 'État, série, gradation et photo'}
        </Button.Label>
      </Button>
      {advanced && (
        <>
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
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <View style={{ flex: 1, minWidth: 130 }}>
              <SelectionField
                label="État"
                value={row.condition}
                options={['M', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'].map((value) => ({
                  value,
                  label: value,
                }))}
                onChange={(condition) =>
                  onChange({ ...row, condition: condition as PurchaseDraft['condition'] })
                }
              />
            </View>
            <View style={{ flex: 1, minWidth: 130 }}>
              <SelectionField
                label="Langue"
                value={row.language}
                options={manualCatalogLanguages
                  .filter((language) => !row.catalogueReference || language === row.language)
                  .map((value) => ({
                    value,
                    label: catalogLanguageName(value),
                  }))}
                onChange={(language) =>
                  onChange({ ...row, language: language as PurchaseDraft['language'] })
                }
              />
            </View>
          </View>
          <FormField
            label="Notes privées de gradation"
            value={row.gradingNotes || ''}
            onChangeText={(gradingNotes) => onChange({ ...row, gradingNotes })}
          />
          <AttachmentPreview current={row.photo} onUse={(photo) => onChange({ ...row, photo })} />
          {row.photo && (
            <Button variant="secondary" onPress={() => onChange({ ...row, photo: null })}>
              <Button.Label>Retirer la photo</Button.Label>
            </Button>
          )}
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
          <LoadState error={error} />
        </>
      )}
      <Button variant="secondary" onPress={onRemove}>
        <Button.Label>Retirer cette carte</Button.Label>
      </Button>
    </View>
  );
}
