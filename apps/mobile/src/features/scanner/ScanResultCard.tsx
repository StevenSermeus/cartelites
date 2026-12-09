import { useState } from 'react';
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
import { usePalette } from '../../theme/usePalette';
import {
  finishLabel,
  resultChoices,
  probableGroupIndices,
  collapsedGroupIndices,
} from './resultChoices';

export function ScanResultCard({
  result,
  photoUri,
  languages,
  canAdd,
  busy,
  onConfirm,
}: {
  result: RecognizedCard;
  photoUri: string;
  languages: string[];
  canAdd: boolean;
  busy: boolean;
  onConfirm: (
    card: CatalogueCard,
    detected: string | undefined,
    finish?: string,
    confirmedLanguage?: string,
  ) => void;
}) {
  const colors = usePalette();
  const groups = resultChoices(result.candidates);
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
    ...(result.quality === 'back' ? ['Dos de carte détecté : reprenez une photo du recto.'] : []),
    ...(needsVariant
      ? ['Sélectionnez une version (holo, non-holo, reverse…) dans la fiche ci-dessus.']
      : []),
    ...(!decision.ok
      ? [
          decision.code === 'unknown_language'
            ? 'La langue n’a pas pu être déterminée. Reprenez une photo nette du recto avec le texte lisible.'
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
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {[
          { uri: photoUri, label: 'Votre photo' },
          { uri: card.image, label: 'Référence catalogue' },
        ].map(({ uri, label }) => (
          <View key={label} style={{ flex: 1, gap: 8 }}>
            <View
              style={{
                height: 220,
                borderRadius: 18,
                overflow: 'hidden',
                backgroundColor: colors.surface,
              }}
            >
              {uri ? (
                <Image
                  source={{ uri }}
                  resizeMode="contain"
                  accessibilityLabel={label}
                  style={{ width: '100%', height: '100%' }}
                />
              ) : (
                <Text style={{ color: colors.muted, padding: 16 }}>Image indisponible</Text>
              )}
            </View>
            <Text style={{ color: colors.muted, textAlign: 'center', fontSize: 12 }}>{label}</Text>
          </View>
        ))}
      </View>
      <View style={{ gap: 12, padding: 18, borderRadius: 20, backgroundColor: colors.surface }}>
        <Text style={{ color: colors.primary, fontWeight: '600' }}>
          {probable.includes(groupIndex)
            ? 'Correspondance probable · à vérifier'
            : 'Correspondance moins proche · à vérifier'}
        </Text>
        <Text style={{ color: colors.foreground, fontSize: 26, fontWeight: '700' }}>
          {card.name}
        </Text>
        <Text style={{ color: colors.muted }}>
          {card.setName} · {card.printedNumber} · {card.reference.printedLanguage.toUpperCase()}
        </Text>
        <Text style={{ color: colors.foreground, fontWeight: '600' }}>
          Version {needsVariant ? '· choisissez la finition' : ''}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {group.map((choice, index) => {
            const selected = variantIndex === index || (group.length === 1 && index === 0);
            const variant =
              choice.card.reference.provider === 'cardcorpus'
                ? choice.card.reference.variantId
                : undefined;
            return (
              <Pressable
                key={index}
                disabled={busy}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled: busy }}
                onPress={() => {
                  setConfirmedLanguageKey(null);
                  setVariantIndex(index);
                }}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  borderRadius: 24,
                  borderWidth: 1,
                  borderColor: selected ? colors.primary : colors.border,
                  backgroundColor: selected ? colors.selected : colors.surface,
                }}
              >
                <Text style={{ color: colors.foreground, fontWeight: selected ? '700' : '400' }}>
                  {choice.finish
                    ? finishLabel(choice.finish)
                    : variant
                      ? `Variante ${variant}`
                      : finishLabel()}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={{ color: colors.muted }}>
          Vérifiez les reflets sur votre carte. Les versions proposées viennent du catalogue ; la
          brillance n’est pas détectée automatiquement.
        </Text>
        {!decision.ok && (
          <Text accessibilityRole="alert" style={{ color: colors.foreground }}>
            {decision.message}
          </Text>
        )}
        {decision.ok && !languageMatches && (
          <Text accessibilityRole="alert" style={{ color: colors.foreground }}>
            La photo semble être en {detected?.toUpperCase()}. Choisissez une référence dans cette
            langue.
          </Text>
        )}
        {result.quality === 'back' && (
          <Text style={{ color: colors.foreground }}>
            Dos de carte détecté : photographiez le recto pour confirmer.
          </Text>
        )}
        {result.verification === 'incomplete' && (
          <Text style={{ color: colors.muted }}>
            Vérification incomplète. Comparez le nom, le numéro et l’extension.
          </Text>
        )}
        {result.warnings.map((warning, index) => (
          <Text key={index} style={{ color: colors.muted }}>
            {warning}
          </Text>
        ))}
      </View>
      <CardmarketButton
        key={`${catalogueKey(card.reference)}-${needsVariant}`}
        card={card}
        disabled={busy}
        needsVariant={needsVariant}
      />
      {gallery}
      {canAdd && (
        <View style={{ gap: 10 }}>
          {!detectedDecision.ok && detectedDecision.code === 'unknown_language' && (
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foreground }}>
                {manualLanguage
                  ? 'Langue confirmée manuellement pour cette carte.'
                  : 'La langue n’a pas été reconnue. Vérifiez le texte imprimé sur votre carte avant de confirmer.'}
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
          {confirmationBlocks.length > 0 && (
            <View
              accessibilityLiveRegion="polite"
              style={{ padding: 14, gap: 8, borderRadius: 14, backgroundColor: colors.selected }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <AlertCircle size={20} color={colors.primary} />
                <Text style={{ color: colors.foreground, fontWeight: '600', flex: 1 }}>
                  Pour pouvoir ajouter cette carte
                </Text>
              </View>
              {confirmationBlocks.map((message) => (
                <Text key={message} style={{ color: colors.foreground }}>
                  {message}
                </Text>
              ))}
            </View>
          )}
          <Button
            isDisabled={confirmationBlocks.length > 0}
            accessibilityHint={confirmationBlocks.join(' ')}
            onPress={() => onConfirm(card, detected, candidate.finish, manualLanguage)}
          >
            <Button.Label>
              {busy
                ? 'Traitement en cours…'
                : needsVariant
                  ? 'Choisissez une version'
                  : confirmationBlocks.length
                    ? 'Vérification nécessaire avant l’ajout'
                    : 'Confirmer et ajouter au dossier'}
            </Button.Label>
          </Button>
        </View>
      )}
    </View>
  );
}
