import { Button } from 'heroui-native/button';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  catalogLanguageName,
  manualCatalogLanguages,
} from '../../../../../packages/domain/src/localCatalog';
import { purchaseEntryValue } from '../../../../../packages/domain/src/purchaseEntry';
import { purchaseQuantity } from '../../../../../packages/domain/src/purchaseQuantity';
import { PercentChips } from '../../components/flow/PercentChips';
import { ResultCard } from '../../components/flow/ResultCard';
import { ChipSelect } from '../../components/forms/ChipSelect';
import { FormField } from '../../components/forms/FormField';
import { FormSection } from '../../components/forms/FormSection';
import { GradeField } from '../../components/forms/GradeField';
import { SelectionField } from '../../components/forms/SelectionField';
import { LoadState } from '../../components/workspace/LoadState';
import { SectionTitle } from '../../components/workspace/PageHeading';
import type { PurchaseDraft } from '../../data/apiRepository';
import { pickAttachments } from '../../data/pickAttachment';
import { formatShopMoney } from '../../theme/shopFormatting';
import { useTheme } from '../../theme/useFeatureTheme';
import { usePalette } from '../../theme/usePalette';
import { AttachmentPreview } from '../shared/AttachmentPreview';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import { ProductTypePicker } from '../shared/ProductTypePicker';
import { GradingCompanyPicker } from './PurchaseEditor';
import { MarketPricePanel } from '../stock/MarketPricePanel';
import {
  marketAutoPriceAmount,
  marketAutoPriceCanReplace,
  marketAutoPriceIdentity,
  type MarketAutoPriceRequest,
} from '../../../../../packages/domain/src/marketAutoPrice';

const conditions = ['M', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'] as const;
const money = (cents: number) => formatShopMoney(cents / 100);
export function PurchaseLineForm({
  row,
  onChange,
  onRemove,
  onQuantity,
  rowCount = 1,
  correction,
}: {
  row: PurchaseDraft;
  onChange: (row: PurchaseDraft) => void;
  onRemove: () => void;
  onQuantity?: (quantity: string) => void;
  rowCount?: number;
  correction?: {
    purchaseCents: number | null;
    priceEditor: ReactNode;
    existing: boolean;
    image?: ReactNode;
  };
}) {
  const [quantity, setQuantity] = useState('1');
  const latest = useRef(row);
  latest.current = row;
  const manualMarketPrice = useRef(false);
  const manualPriceRevision = useRef(0);
  const autoOwned = useRef<{ amount: string; identity: string } | null>(null);
  const priceIdentity = marketAutoPriceIdentity(row);
  const marketRequest = useRef<MarketAutoPriceRequest>({
    generation: -1,
    condition: row.condition ?? 'NM',
    manualRevision: 0,
    identity: priceIdentity,
  });
  const lastPriceIdentity = useRef(priceIdentity);
  const lastCondition = useRef(row.condition ?? 'NM');
  const conditionRefresh = useRef(false);
  useEffect(() => {
    if (lastPriceIdentity.current !== priceIdentity || lastCondition.current !== (row.condition ?? 'NM')) {
      conditionRefresh.current = lastCondition.current !== (row.condition ?? 'NM');
      lastCondition.current = row.condition ?? 'NM';
      if (conditionRefresh.current) manualMarketPrice.current = false;
      lastPriceIdentity.current = priceIdentity;
    }
  }, [priceIdentity, row.condition]);
  const count = purchaseQuantity(quantity, rowCount);
  const [quantityApplied, setQuantityApplied] = useState(false);
  const colors = usePalette(),
    { colors: feature } = useTheme(),
    [error, setError] = useState(''),
    value = purchaseEntryValue(row);
  const details = [
    row.series,
    row.identifier,
    (!row.productType || row.productType === 'card') && row.condition,
    row.language && catalogLanguageName(row.language),
  ].filter(Boolean);
  return (
    <View style={{ gap: 14 }}>
      {!correction?.existing && (
        <ProductTypePicker
          value={row.productType ?? 'card'}
          onChange={(productType) =>
            onChange({
              ...row,
              productType,
              catalogueReference: undefined,
              catalogueCardId: undefined,
              catalogueSetId: undefined,
              catalogueImageUrl: '',
              gradingCompany: undefined,
              gradingGrade: undefined,
              gradingCertificate: undefined,
              gradingNotes: undefined,
            })
          }
        />
      )}
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
        {correction?.image ??
          (!row.photo && row.catalogueImageUrl ? (
            <CatalogueThumbnail image={row.catalogueImageUrl} name={row.name} size="large" />
          ) : null)}
        <View style={{ flex: 1, gap: 8 }}>
          <FormField
            label={row.productType === 'sealed' ? 'Produit scellé' : 'Article'}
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
              {!correction?.existing && (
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
              )}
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
            onChangeText={(marketValue) => {
              manualMarketPrice.current = true;
              autoOwned.current = null;
              manualPriceRevision.current++;
              onChange({ ...row, marketValue });
            }}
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
      {!correction && !row.gradingCompany && !row.gradingGrade && (row.productType ?? 'card') === 'card' && (
        <MarketPricePanel
          name={row.name}
          identifier={row.identifier}
          series={row.series}
          language={row.catalogueReference?.printedLanguage ?? row.language}
          condition={row.condition ?? 'NM'}
          catalogueReference={row.catalogueReference}
          productType={row.productType ?? 'card'}
          tcg={row.tcg}
          autoPrice={{
            condition: row.condition ?? 'NM',
            onRequestStart: (generation, condition, variantFlags) => {
              marketRequest.current = {
                generation,
                condition,
                manualRevision: manualPriceRevision.current,
                identity: marketAutoPriceIdentity({ ...latest.current, variantFlags }),
              };
            },
            onResult: (result, generation, condition, variantFlags) => {
              const amountMinor = marketAutoPriceAmount(result, marketRequest.current, {
                generation,
                condition: latest.current.condition ?? 'NM',
                manualRevision: manualPriceRevision.current,
                graded: !!latest.current.gradingCompany || !!latest.current.gradingGrade,
                identity: marketAutoPriceIdentity({ ...latest.current, variantFlags }),
              });
              if (
                amountMinor !== null && !manualMarketPrice.current && condition === (latest.current.condition ?? 'NM') &&
                marketAutoPriceCanReplace({
                  value: latest.current.marketValue,
                  manual: manualMarketPrice.current,
                  conditionChanged: conditionRefresh.current,
                  identity: marketAutoPriceIdentity(latest.current),
                  autoOwned: autoOwned.current,
                })
              ) {
                conditionRefresh.current = false;
                const marketValue = (amountMinor / 100).toFixed(2);
                autoOwned.current = {
                  amount: marketValue,
                  identity: marketAutoPriceIdentity(latest.current),
                };
                onChange({ ...latest.current, marketValue });
              }
            },
          }}
        />
      )}
      {correction?.priceEditor}
      <ResultCard
        label="À verser au vendeur"
        value={
          correction
            ? correction.purchaseCents === null
              ? 'Prix à compléter'
              : money(correction.purchaseCents)
            : value
              ? money(value.purchaseCents)
              : 'Saisissez la cote'
        }
        rows={
          !correction && value
            ? [
                ['Cote', money(value.marketCents)],
                ['Marge théorique', money(value.marketCents - value.purchaseCents)],
              ]
            : []
        }
      />
      <FormField
        label="Prix de revente (facultatif)"
        placeholder={correction ? 'Prix inchangé si laissé vide' : 'Par défaut : la cote'}
        keyboardType="decimal-pad"
        value={row.askingPrice}
        onChangeText={(askingPrice) => onChange({ ...row, askingPrice })}
      />
      <View>
        <FormSection
          title="Détails de l’article"
          summary={details.join(' · ') || 'Série, numéro, état et langue'}
        >
          <View style={{ gap: 12 }}>
            <FormField
              label="Série"
              value={row.series}
              onChangeText={(series) => onChange({ ...row, series })}
            />
            <FormField
              label="Numéro / référence"
              value={row.identifier}
              onChangeText={(identifier) => onChange({ ...row, identifier })}
            />
            {(!row.productType || row.productType === 'card') && (
              <ChipSelect
                label="État"
                value={row.condition ?? 'NM'}
                options={conditions.map((condition) => ({ value: condition, label: condition }))}
                onChange={(condition) => onChange({ ...row, condition })}
              />
            )}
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
        {(!row.productType || row.productType === 'card') && (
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
        )}
        {!correction && (
          <FormSection title="Photo" summary={row.photo ? 'Photo ajoutée' : 'Aucune photo'}>
            <View style={{ gap: 12 }}>
              <AttachmentPreview
                current={row.photo}
                onUse={(photo) => onChange({ ...row, photo })}
              />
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
                <Button.Label>
                  {row.photo ? 'Remplacer la photo' : 'Ajouter une photo'}
                </Button.Label>
              </Button>
              {row.photo && (
                <Button variant="ghost" onPress={() => onChange({ ...row, photo: null })}>
                  <Button.Label>Retirer la photo</Button.Label>
                </Button>
              )}
              <LoadState error={error} />
            </View>
          </FormSection>
        )}
      </View>
      {onQuantity && (
        <View style={{ gap: 8 }}>
          <FormField
            label="Quantité (article actuel compris)"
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
          Retirer cet article du rachat
        </Text>
      </Pressable>
    </View>
  );
}
