import * as Clipboard from 'expo-clipboard';
import { BackdropSafeArea } from '../../components/workspace/BackdropSafeArea';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Item } from '../../data/apiRepository';
import {
  assignMissingPublicIds,
  confirmLabels,
  prepareLabels,
  printLabelJob,
  shareUrl,
  subscribeLabelSummary,
  type LabelJob,
  type LabelSummary,
  type PrintRequest,
} from '../../data/cardLabels';
import {
  labelStatus,
  labelStatusText,
  tracksLabel,
} from '../../../../../packages/domain/src/cardLabels';
import type { LabelFormat, StripLayout } from '../../../../../packages/domain/src/labelLayout';
import { useTheme, type ThemeColors } from '../../theme/useFeatureTheme';
import { MotionModal as Modal } from '../shared/MotionModal';
import { LabelPreview } from './LabelPreview';

export function LabelStatus({ item }: { item: Item }) {
  const { colors } = useTheme();
  if (!tracksLabel(item)) return null;
  const status = labelStatus(item);
  const color =
    status === 'toReprint'
      ? colors.danger
      : status === 'toPrint'
        ? colors.warning
        : status === 'sold'
          ? colors.secondary
          : colors.success;
  return (
    <Text style={{ color, fontWeight: '600', fontSize: 13 }}>
      Étiquette · {labelStatusText[status]}
    </Text>
  );
}

function Action({
  label,
  onPress,
  disabled,
  secondary,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, secondary && styles.actionSecondary, disabled && { opacity: 0.45 }]}
    >
      <Text style={[styles.actionText, secondary && styles.actionTextSecondary]}>{label}</Text>
    </Pressable>
  );
}

export function ShareCardSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const [url, setUrl] = useState(''),
    [error, setError] = useState(''),
    [copied, setCopied] = useState('');
  useEffect(() => {
    let active = true;
    shareUrl(item).then(
      (value) => {
        if (active) setUrl(value);
      },
      () => {
        if (active)
          setError(
            'Le lien de partage ne peut pas être créé. Vérifiez la connexion puis réessayez.',
          );
      },
    );
    return () => {
      active = false;
    };
  }, [item]);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fermer"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <Text style={styles.title}>Partager {item.name}</Text>
          <Text style={styles.muted}>
            Ce lien ouvre la fiche publique de cet exemplaire, sans compte, avec son prix et sa
            disponibilité à jour.
          </Text>
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : (
            <>
              <Text selectable style={styles.url}>
                {url || 'Création du lien…'}
              </Text>
              <Action
                label="Copier le lien"
                disabled={!url}
                onPress={() =>
                  void Clipboard.setStringAsync(url).then(
                    () => setCopied('Lien copié'),
                    () => setCopied('Copie impossible : sélectionnez le lien.'),
                  )
                }
              />
              <Action
                secondary
                label="Envoyer par message…"
                disabled={!url}
                onPress={() =>
                  void Share.share({ message: url, url, title: item.name }).catch(() => {})
                }
              />
              <Action
                secondary
                label="Ouvrir la fiche publique"
                disabled={!url}
                onPress={() => void Linking.openURL(url)}
              />
              <Text
                accessibilityLiveRegion="polite"
                accessibilityRole="text"
                style={styles.success}
              >
                {copied}
              </Text>
            </>
          )}
          <Action secondary label="Fermer" onPress={onClose} />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

/** Batch actions over the whole stock, including pages not shown. */
export function LabelToolbar({
  onPrint,
  notice,
}: {
  onPrint: (print: PrintRequest) => void;
  notice: string;
}) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const [summary, setSummary] = useState<LabelSummary | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    void assignMissingPublicIds();
  }, []);
  useEffect(
    () =>
      subscribeLabelSummary(
        (value) => {
          setSummary(value);
          setError('');
        },
        (reason) => setError(reason.message),
      ),
    [],
  );
  return (
    <View style={styles.toolbar}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Action
          secondary
          label={`À imprimer (${summary?.toPrint ?? '…'})`}
          disabled={!summary?.toPrint}
          onPress={() => onPrint({ mode: 'toPrint' })}
        />
        <Action
          secondary
          label={`Modifiées (${summary?.toReprint ?? '…'})`}
          disabled={!summary?.toReprint}
          onPress={() => onPrint({ mode: 'toReprint' })}
        />
      </View>
      {!!(notice || error) && (
        <Text style={styles.muted}>{notice || 'Compteurs d’étiquettes indisponibles.'}</Text>
      )}
    </View>
  );
}

type Phase = 'preparing' | 'ready' | 'printing' | 'confirm' | 'saving';
/** Prepares a frozen job, prints it through the system print service, then records only confirmed labels. */
export function LabelPrintSheet({
  print,
  onClose,
  onRecorded,
}: {
  print: PrintRequest;
  onClose: () => void;
  onRecorded: (message: string) => void;
}) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const [job, setJob] = useState<LabelJob | null>(null),
    [phase, setPhase] = useState<Phase>('preparing'),
    [error, setError] = useState('');
  const [withLogo, setWithLogo] = useState(true),
    [strips, setStrips] = useState<StripLayout[]>([]),
    [printed, setPrinted] = useState<Set<string>>(new Set());
  const [format, setFormat] = useState<LabelFormat>('full');
  const [printerDetails, setPrinterDetails] = useState(false);
  const confirmId = useRef(Crypto.randomUUID()),
    prepared = useRef(false);
  useEffect(() => {
    // Preparing creates a job: once per opened sheet.
    if (prepared.current) return;
    prepared.current = true;
    prepareLabels(print).then(
      (value) => {
        setJob(value);
        setPrinted(new Set());
        setPhase('ready');
      },
      (reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Préparation des étiquettes impossible.',
        ),
    );
  }, [print]);
  const count = job?.entries.length ?? 0;
  async function startPrint() {
    if (!job) return;
    setPhase('printing');
    setPrinted(new Set());
    setError('');
    try {
      setStrips(await printLabelJob(job, withLogo, format));
      setPhase('confirm');
    } catch (reason) {
      setPhase(strips.length ? 'confirm' : 'ready');
      setError(
        `Impression annulée ou impossible${reason instanceof Error && reason.message ? ` : ${reason.message}` : ''}. Les cartes restent à imprimer.`,
      );
    }
  }
  async function confirm() {
    if (!job || !printed.size) return;
    setPhase('saving');
    setError('');
    try {
      const result = await confirmLabels(
        confirmId.current,
        job.jobId,
        job.entries.map((entry) => entry.itemId).filter((id) => printed.has(id)),
      );
      const rest = count - result.recorded;
      onRecorded(
        `${result.recorded} étiquette(s) enregistrée(s).${rest ? ` ${rest} carte(s) restent à traiter.` : ''}${job.remaining ? ` ${job.remaining} autre(s) carte(s) dans le lot suivant.` : ''}`,
      );
      onClose();
    } catch (reason) {
      setPhase('confirm');
      setError(
        `${reason instanceof Error ? reason.message : 'Enregistrement impossible.'} Les étiquettes ne sont pas encore enregistrées : réessayez.`,
      );
    }
  }
  const title =
    phase === 'confirm' || phase === 'saving'
      ? 'Confirmer les étiquettes imprimées'
      : print.mode === 'toReprint'
        ? 'Réimprimer les étiquettes modifiées'
        : print.mode === 'items'
          ? 'Imprimer l’étiquette'
          : 'Imprimer toutes les étiquettes';
  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => {
        if (phase !== 'saving' && phase !== 'printing') onClose();
      }}
    >
      <BackdropSafeArea>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
          <Text style={styles.title}>{title}</Text>

          {!!error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          {phase === 'preparing' && !error && (
            <ActivityIndicator accessibilityLabel="Préparation des étiquettes" />
          )}
          {job &&
            (phase === 'ready' || phase === 'printing') &&
            (count ? (
              <>
                <Text style={styles.body}>
                  {count} exemplaire(s) sur {Math.ceil(count / 2)} bande(s).
                  {job.remaining
                    ? ` ${job.remaining} autre(s) carte(s) suivront dans un prochain lot.`
                    : ''}
                </Text>
                <View style={styles.row}>
                  <Text style={[styles.body, { flex: 1 }]}>
                    État et prix uniquement (sans QR code ni logo)
                  </Text>
                  <Switch
                    accessibilityLabel="État et prix uniquement"
                    disabled={phase === 'printing'}
                    value={format === 'priceCondition'}
                    onValueChange={(value) => setFormat(value ? 'priceCondition' : 'full')}
                    trackColor={{ false: colors.border, true: colors.primary }}
                    thumbColor={colors.onPrimary}
                    ios_backgroundColor={colors.border}
                  />
                </View>
                {format === 'full' && (
                  <View style={styles.row}>
                    <Text style={[styles.body, { flex: 1 }]}>
                      Logo de la société sur chaque sticker (retiré automatiquement s’il gêne la
                      lecture)
                    </Text>
                    <Switch
                      accessibilityLabel="Logo de la société"
                      disabled={phase === 'printing'}
                      value={withLogo}
                      onValueChange={setWithLogo}
                      trackColor={{ false: colors.border, true: colors.primary }}
                      thumbColor={colors.onPrimary}
                      ios_backgroundColor={colors.border}
                    />
                  </View>
                )}
                <LabelPreview job={job} withLogo={withLogo} format={format} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: printerDetails }}
                  onPress={() => setPrinterDetails((value) => !value)}
                  style={{ minHeight: 44, justifyContent: 'center' }}
                >
                  <Text style={[styles.body, { color: colors.primary }]}>
                    {printerDetails ? '− Masquer les réglages imprimante' : '+ Réglages imprimante'}
                  </Text>
                </Pressable>
                {printerDetails && (
                  <Text style={styles.muted}>
                    Brother QL-810W ou QL-820NWB en Wi-Fi, rouleau continu blanc 62 mm (DK-22205).
                    Sur Android, installez le plugin « Brother Print Service ». Choisissez le format
                    62 mm, échelle 100 %, coupe à chaque étiquette.
                  </Text>
                )}
                <Action
                  label={phase === 'printing' ? 'Impression…' : `Imprimer ${count} étiquette(s)`}
                  disabled={phase === 'printing'}
                  onPress={() => void startPrint()}
                />
                <Action
                  secondary
                  label="Annuler"
                  disabled={phase === 'printing'}
                  onPress={onClose}
                />
              </>
            ) : (
              <>
                <Text style={styles.body}>Aucune étiquette à imprimer.</Text>
                <Action label="Fermer" onPress={onClose} />
              </>
            ))}
          {job && (phase === 'confirm' || phase === 'saving') && (
            <>
              <Text style={styles.body}>
                Sélectionnez uniquement les étiquettes réellement sorties de l’imprimante.
                Les autres resteront à imprimer.
              </Text>
              <Action secondary disabled={phase === 'saving'}
                label={printed.size === count ? 'Tout désélectionner' : 'Tout sélectionner'}
                onPress={() => setPrinted(printed.size === count ? new Set() : new Set(job.entries.map(entry => entry.itemId)))} />
              {strips.map((strip) =>
                strip.stickers.map((sticker, side) => (
                  <View key={sticker.entry.itemId} style={styles.row}>
                    <Text style={[styles.body, { flex: 1 }]}>
                      Bande {strip.index + 1} · {side ? 'droite' : 'gauche'} · {sticker.entry.name}{' '}
                      · {sticker.price.text} · {sticker.entry.condition}
                    </Text>
                    <Switch
                      accessibilityLabel={`${sticker.entry.name} imprimée`}
                      disabled={phase === 'saving'}
                      value={printed.has(sticker.entry.itemId)}
                      trackColor={{ false: colors.border, true: colors.primary }}
                      thumbColor={colors.onPrimary}
                      ios_backgroundColor={colors.border}
                      onValueChange={(value) =>
                        setPrinted((current) => {
                          const next = new Set(current);
                          if (value) next.add(sticker.entry.itemId);
                          else next.delete(sticker.entry.itemId);
                          return next;
                        })
                      }
                    />
                  </View>
                )),
              )}
              <Action
                label={
                  phase === 'saving'
                    ? 'Enregistrement…'
                    : `Confirmer les étiquettes imprimées (${printed.size})`
                }
                disabled={phase === 'saving' || !printed.size}
                onPress={() => void confirm()}
              />
              <Action
                secondary
                label="Relancer l’impression"
                disabled={phase === 'saving'}
                onPress={() => void startPrint()}
              />
              <Action
                secondary
                label="Rien n’a été imprimé"
                disabled={phase === 'saving'}
                onPress={onClose}
              />
            </>
          )}
        </ScrollView>
      </BackdropSafeArea>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
    sheet: {
      backgroundColor: colors.surface,
      padding: 20,
      gap: 10,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
    },
    toolbar: { gap: 8 },
    title: { color: colors.text, fontSize: 20, fontWeight: '700' },
    body: { color: colors.text, fontSize: 15 },
    muted: { color: colors.secondary, fontSize: 14 },
    error: { color: colors.danger, fontWeight: '600' },
    success: { color: colors.success, fontWeight: '600', minHeight: 20 },
    url: {
      color: colors.text,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      padding: 12,
      fontSize: 15,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    action: {
      minHeight: 46,
      borderRadius: 10,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
    },
    actionSecondary: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    actionText: { color: colors.onPrimary, fontWeight: '700', fontSize: 15, textAlign: 'center' },
    actionTextSecondary: { color: colors.text },
  });
