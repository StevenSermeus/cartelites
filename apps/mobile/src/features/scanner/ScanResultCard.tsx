import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { AlertCircle, Layers, Minus } from 'lucide-react-native';
import { Button } from 'heroui-native/button';
import {
  catalogueKey,
  checkScanLanguage,
  recognitionLanguageLabels,
  type CatalogueCard,
} from '@tcg-marge/domain';
import type { RecognizedCard } from '../../../modules/cardcorpus-runtime/recognitionEngine';
import { selectionLanguageDecision } from './scanSelection';
import { CardmarketButton } from './CardmarketButton';
import { MarketPricePanel } from '../stock/MarketPricePanel';
import { canonicalCardmarketFinish } from '../../../../../packages/domain/src/cardmarketLinks';
import {
  scanMarketReferenceCondition,
  shouldLoadScanMarketPrice,
} from '../../../../../packages/domain/src/marketAutoPrice';
import { SelectionField } from '../../components/forms/SelectionField';
import { usePalette } from '../../theme/usePalette';
import {
  finishLabel,
  resultChoices,
  probableGroupIndices,
  collapsedGroupIndices,
} from './resultChoices';

export type ScanChoice = {
  card: CatalogueCard;
  detected: string | undefined;
  finish?: string;
  confirmedLanguage?: string;
};

export function ScanResultCard({
  result,
  photoUri,
  languages,
  canAdd,
  busy,
  index,
  selected,
  onToggle,
  onChoice,
}: {
  result: RecognizedCard;
  photoUri: string;
  languages: string[];
  canAdd: boolean;
  busy: boolean;
  index: number;
  selected: boolean;
  onToggle: (index: number) => void;
  onChoice: (index: number, choice: ScanChoice | null) => void;
}) {
  const colors = usePalette();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [alternativesOpen, setAlternativesOpen] = useState(false);
  const groups = useMemo(() => resultChoices(result.candidates), [result.candidates]);
  const probable = probableGroupIndices(groups);
  const [chosenGroupIndex, setGroupIndex] = useState<number | null>(null);
  const [showMore, setShowMore] = useState(false);
  const groupIndex = chosenGroupIndex ?? probable[0] ?? 0;
  const collapsedIndices = collapsedGroupIndices(probable, chosenGroupIndex);
  const hiddenCount = groups.length - collapsedIndices.length;
  const visibleIndices = showMore ? groups.map((_, index) => index) : collapsedIndices;
  const [variantIndex, setVariantIndex] = useState<number | null>(null);
  const group = groups[groupIndex] ?? [];
  const candidate = group[variantIndex ?? 0];
  const [confirmedLanguageKey, setConfirmedLanguageKey] = useState<string | null>(null);
  const detected = result.languageGuess?.language;
  const detectedDecision = checkScanLanguage(detected, languages);
  const manualLanguage =
    candidate && confirmedLanguageKey === catalogueKey(candidate.card.reference)
      ? candidate.card.reference.printedLanguage
      : undefined;
  const decision = candidate
    ? selectionLanguageDecision(candidate.card, detected, languages, manualLanguage)
    : detectedDecision;
  const ready =
    !!candidate &&
    decision.ok &&
    candidate.card.reference.printedLanguage === decision.printedLanguage &&
    result.quality !== 'back' &&
    !(group.length > 1 && variantIndex === null) &&
    (probable.length > 0 || chosenGroupIndex !== null);
  useEffect(() => {
    onChoice(
      index,
      ready
        ? {
            card: candidate.card,
            detected,
            finish: candidate.finish,
            confirmedLanguage: manualLanguage,
          }
        : null,
    );
    return () => onChoice(index, null);
  }, [index, onChoice, ready, candidate, detected, manualLanguage]);
  const tileStyle = {
    width: 140,
    minHeight: 226,
    padding: 10,
    gap: 6,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  };
  const gallery = (groups.length > 1 || hiddenCount > 0) && (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.foreground, fontWeight: '600' }}>
        {showMore
          ? 'Toutes les correspondances'
          : chosenGroupIndex !== null && !probable.includes(chosenGroupIndex)
            ? 'Correspondances affichées'
            : 'Correspondances probables'}{' '}
        · {visibleIndices.length}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 10 }}
      >
        {visibleIndices.map((index) => {
          const [choice] = groups[index];
          return (
            <Pressable
              key={index}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={`${choice.card.name}, ${choice.card.setName}, ${choice.card.printedNumber}, ${choice.card.reference.printedLanguage}`}
              accessibilityState={{ selected: groupIndex === index, disabled: busy }}
              onPress={() => {
                setConfirmedLanguageKey(null);
                setGroupIndex(index);
                setVariantIndex(null);
              }}
              style={[
                tileStyle,
                { borderColor: groupIndex === index ? colors.primary : colors.border },
              ]}
            >
              {choice.card.image && (
                <Image
                  source={{ uri: choice.card.image }}
                  resizeMode="contain"
                  style={{ height: 140 }}
                />
              )}
              <Text style={{ color: colors.foreground, fontWeight: '600' }}>
                {choice.card.name}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {choice.card.setName} · {choice.card.printedNumber} ·{' '}
                {choice.card.reference.printedLanguage.toUpperCase()}
              </Text>
            </Pressable>
          );
        })}
        {hiddenCount > 0 && (
          <Pressable
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={
              showMore
                ? `Voir moins, masquer ${hiddenCount} résultat${hiddenCount > 1 ? 's' : ''}`
                : `Voir plus, ${hiddenCount} résultat${hiddenCount > 1 ? 's' : ''} supplémentaire${hiddenCount > 1 ? 's' : ''}`
            }
            accessibilityState={{ expanded: showMore, disabled: busy }}
            onPress={() => setShowMore((expanded) => !expanded)}
            style={[tileStyle, { opacity: busy ? 0.5 : 1 }]}
          >
            <View style={{ height: 140, alignItems: 'center', justifyContent: 'center' }}>
              {showMore ? (
                <Minus size={36} color={colors.primary} />
              ) : (
                <Layers size={36} color={colors.primary} />
              )}
            </View>
            <Text style={{ color: colors.foreground, fontWeight: '600' }}>
              {showMore ? 'Voir moins' : 'Voir plus'}
            </Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              {hiddenCount} résultat{hiddenCount > 1 ? 's' : ''}{' '}
              {showMore ? 'à masquer' : `supplémentaire${hiddenCount > 1 ? 's' : ''}`}
            </Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
  if (!candidate)
    return (
      <Text style={{ color: colors.muted }}>
        Aucune référence correspondante. Essayez une photo plus nette.
      </Text>
    );
  if (!probable.length && !showMore && chosenGroupIndex === null)
    return (
      <View style={{ gap: 12, padding: 18, borderRadius: 20, backgroundColor: colors.surface }}>
        <AlertCircle size={24} color={colors.primary} />
        <Text style={{ color: colors.foreground, fontWeight: '600' }}>
          Aucune correspondance assez proche
        </Text>
        <Text style={{ color: colors.muted }}>
          Reprenez une photo nette ou consultez les résultats moins proches.
        </Text>
        {gallery}
      </View>
    );
  const card = candidate.card;
  const languageMatches =
    decision.ok && card.reference.printedLanguage === decision.printedLanguage;
  const needsVariant = group.length > 1 && variantIndex === null;
  const confirmationBlocks = [
    ...(busy ? ['Patientez jusqu’à la fin du traitement.'] : []),
    ...(!probable.length && chosenGroupIndex === null
      ? ['Choisissez une correspondance pour confirmer cette carte.']
      : []),
    ...(result.quality === 'back' ? ['Dos de carte détecté : reprenez une photo du recto.'] : []),
    ...(needsVariant
      ? ['Sélectionnez une version (holo, non-holo, reverse…) dans la fiche ci-dessus.']
      : []),
    ...(!decision.ok
      ? [
          decision.code === 'unknown_language'
            ? 'Confirmez la langue imprimée sur la carte.'
            : decision.code === 'disabled_language'
              ? `${decision.message} Ouvrez « Langues, moteur et pack » pour modifier les langues.`
              : decision.message,
        ]
      : []),
    ...(decision.ok && !languageMatches
      ? [
          `La référence choisie est en ${card.reference.printedLanguage.toUpperCase()}, mais la photo est détectée en ${detected?.toUpperCase()}. Choisissez une correspondance dans la bonne langue, ou reprenez la photo si la détection est incorrecte.`,
        ]
      : []),
  ];
  return (
    <View style={{ gap: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        {card.image && (
          <Image
            source={{ uri: card.image }}
            resizeMode="contain"
            accessibilityLabel={card.name}
            style={{ width: 90, height: 126 }}
          />
        )}
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={{ color: colors.foreground, fontSize: 22, fontWeight: '700' }}>
            {card.name}
          </Text>
          <Text style={{ color: colors.muted }}>{card.setName}</Text>
          <Text style={{ color: colors.muted }}>
            {card.printedNumber} · {card.reference.printedLanguage.toUpperCase()}
          </Text>
          <Text style={{ color: colors.primary }}>
            {probable.includes(groupIndex) ? 'Carte à confirmer' : 'Correspondance incertaine'}
          </Text>
        </View>
      </View>
      <CardmarketButton
        key={`${catalogueKey(card.reference)}-${needsVariant}`}
        card={card}
        disabled={busy}
        needsVariant={needsVariant}
        compact
      />
      {group.length > 1 ? (
        <View pointerEvents={busy ? 'none' : 'auto'} accessibilityState={{ disabled: busy }}>
          <SelectionField
            label="Version"
            value={variantIndex === null ? '' : String(variantIndex)}
            options={[
              ...(variantIndex === null ? [{ value: '', label: 'Choisir la finition' }] : []),
              ...group.map((choice, index) => ({
                value: String(index),
                label: choice.finish
                  ? finishLabel(choice.finish)
                  : choice.card.reference.provider === 'cardcorpus'
                    ? `Variante ${choice.card.reference.variantId}`
                    : finishLabel(),
              })),
            ]}
            onChange={(value) => {
              if (!value) return;
              setConfirmedLanguageKey(null);
              setVariantIndex(Number(value));
            }}
          />
        </View>
      ) : (
        <Text style={{ color: colors.muted }}>Version : {finishLabel(candidate.finish)}</Text>
      )}
      {groups.length > 1 && (
        <Button variant="ghost" onPress={() => setAlternativesOpen(!alternativesOpen)}>
          <Button.Label>
            {alternativesOpen ? 'Masquer les autres cartes' : 'Ce n’est pas la bonne carte ?'}
          </Button.Label>
        </Button>
      )}
      {alternativesOpen && gallery}
      {canAdd && (
        <View style={{ gap: 10 }}>
          {!detectedDecision.ok && detectedDecision.code === 'unknown_language' && (
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foreground }}>
                {manualLanguage
                  ? 'Langue confirmée.'
                  : 'Le texte de votre carte est-il dans cette langue ?'}
              </Text>
              <Button
                variant="secondary"
                isDisabled={busy || result.quality === 'back'}
                onPress={() =>
                  setConfirmedLanguageKey(manualLanguage ? null : catalogueKey(card.reference))
                }
              >
                <Button.Label>
                  {manualLanguage
                    ? 'Annuler la confirmation de langue'
                    : `Je confirme : ${recognitionLanguageLabels[card.reference.printedLanguage as keyof typeof recognitionLanguageLabels] ?? card.reference.printedLanguage}`}
                </Button.Label>
              </Button>
            </View>
          )}
          {confirmationBlocks.some(
            (message) => message !== 'Confirmez la langue imprimée sur la carte.',
          ) && (
            <View
              accessibilityLiveRegion="polite"
              style={{ padding: 14, gap: 8, borderRadius: 14, backgroundColor: colors.selected }}
            >
              {confirmationBlocks
                .filter((message) => message !== 'Confirmez la langue imprimée sur la carte.')
                .map((message) => (
                  <Text key={message} style={{ color: colors.foreground }}>
                    {message}
                  </Text>
                ))}
            </View>
          )}
          <Button
            isDisabled={confirmationBlocks.length > 0}
            accessibilityHint={confirmationBlocks.join(' ')}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            onPress={() => onToggle(index)}
          >
            <Button.Label>
              {selected ? '✓ Carte sélectionnée' : 'Sélectionner cette carte'}
            </Button.Label>
          </Button>
        </View>
      )}
      <Button variant="ghost" onPress={() => setDetailsOpen(!detailsOpen)}>
        <Button.Label>
          {detailsOpen ? 'Masquer les détails du scan' : 'Photo et détails du scan'}
        </Button.Label>
      </Button>
      {shouldLoadScanMarketPrice(detailsOpen, !!candidate) && candidate && (
        <MarketPricePanel
          name={candidate.card.name}
          identifier={candidate.card.printedNumber}
          series={candidate.card.setName}
          language={candidate.card.reference.printedLanguage}
          catalogueReference={candidate.card.reference}
          productType="card"
          tcg="pokemon"
          defaultFinish={canonicalCardmarketFinish(candidate.finish) ?? undefined}
          autoPrice={{ condition: scanMarketReferenceCondition }}
        />
      )}
      {detailsOpen && (
        <View style={{ gap: 8 }}>
          <Image
            source={{ uri: photoUri }}
            resizeMode="contain"
            accessibilityLabel="Votre photo"
            style={{ height: 180 }}
          />
          <Text style={{ color: colors.muted }}>
            Vérifiez le nom, le numéro et les reflets sur votre carte.
          </Text>
          {result.warnings.map((warning, index) => (
            <Text key={index} style={{ color: colors.muted }}>
              {warning}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}
