import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { File, Paths } from 'expo-file-system';
import {
  ImagePlus,
  ScanLine,
  Focus,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Settings,
  Hand,
  X,
} from 'lucide-react-native';
import { ScanCarousel } from '../features/scanner/ScanCarousel';
import { createAutoCaptureGate } from '../features/scanner/autoCapture';
import { useCameraPermissions } from 'expo-camera';
import {
  CardCorpusCameraView,
  hasLiveCardDetection,
  type CardCorpusCameraRef,
} from '../../modules/cardcorpus-runtime/CameraView';
import type { PreviewQuad } from '../../modules/cardcorpus-runtime/liveQuad';
import { LiveCardOutline, type LiveCardOutlineRef } from '../features/scanner/LiveCardOutline';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../navigation/types';
import { request, type AttachmentFile } from '../data/apiRepository';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { usePalette } from '../theme/usePalette';
import { useScannerSessions } from '../features/scanner/ScannerProvider';
import { recognizePhoto } from '../../modules/cardcorpus-runtime/recognizePhoto';
import { scannerPacks } from '../features/scanner/packs/expo';
import type { InstalledPack, PackDelivery, PackProgress } from '../features/scanner/packs/core';
import { createScannerUpdates, scannerUpdateError } from '../features/scanner/packUpdates';
import { scannerPackUpdateUrl } from '../features/scanner/packSource';
import { PackInstallProgress } from '../features/scanner/PackInstallProgress';
import { publicPackDelivery } from '../features/scanner/publicPackDelivery';
import { confirmedSelection } from '../features/scanner/scanSelection';
import { resolveScanSelection } from '../features/scanner/catalogLookup';
import { catalog } from '../data/catalogClient';
import { applyExecutionPreference } from '../features/scanner/executionPreferences';
import { warmScanner } from '../features/scanner/recognitionWarmup';
import { readScanDebug, saveScanDebug } from '../features/scanner/debugPreferences';
import { ScanTimings } from '../features/scanner/ScanTimings';
import {
  MAX_PENDING_SCANS,
  cardKey,
  jobOfCard,
  useScanQueue,
  type ScanJob,
} from '../features/scanner/useScanQueue';
import { ScanResultCard, type ScanChoice } from '../features/scanner/ScanResultCard';
import { ScannerExecutionSettings } from '../features/scanner/ScannerExecutionSettings';
import { ScannerLanguageSettings } from '../features/scanner/ScannerLanguageSettings';
import { useScannerLanguages } from '../features/scanner/useScannerLanguages';
const scannerUpdates = createScannerUpdates({
  latest: () =>
    scannerPackUpdateUrl
      ? publicPackDelivery(scannerPackUpdateUrl)
      : request<PackDelivery>('/scanner/packs/latest'),
  active: () => scannerPacks.getActive(),
  install: (delivery, progress) => scannerPacks.install(delivery, progress),
});

/** `documents/<folder>/manifest.json` installs a pack copied into the app's Documents (development). */
function localPackSource(value: string) {
  return value.startsWith('documents/')
    ? new File(Paths.document, value.slice('documents/'.length)).uri
    : value;
}

export function CardScannerPage({
  route,
  navigation,
}: NativeStackScreenProps<RootStack, 'CardScanner'>) {
  const colors = usePalette(),
    sessions = useScannerSessions(),
    languages = useScannerLanguages();
  const [choices, setChoices] = useState<Record<number, ScanChoice>>({});
  const [selected, setSelected] = useState<number[]>([]);
  const onChoice = useCallback((index: number, choice: ScanChoice | null) => {
    setChoices((previous) => {
      const next = { ...previous };
      if (choice) next[index] = choice;
      else delete next[index];
      return next;
    });
    if (!choice) setSelected((previous) => previous.filter((value) => value !== index));
  }, []);
  const toggleSelection = (index: number) =>
    setSelected((previous) =>
      previous.includes(index) ? previous.filter((value) => value !== index) : [...previous, index],
    );
  const available = Object.keys(choices).map(Number);
  const allSelected = available.length > 0 && available.every((index) => selected.includes(index));
  const [pack, setPack] = useState<InstalledPack | null>(null);
  const [previousPack, setPreviousPack] = useState<InstalledPack | null>(null);
  const [pendingRelease, setPendingRelease] = useState<string | null>(null);
  const [manifestUri, setManifestUri] = useState(process.env.EXPO_PUBLIC_SCANNER_PACK_URL ?? '');
  const [resolvingCatalog, setResolvingCatalog] = useState(false);
  const catalogConfirmation = useRef<object | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Full-screen camera first; review holds verification, settings and adding to the draft.
  const [mode, setMode] = useState<'camera' | 'review'>('camera');
  const insets = useSafeAreaInsets(),
    window = useWindowDimensions();
  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: mode === 'review' });
  }, [mode, navigation]);
  const [debugScan, setDebugScan] = useState(false);
  const [packSettings, setPackSettings] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [availableRelease, setAvailableRelease] = useState<string | null>(null);
  const [packMessage, setPackMessage] = useState('');
  const [packError, setPackError] = useState(false);
  const checkingRef = useRef(false);
  const [progress, setProgress] = useState<PackProgress | null>(null);
  const [packAction, setPackAction] = useState<'install' | 'rollback' | 'custom' | null>(null);
  const [failedPackAction, setFailedPackAction] = useState<
    'install' | 'rollback' | 'custom' | null
  >(null);
  async function refreshPacks() {
    const status = await scannerPacks.status();
    if (alive.current) {
      setPack(status.active);
      setPreviousPack(status.previous);
      setPendingRelease(status.pending?.releaseId ?? null);
    }
  }
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [cameraReady, setCameraReady] = useState(false);
  const [autoCapture, setAutoCapture] = useState(true);
  const [gateState, setGateState] = useState<'searching' | 'steady' | 'captured'>('searching');
  const steady = gateState === 'steady';
  const [capturing, setCapturing] = useState(false);
  const autoGate = useRef(createAutoCaptureGate());
  const autoAllowed = useRef(false);
  const captureLatest = useRef<() => void>(() => {});
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const focused = useIsFocused(),
    camera = useRef<CardCorpusCameraRef>(null),
    locked = useRef(false),
    alive = useRef(true);
  const outline = useRef<LiveCardOutlineRef>(null);
  const latest = useRef({ languages: languages.selected, debug: debugScan });
  latest.current = { languages: languages.selected, debug: debugScan };
  const runJob = useCallback(async (job: ScanJob, signal: AbortSignal) => {
    const { languages: selectedLanguages, debug } = latest.current;
    const analysisStart = Date.now();
    const { coreml } = await applyExecutionPreference();
    if (signal.aborted) throw new Error('Reconnaissance annulée');
    const result = await scannerPacks.withActive((active) =>
      recognizePhoto({
        photoUri: job.photo.uri,
        packRootUri: active.rootUri,
        languages: selectedLanguages,
        signal,
        debug,
        coreml,
      }),
    );
    return {
      result,
      debug: debug
        ? {
            captureMs: job.captureMs,
            analysisMs: Date.now() - analysisStart,
            cards: result.cards.length,
            engine: result.timings,
          }
        : undefined,
    };
  }, []);
  // Analysis pauses (and resumes the interrupted photo) off-screen, in the background or during
  // a pack change; the camera keeps capturing while photos wait.
  const queue = useScanQueue(
    runJob,
    !focused || !foreground || !pack || !languages.ready || !!packAction,
  );
  const queueFull = queue.pending >= MAX_PENDING_SCANS;
  const detectionAllowed = useRef(false);
  detectionAllowed.current =
    !!permission?.granted && focused && foreground && cameraReady && mode === 'camera';
  autoAllowed.current =
    detectionAllowed.current &&
    autoCapture &&
    !!pack &&
    languages.ready &&
    !settingsOpen &&
    !queueFull &&
    !packAction &&
    !resolvingCatalog;
  captureLatest.current = () => {
    void capture('camera');
  };
  const onDetection = useCallback((corners: PreviewQuad | null) => {
    outline.current?.update(detectionAllowed.current ? corners : null);
    if (!autoAllowed.current) {
      autoGate.current.reset();
      setGateState('searching');
      return;
    }
    // Observations continue during a capture so the gate sees the card leave before rearming.
    const state = autoGate.current.observe(corners, Date.now());
    setGateState(state === 'capture' ? 'captured' : state);
    if (state === 'capture' && !locked.current) captureLatest.current();
  }, []);
  useEffect(() => {
    autoGate.current.reset();
    setGateState('searching');
  }, [autoCapture, settingsOpen, focused, foreground, cameraReady, pack, languages.ready, mode]);
  useEffect(() => {
    if (mode !== 'camera') setCameraReady(false);
  }, [mode]);
  useEffect(() => {
    if (!detectionAllowed.current) outline.current?.clear();
  }, [permission?.granted, focused, foreground, cameraReady]);
  const generation = useRef(0);
  const sessionId = route.params?.sessionId;
  useEffect(() => {
    void refreshPacks().catch((e) => setError(e.message));
    void readScanDebug()
      .then((enabled) => alive.current && setDebugScan(enabled))
      .catch(() => undefined);
  }, []);
  function toggleScanDebug(enabled: boolean) {
    setDebugScan(enabled);
    void saveScanDebug(enabled).catch(() =>
      setError('Le mode debug n’a pas pu être mémorisé sur ce téléphone.'),
    );
  }
  const { restartActive } = queue;
  useEffect(() => {
    restartActive();
  }, [languages.selected, restartActive]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current++;
      if (sessionId) sessions.cancel(sessionId);
    };
  }, [sessionId, sessions]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        detectionAllowed.current = false;
        outline.current?.clear();
      }
      setForeground(state === 'active');
      setCameraReady(false);
      if (state === 'active') void getPermission().catch(() => undefined);
    });
    return () => listener.remove();
  }, [getPermission]);
  useEffect(() => {
    if (!focused) setCameraReady(false);
  }, [focused]);
  useEffect(() => {
    // Re-warm after a pack install, a language or execution-mode change, or memory reclamation.
    if (focused && pack && languages.ready && !settingsOpen)
      void warmScanner(languages.selected).catch(() => undefined);
  }, [focused, pack, languages.ready, languages.selected, settingsOpen]);
  async function capture(source: 'camera' | 'library') {
    if (locked.current) return;
    if (!languages.ready) {
      setError('Les préférences de langue sont en cours de chargement. Réessayez.');
      return;
    }
    if (!pack) {
      setError('Installez le pack de reconnaissance pour analyser cette photo.');
      return;
    }
    if (queue.pending >= MAX_PENDING_SCANS) {
      setError('Plusieurs photos sont déjà en analyse. Patientez un instant.');
      return;
    }
    locked.current = true;
    setCapturing(true);
    setError('');
    let captureMs: number | undefined;
    try {
      let value: AttachmentFile | undefined;
      if (source === 'camera') {
        const captureStart = Date.now();
        const image = await camera.current?.takePictureAsync();
        captureMs = Date.now() - captureStart;
        if (image)
          value = { uri: image.uri, name: `carte-${Date.now()}.jpg`, mimeType: 'image/jpeg' };
      } else {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 1,
          allowsEditing: false,
        });
        const image = result.canceled ? undefined : result.assets[0];
        if (image)
          value = {
            uri: image.uri,
            name: image.fileName ?? `carte-${Date.now()}.jpg`,
            mimeType: image.mimeType ?? 'image/jpeg',
          };
      }
      if (alive.current && value) queue.enqueue(value, captureMs);
    } catch {
      if (alive.current)
        setError('Impossible de récupérer la photo. Réessayez ou choisissez une image existante.');
    } finally {
      locked.current = false;
      if (alive.current) setCapturing(false);
    }
  }
  async function checkUpdates() {
    if (checkingRef.current || locked.current) return;
    checkingRef.current = true;
    setCheckingUpdates(true);
    setPackError(false);
    setPackMessage('Recherche de mises à jour…');
    setFailedPackAction(null);
    try {
      const update = await scannerUpdates.check();
      if (alive.current) {
        setAvailableRelease(update.updateAvailable ? update.releaseId : null);
        setPackMessage(
          update.updateAvailable
            ? `Version ${update.releaseId} disponible.`
            : `Le pack ${update.releaseId} est à jour.`,
        );
      }
    } catch (e) {
      if (alive.current) {
        setPackError(true);
        setPackMessage(scannerUpdateError(e));
      }
    } finally {
      checkingRef.current = false;
      if (alive.current) setCheckingUpdates(false);
    }
  }
  async function changePack(action: 'install' | 'rollback' | 'custom') {
    if (locked.current || checkingRef.current) return;
    locked.current = true;
    setBusy(true);
    setPackError(false);
    setPackMessage('');
    setPackAction(action);
    setFailedPackAction(null);
    setProgress(null);
    try {
      const progress = (p: PackProgress) => {
        if (alive.current) setProgress(p);
      };
      const installed =
        action === 'rollback'
          ? await scannerPacks.rollback()
          : action === 'custom'
            ? await scannerPacks.install(localPackSource(manifestUri.trim()), progress)
            : await scannerUpdates.install(progress);
      await refreshPacks();
      if (alive.current) {
        setAvailableRelease(null);
        setPackMessage(`Pack ${installed.manifest.id} prêt. Vous pouvez scanner hors ligne.`);
        setError('');
      }
    } catch (e) {
      if (alive.current) {
        setPackError(true);
        setFailedPackAction(action);
        setPackMessage(scannerUpdateError(e));
        void refreshPacks().catch(() => undefined);
      }
    } finally {
      locked.current = false;
      if (alive.current) {
        setBusy(false);
        setProgress(null);
        setPackAction(null);
      }
    }
  }
  async function confirmCards() {
    if (!sessionId || locked.current || !selected.length) return;
    const request = generation.current;
    const confirmation = {};
    catalogConfirmation.current = confirmation;
    let accepted = false;
    try {
      locked.current = true;
      setBusy(true);
      setResolvingCatalog(true);
      setError('');
      const canonical = await Promise.all(
        [...selected]
          .sort((a, b) => a - b)
          .map((index) => {
            const choice = choices[index];
            const job = queue.jobs.find((item) => item.id === jobOfCard(index));
            if (!choice || !job) throw new Error('Vérifiez les cartes sélectionnées.');
            return resolveScanSelection(
              confirmedSelection(
                job.photo,
                choice.card,
                choice.detected,
                languages.selected,
                choice.finish,
                choice.confirmedLanguage,
              ),
              catalog,
            );
          }),
      );
      if (!alive.current || request !== generation.current) return;
      if (!sessions.confirm(sessionId, canonical))
        throw new Error(
          'Le brouillon d’origine n’est plus disponible. Revenez au dossier et ouvrez à nouveau le scanner.',
        );
      accepted = true;
      navigation.goBack();
    } catch (e) {
      if (alive.current && request === generation.current)
        setError(e instanceof Error ? e.message : 'Confirmation impossible.');
    } finally {
      if (!accepted && catalogConfirmation.current === confirmation) {
        catalogConfirmation.current = null;
        locked.current = false;
        if (alive.current) {
          setBusy(false);
          setResolvingCatalog(false);
        }
      }
    }
  }
  const statusLabel = resolvingCatalog
    ? 'Vérification du catalogue…'
    : packAction
      ? 'Préparation du pack…'
      : capturing
        ? 'Capture de la photo…'
        : error
          ? error
          : queueFull
            ? 'Plusieurs photos en analyse · patientez'
            : !permission?.granted
              ? 'Caméra non autorisée'
              : !cameraReady
                ? 'Préparation de la caméra…'
                : !pack
                  ? 'Installez le pack pour la reconnaissance'
                  : settingsOpen
                    ? 'Réglages ouverts · capture automatique en pause'
                    : !autoCapture || !hasLiveCardDetection
                      ? 'Capture manuelle · cadrez la carte'
                      : gateState === 'captured'
                        ? 'Photo prise · présentez la carte suivante'
                        : steady
                          ? 'Carte cadrée · restez immobile'
                          : 'Recherche d’une carte · capture automatique';
  const StatusIcon = error
    ? AlertCircle
    : gateState === 'captured'
      ? CheckCircle2
      : steady
        ? Focus
        : ScanLine;
  const doneCards = queue.jobs.reduce((sum, job) => sum + (job.result?.cards.length ?? 0), 0);
  const destinationLabel =
    route.params?.destination === 'exchange'
      ? 'à l’échange'
      : route.params?.destination === 'deposit'
        ? 'au dépôt-vente'
        : 'au rachat';
  const frameWidth = Math.min(window.width * 0.78, window.height * 0.46 * (63 / 88));
  const bracket = { position: 'absolute' as const, width: 34, height: 34, borderColor: '#ffffff' };
  const showTapHint =
    !capturing && (gateState === 'captured' || !autoCapture || !hasLiveCardDetection);
  return (
    <View style={{ flex: 1 }}>
      <ScreenLayout>
        <PageHeading
          title="Scanner une carte"
          description={
            doneCards
              ? 'Continuez à photographier ; vérifiez et confirmez les cartes reconnues.'
              : 'Cadrez une carte. L’analyse se fait en arrière-plan : enchaînez les photos.'
          }
        />
        <Button onPress={() => setMode('camera')}>
          <Button.Label>Reprendre le scan</Button.Label>
        </Button>
        <Button variant="ghost" onPress={() => setSettingsOpen(!settingsOpen)}>
          <Button.Label>
            {settingsOpen ? 'Fermer les réglages' : 'Langues, moteur et pack'}
          </Button.Label>
        </Button>
        {(settingsOpen || !pack || !!packAction || !!failedPackAction) && (
          <View style={{ padding: 14, gap: 8, borderRadius: 12, backgroundColor: colors.surface }}>
            <Text style={{ color: colors.foreground, fontWeight: '600' }}>
              {pack
                ? `Pack hors ligne : ${pack.manifest.id}`
                : 'Installez un pack de reconnaissance'}
            </Text>
            <Text style={{ color: colors.muted }}>
              Les modèles, l’index et le catalogue restent sur cet appareil. Les références
              manquantes seront signalées.
            </Text>
            {pack && (
              <Text style={{ color: colors.muted }}>
                Catalogue {pack.manifest.catalogueVersion} · utilisable hors ligne
              </Text>
            )}
            {!!packMessage && (
              <Text
                accessibilityRole={packError ? 'alert' : undefined}
                style={{ color: colors.foreground }}
              >
                {packMessage}
                {packError && pack ? ' Le pack installé reste disponible hors ligne.' : ''}
              </Text>
            )}
            {pack && !packAction && (
              <Button
                variant="secondary"
                isDisabled={busy || checkingUpdates}
                onPress={() => void checkUpdates()}
              >
                <Button.Label>
                  {checkingUpdates ? 'Vérification…' : 'Rechercher une mise à jour'}
                </Button.Label>
              </Button>
            )}
            {pendingRelease && !packAction && (
              <Text style={{ color: colors.muted }}>
                Téléchargement de {pendingRelease} en attente. Les données déjà téléchargées seront
                réutilisées pour cette version.
              </Text>
            )}
            {packAction ? (
              <PackInstallProgress progress={progress} restoring={packAction === 'rollback'} />
            ) : failedPackAction ? (
              <Button
                isDisabled={busy || checkingUpdates}
                onPress={() => void changePack(failedPackAction)}
              >
                <Button.Label>
                  {failedPackAction === 'rollback'
                    ? 'Réessayer la restauration'
                    : 'Reprendre le téléchargement'}
                </Button.Label>
              </Button>
            ) : !pack || availableRelease || pendingRelease ? (
              <Button
                isDisabled={busy || checkingUpdates}
                onPress={() => void changePack('install')}
              >
                <Button.Label>
                  {pendingRelease && (!availableRelease || availableRelease === pendingRelease)
                    ? 'Reprendre le téléchargement'
                    : pack
                      ? 'Installer la mise à jour'
                      : 'Installer le pack hors ligne'}
                </Button.Label>
              </Button>
            ) : null}
            <Button variant="ghost" onPress={() => setPackSettings(!packSettings)}>
              <Button.Label>
                {packSettings ? 'Masquer les réglages avancés' : 'Réglages avancés du pack'}
              </Button.Label>
            </Button>
            {packSettings && !packAction && (
              <View style={{ gap: 8 }}>
                {pack && (
                  <Button
                    variant="secondary"
                    isDisabled={busy || checkingUpdates}
                    onPress={() => void changePack('install')}
                  >
                    <Button.Label>Réinstaller le pack depuis le serveur</Button.Label>
                  </Button>
                )}
                <TextInput
                  accessibilityLabel="Source personnalisée du pack"
                  value={manifestUri}
                  onChangeText={setManifestUri}
                  editable={!busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="Adresse du manifeste (facultatif)"
                  placeholderTextColor={colors.muted}
                  style={{
                    color: colors.foreground,
                    borderWidth: 1,
                    borderColor: colors.muted,
                    borderRadius: 8,
                    padding: 10,
                  }}
                />
                <Button
                  variant="secondary"
                  isDisabled={busy || checkingUpdates || !manifestUri.trim()}
                  onPress={() => void changePack('custom')}
                >
                  <Button.Label>Installer depuis cette source</Button.Label>
                </Button>
              </View>
            )}
            {previousPack && !packAction && (
              <Button
                variant="ghost"
                isDisabled={busy || checkingUpdates}
                onPress={() => void changePack('rollback')}
              >
                <Button.Label>Revenir au pack {previousPack.manifest.id}</Button.Label>
              </Button>
            )}
          </View>
        )}
        {!!sessionId && doneCards > 0 && (
          <View style={{ gap: 10 }}>
            <Button
              variant="secondary"
              isDisabled={busy || !available.length}
              onPress={() => setSelected(allSelected ? [] : available)}
            >
              <Button.Label>
                {allSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
              </Button.Label>
            </Button>
            <Text style={{ color: colors.muted }}>
              {selected.length} carte{selected.length > 1 ? 's' : ''} sélectionnée
              {selected.length > 1 ? 's' : ''}. Vérifiez les correspondances, les versions et les
              langues pour sélectionner les autres cartes.
            </Text>
          </View>
        )}
        {queue.jobs.length > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, color: colors.foreground, fontWeight: '600' }}>
              {queue.jobs.length} photo{queue.jobs.length > 1 ? 's' : ''}
              {queue.pending ? ` · ${queue.pending} en analyse` : ''}
            </Text>
            <Button variant="ghost" size="sm" isDisabled={busy} onPress={queue.clear}>
              <Button.Label>Tout effacer</Button.Label>
            </Button>
          </View>
        )}
        {[...queue.jobs].reverse().map((job) => (
          <View key={job.id} style={{ gap: 10 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 10,
                borderRadius: 14,
                backgroundColor: colors.surface,
              }}
            >
              <Image
                source={{ uri: job.photo.uri }}
                accessibilityLabel="Photo analysée"
                resizeMode="cover"
                style={{ width: 44, height: 60, borderRadius: 6, backgroundColor: colors.border }}
              />
              {job.status === 'running' && <ActivityIndicator color={colors.primary} />}
              <Text
                accessibilityRole={job.status === 'error' ? 'alert' : undefined}
                style={{ flex: 1, color: colors.foreground }}
              >
                {job.status === 'queued'
                  ? 'En attente d’analyse'
                  : job.status === 'running'
                    ? 'Reconnaissance en cours…'
                    : job.status === 'error'
                      ? job.error
                      : job.result?.cards.length
                        ? `${job.result.cards.length} carte${job.result.cards.length > 1 ? 's' : ''} reconnue${job.result.cards.length > 1 ? 's' : ''}`
                        : 'Aucune carte détectée · reprenez une photo nette, sans reflet'}
              </Text>
              {job.status === 'error' && (
                <Button
                  variant="ghost"
                  isIconOnly
                  accessibilityLabel="Relancer la reconnaissance"
                  onPress={() => queue.retry(job.id)}
                >
                  <RotateCcw size={20} color={colors.primary} />
                </Button>
              )}
              <Button
                variant="ghost"
                isIconOnly
                isDisabled={busy}
                accessibilityLabel="Retirer cette photo"
                onPress={() => queue.remove(job.id)}
              >
                <X size={20} color={colors.primary} />
              </Button>
            </View>
            {debugScan && job.debug && <ScanTimings report={job.debug} />}
            {job.result?.cards.map((detectedCard, cardIndex) => (
              <ScanResultCard
                key={cardKey(job.id, cardIndex)}
                result={detectedCard}
                photoUri={job.photo.uri}
                languages={languages.selected}
                canAdd={!!sessionId}
                busy={busy}
                index={cardKey(job.id, cardIndex)}
                selected={selected.includes(cardKey(job.id, cardIndex))}
                onToggle={toggleSelection}
                onChoice={onChoice}
              />
            ))}
          </View>
        ))}
        {!!sessionId && doneCards > 0 && (
          <Button isDisabled={busy || !selected.length} onPress={() => void confirmCards()}>
            <Button.Label>
              {busy
                ? 'Ajout en cours…'
                : `Ajouter ${selected.length} carte${selected.length > 1 ? 's' : ''} ${destinationLabel}`}
            </Button.Label>
          </Button>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button
            variant="ghost"
            isDisabled={busy || capturing || queueFull || !languages.ready}
            onPress={() => void capture('library')}
            isIconOnly
            accessibilityLabel="Importer une photo"
          >
            <ImagePlus size={22} color={colors.primary} />
          </Button>
        </View>
        {!sessionId && (
          <Text style={{ color: colors.muted }}>
            Pour ajouter une carte à un dossier, ouvrez le scanner depuis un rachat ou un
            dépôt-vente.
          </Text>
        )}
        {!!error && (
          <Text accessibilityRole="alert" style={{ color: colors.foreground }}>
            {error}
          </Text>
        )}
        {settingsOpen && (
          <>
            <ScannerLanguageSettings
              selected={languages.selected}
              disabled={!languages.ready || busy}
              onToggle={languages.toggle}
            />
            <ScannerExecutionSettings />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: colors.foreground, fontWeight: '600' }}>Scan debug</Text>
                <Text style={{ color: colors.muted }}>
                  Affiche la durée de chaque étape après le scan. Désactivé, le scan reste normal.
                </Text>
              </View>
              <Switch
                accessibilityLabel="Afficher les durées du scan"
                value={debugScan}
                disabled={busy}
                onValueChange={toggleScanDebug}
              />
            </View>
          </>
        )}
        {!!languages.error && (
          <Text accessibilityRole="alert" style={{ color: colors.foreground }}>
            {languages.error}
          </Text>
        )}
      </ScreenLayout>
      {mode === 'camera' && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }]}>
          {permission?.granted && focused && foreground && (
            <CardCorpusCameraView
              ref={camera}
              style={StyleSheet.absoluteFill}
              active={focused && foreground}
              detectionEnabled={cameraReady}
              onDetection={onDetection}
              onCameraReady={() => setCameraReady(true)}
              onCameraError={() => {
                detectionAllowed.current = false;
                outline.current?.clear();
                setCameraReady(false);
                setError('La caméra est indisponible. Choisissez une photo existante.');
              }}
            />
          )}
          <LiveCardOutline ref={outline} />
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Toucher pour scanner une carte"
            disabled={busy || capturing || queueFull || !pack || !languages.ready || !cameraReady}
            onPress={() => void capture('camera')}
          />
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
          >
            <View style={{ width: frameWidth, height: frameWidth * (88 / 63) }}>
              <View
                style={[
                  bracket,
                  {
                    top: 0,
                    left: 0,
                    borderTopWidth: 4,
                    borderLeftWidth: 4,
                    borderTopLeftRadius: 18,
                  },
                ]}
              />
              <View
                style={[
                  bracket,
                  {
                    top: 0,
                    right: 0,
                    borderTopWidth: 4,
                    borderRightWidth: 4,
                    borderTopRightRadius: 18,
                  },
                ]}
              />
              <View
                style={[
                  bracket,
                  {
                    bottom: 0,
                    left: 0,
                    borderBottomWidth: 4,
                    borderLeftWidth: 4,
                    borderBottomLeftRadius: 18,
                  },
                ]}
              />
              <View
                style={[
                  bracket,
                  {
                    bottom: 0,
                    right: 0,
                    borderBottomWidth: 4,
                    borderRightWidth: 4,
                    borderBottomRightRadius: 18,
                  },
                ]}
              />
              {showTapHint && !!pack && !!permission?.granted && (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  <Hand size={30} color="#ffffff" />
                  <Text
                    style={{
                      color: '#ffffff',
                      fontSize: 17,
                      fontWeight: '600',
                      textAlign: 'center',
                    }}
                  >
                    {gateState === 'captured'
                      ? 'Touchez pour scanner\nune autre carte'
                      : 'Touchez pour scanner'}
                  </Text>
                </View>
              )}
              {capturing && (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <ActivityIndicator color="#ffffff" size="large" />
                </View>
              )}
            </View>
          </View>
          <View
            style={{
              position: 'absolute',
              top: insets.top + 8,
              left: 16,
              right: 16,
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Langues, moteur et pack"
              onPress={() => {
                setSettingsOpen(true);
                setMode('review');
              }}
              style={roundButton}
            >
              <Settings size={20} color="#ffffff" />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fermer le scanner"
              onPress={() => navigation.goBack()}
              style={roundButton}
            >
              <X size={20} color="#ffffff" />
            </Pressable>
          </View>
          {(!permission?.granted || !pack) && (
            <View
              style={{
                position: 'absolute',
                left: 32,
                right: 32,
                top: window.height * 0.3,
                padding: 18,
                gap: 12,
                borderRadius: 18,
                backgroundColor: 'rgba(0,0,0,0.75)',
              }}
            >
              <Text style={{ color: '#ffffff', fontSize: 16, textAlign: 'center' }}>
                {!pack
                  ? 'Installez le pack de reconnaissance pour scanner hors ligne.'
                  : 'Autorisez la caméra ou importez une photo existante.'}
              </Text>
              <Button
                onPress={() => {
                  if (!pack) {
                    setSettingsOpen(true);
                    setMode('review');
                    return;
                  }
                  setError('');
                  void (
                    permission?.canAskAgain === false ? Linking.openSettings() : requestPermission()
                  ).catch(() => setError('Impossible d’ouvrir les autorisations caméra.'));
                }}
              >
                <Button.Label>
                  {!pack
                    ? 'Installer le pack'
                    : permission?.canAskAgain === false
                      ? 'Ouvrir les réglages caméra'
                      : 'Autoriser la caméra'}
                </Button.Label>
              </Button>
            </View>
          )}
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              gap: 12,
              paddingBottom: insets.bottom + 8,
            }}
          >
            <View style={{ alignItems: 'center', paddingHorizontal: 16 }}>
              <View
                accessibilityLiveRegion="polite"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 999,
                  backgroundColor: 'rgba(0,0,0,0.55)',
                }}
              >
                <StatusIcon size={16} color="#ffffff" />
                <Text numberOfLines={2} style={{ color: '#ffffff', fontSize: 13 }}>
                  {statusLabel}
                </Text>
              </View>
            </View>
            <ScanCarousel
              jobs={queue.jobs}
              onOpen={() => setMode('review')}
              onRetry={queue.retry}
              onRemove={queue.remove}
            />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 24,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Importer une photo"
                disabled={busy || capturing || queueFull || !languages.ready}
                onPress={() => void capture('library')}
                style={roundButton}
              >
                <ImagePlus size={24} color="#ffffff" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setMode('review')}
                disabled={!queue.jobs.length}
                style={{
                  paddingHorizontal: 32,
                  paddingVertical: 14,
                  borderRadius: 999,
                  backgroundColor: queue.jobs.length ? '#ffffff' : 'rgba(255,255,255,0.4)',
                }}
              >
                <Text style={{ color: '#000000', fontSize: 17, fontWeight: '600' }}>
                  {doneCards ? `Continuer · ${doneCards}` : 'Continuer'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel="Capture automatique lorsque la carte est stable"
                accessibilityState={{ checked: autoCapture && hasLiveCardDetection }}
                disabled={!hasLiveCardDetection}
                onPress={() => setAutoCapture(!autoCapture)}
                style={[
                  roundButton,
                  { width: undefined, paddingHorizontal: 12, flexDirection: 'row', gap: 6 },
                ]}
              >
                <Focus
                  size={18}
                  color={autoCapture && hasLiveCardDetection ? '#ffd166' : '#ffffff'}
                />
                <Text style={{ color: '#ffffff', fontWeight: '600' }}>
                  {autoCapture && hasLiveCardDetection ? 'Auto' : 'Manuel'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}
const roundButton = {
  height: 44,
  width: 44,
  borderRadius: 22,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
  backgroundColor: 'rgba(0,0,0,0.45)',
};
