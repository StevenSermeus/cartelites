import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Camera, ImagePlus, ScanLine, Focus, CheckCircle2, AlertCircle } from 'lucide-react-native';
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

export function CardScannerPage({
  route,
  navigation,
}: NativeStackScreenProps<RootStack, 'CardScanner'>) {
  const colors = usePalette(),
    sessions = useScannerSessions(),
    languages = useScannerLanguages();
  const [result, setResult] = useState<Awaited<ReturnType<typeof recognizePhoto>> | null>(null);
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
  const [photo, setPhoto] = useState<AttachmentFile | null>(null);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [cameraReady, setCameraReady] = useState(false);
  const [autoCapture, setAutoCapture] = useState(true);
  const [steady, setSteady] = useState(false);
  const [scanStage, setScanStage] = useState<'idle' | 'capture' | 'analysis'>('idle');
  const autoGate = useRef(createAutoCaptureGate());
  const autoAllowed = useRef(false);
  const captureLatest = useRef<() => void>(() => {});
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const focused = useIsFocused(),
    camera = useRef<CardCorpusCameraRef>(null),
    locked = useRef(false),
    alive = useRef(true);
  const outline = useRef<LiveCardOutlineRef>(null);
  const detectionAllowed = useRef(false);
  detectionAllowed.current =
    !!permission?.granted && focused && foreground && cameraReady && !busy && !photo;
  autoAllowed.current =
    detectionAllowed.current && autoCapture && !!pack && languages.ready && !settingsOpen && !error;
  captureLatest.current = () => {
    void capture('camera');
  };
  const onDetection = useCallback((corners: PreviewQuad | null) => {
    outline.current?.update(detectionAllowed.current ? corners : null);
    if (!autoAllowed.current || !detectionAllowed.current || locked.current) {
      autoGate.current.reset();
      setSteady(false);
      return;
    }
    const state = autoGate.current.observe(corners, Date.now());
    setSteady(state === 'steady');
    if (state === 'capture') {
      autoAllowed.current = false;
      captureLatest.current();
    }
  }, []);
  useEffect(() => {
    autoGate.current.reset();
    setSteady(false);
  }, [
    autoCapture,
    settingsOpen,
    focused,
    foreground,
    cameraReady,
    busy,
    photo,
    pack,
    languages.ready,
    error,
  ]);
  useEffect(() => {
    if (!detectionAllowed.current) outline.current?.clear();
  }, [permission?.granted, focused, foreground, cameraReady, busy, photo]);
  const generation = useRef(0);
  const activeScan = useRef<AbortController | null>(null);
  const sessionId = route.params?.sessionId;
  useEffect(() => {
    void refreshPacks().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    activeScan.current?.abort();
    generation.current++;
    setResult(null);
  }, [languages.selected]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      activeScan.current?.abort();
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
      if (state !== 'active' && activeScan.current) {
        activeScan.current.abort();
        generation.current++;
      }
      if (state === 'active') void getPermission().catch(() => undefined);
    });
    return () => listener.remove();
  }, [getPermission]);
  useEffect(() => {
    if (!focused) {
      activeScan.current?.abort();
      generation.current++;
      setCameraReady(false);
    }
  }, [focused]);
  async function capture(source: 'camera' | 'library') {
    if (locked.current) return;
    locked.current = true;
    detectionAllowed.current = false;
    outline.current?.clear();
    setBusy(true);
    setScanStage('capture');
    setError('');
    const request = ++generation.current;
    try {
      let value: AttachmentFile | undefined;
      if (source === 'camera') {
        const image = await camera.current?.takePictureAsync();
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
      if (alive.current && request === generation.current && value) {
        setPhoto(value);
        setResult(null);
        locked.current = false;
        await scan(value);
      }
    } catch {
      if (alive.current)
        setError('Impossible de récupérer la photo. Réessayez ou choisissez une image existante.');
    } finally {
      locked.current = false;
      if (alive.current) {
        setBusy(false);
        setScanStage('idle');
      }
    }
  }
  async function scan(input = photo) {
    if (!input || locked.current) return;
    if (!languages.ready) {
      setError('Les préférences de langue sont en cours de chargement. Réessayez.');
      return;
    }
    if (!pack) {
      setError('Installez le pack de reconnaissance pour analyser cette photo.');
      return;
    }
    locked.current = true;
    setBusy(true);
    setError('');
    setResult(null);
    setScanStage('analysis');
    const request = ++generation.current;
    const controller = new AbortController();
    activeScan.current = controller;
    try {
      await applyExecutionPreference();
      if (controller.signal.aborted) return;
      const output = await scannerPacks.withActive((active) =>
        recognizePhoto({
          photoUri: input.uri,
          packRootUri: active.rootUri,
          languages: languages.selected,
          signal: controller.signal,
        }),
      );
      if (alive.current && request === generation.current) {
        setResult(output);
        if (!output.cards.length)
          setError('Aucune carte détectée. Reprenez une photo nette, sans reflet.');
      }
    } catch (e) {
      if (alive.current && request === generation.current)
        setError(e instanceof Error ? e.message : 'La reconnaissance a échoué.');
    } finally {
      if (activeScan.current === controller) activeScan.current = null;
      locked.current = false;
      if (alive.current) {
        setBusy(false);
        setScanStage('idle');
      }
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
    setResult(null);
    generation.current++;
    try {
      const progress = (p: PackProgress) => {
        if (alive.current) setProgress(p);
      };
      const installed =
        action === 'rollback'
          ? await scannerPacks.rollback()
          : action === 'custom'
            ? await scannerPacks.install(manifestUri.trim(), progress)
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
    if (!photo || !sessionId || locked.current || !selected.length) return;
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
            if (!choice) throw new Error('Vérifiez les cartes sélectionnées.');
            return resolveScanSelection(
              confirmedSelection(
                photo,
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
      : scanStage === 'capture'
        ? 'Capture de la photo…'
        : scanStage === 'analysis'
          ? 'Reconnaissance en cours…'
          : error
            ? error
            : result?.cards.length
              ? 'Analyse terminée · vérifiez la carte'
              : photo
                ? 'Photo prête · relancez l’analyse si nécessaire'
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
                          : steady
                            ? 'Carte cadrée · restez immobile'
                            : 'Recherche d’une carte · capture automatique';
  const StatusIcon = error
    ? AlertCircle
    : result?.cards.length
      ? CheckCircle2
      : steady
        ? Focus
        : photo
          ? Camera
          : ScanLine;
  return (
    <ScreenLayout>
      <PageHeading
        title="Scanner une carte"
        description={
          result?.cards.length
            ? 'Comparez la carte, puis confirmez sa version.'
            : 'Cadrez une carte. L’analyse démarre après la photo.'
        }
      />
      <Button variant="ghost" onPress={() => setSettingsOpen(!settingsOpen)}>
        <Button.Label>
          {settingsOpen ? 'Fermer les réglages' : 'Langues, moteur et pack'}
        </Button.Label>
      </Button>
      {(settingsOpen || !pack || !!packAction || !!failedPackAction) && (
        <View style={{ padding: 14, gap: 8, borderRadius: 12, backgroundColor: colors.surface }}>
          <Text style={{ color: colors.foreground, fontWeight: '600' }}>
            {pack ? `Pack hors ligne : ${pack.manifest.id}` : 'Installez un pack de reconnaissance'}
          </Text>
          <Text style={{ color: colors.muted }}>
            Les modèles, l’index et le catalogue restent sur cet appareil. Les références manquantes
            seront signalées.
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
            <Button isDisabled={busy || checkingUpdates} onPress={() => void changePack('install')}>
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
      {(!result?.cards.length || busy || !!error) && (
        <View
          accessibilityLiveRegion="polite"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            padding: 12,
            borderRadius: 14,
            backgroundColor: colors.surface,
          }}
        >
          {busy ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <StatusIcon size={22} color={colors.primary} />
          )}
          <Text style={{ flex: 1, color: colors.foreground }}>{statusLabel}</Text>
        </View>
      )}
      {!photo && hasLiveCardDetection && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <Text style={{ flex: 1, color: colors.foreground }}>Capture automatique</Text>
          <Switch
            accessibilityLabel="Capture automatique lorsque la carte est stable"
            value={autoCapture}
            disabled={busy}
            onValueChange={setAutoCapture}
          />
        </View>
      )}
      {result?.cards.length ? null : photo ? (
        <Image
          source={{ uri: photo.uri }}
          accessibilityLabel="Photo de la carte à vérifier"
          resizeMode="contain"
          style={{ height: 360, borderRadius: 16, backgroundColor: colors.surface }}
        />
      ) : permission?.granted && focused && foreground ? (
        <View style={{ height: 360, borderRadius: 16, overflow: 'hidden' }}>
          <CardCorpusCameraView
            ref={camera}
            style={{ flex: 1 }}
            active={focused && foreground}
            detectionEnabled={cameraReady && !busy}
            onDetection={onDetection}
            onCameraReady={() => setCameraReady(true)}
            onCameraError={() => {
              detectionAllowed.current = false;
              outline.current?.clear();
              setCameraReady(false);
              setError('La caméra est indisponible. Choisissez une photo existante.');
            }}
          />
          <LiveCardOutline ref={outline} />
        </View>
      ) : (
        <Text style={{ color: colors.muted }}>
          Autorisez la caméra ou choisissez une photo existante.
        </Text>
      )}
      {!hasLiveCardDetection && !photo && (
        <Text style={{ color: colors.muted }}>
          Le contour en direct nécessite une mise à jour de l’application. La prise de photo reste
          disponible.
        </Text>
      )}
      {!permission?.granted && !photo && (
        <Button
          variant="secondary"
          onPress={() => {
            setError('');
            void (
              permission?.canAskAgain === false ? Linking.openSettings() : requestPermission()
            ).catch(() => setError('Impossible d’ouvrir les autorisations caméra.'));
          }}
        >
          <Button.Label>
            {permission?.canAskAgain === false
              ? 'Ouvrir les réglages caméra'
              : 'Autoriser la caméra'}
          </Button.Label>
        </Button>
      )}
      {!photo && (
        <Button
          isDisabled={busy || !languages.ready || !cameraReady || !focused || !foreground}
          onPress={() => void capture('camera')}
        >
          <Button.Label>
            {scanStage === 'capture' ? 'Capture…' : 'Prendre la photo maintenant'}
          </Button.Label>
        </Button>
      )}
      {!!sessionId && !!result?.cards.length && (
        <View style={{ gap: 10 }}>
          <Button
            variant="secondary"
            isDisabled={busy || !available.length}
            onPress={() => setSelected(allSelected ? [] : available)}
          >
            <Button.Label>{allSelected ? 'Tout désélectionner' : 'Tout sélectionner'}</Button.Label>
          </Button>
          <Text style={{ color: colors.muted }}>
            {selected.length} carte{selected.length > 1 ? 's' : ''} sélectionnée
            {selected.length > 1 ? 's' : ''}. Vérifiez les correspondances, les versions et les
            langues pour sélectionner les autres cartes.
          </Text>
        </View>
      )}
      {result?.cards.map((detectedCard, cardIndex) => (
        <ScanResultCard
          key={`${generation.current}-${cardIndex}`}
          result={detectedCard}
          photoUri={photo!.uri}
          languages={languages.selected}
          canAdd={!!sessionId}
          busy={busy}
          index={cardIndex}
          selected={selected.includes(cardIndex)}
          onToggle={toggleSelection}
          onChoice={onChoice}
        />
      ))}
      {!!sessionId && !!result?.cards.length && (
        <Button isDisabled={busy || !selected.length} onPress={() => void confirmCards()}>
          <Button.Label>
            {busy
              ? 'Ajout en cours…'
              : `Ajouter ${selected.length} carte${selected.length > 1 ? 's' : ''} ${route.params?.destination === 'exchange' ? 'à l’échange' : route.params?.destination === 'deposit' ? 'au dépôt-vente' : 'au rachat'}`}
          </Button.Label>
        </Button>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button
          variant="ghost"
          isDisabled={busy || !languages.ready}
          onPress={() => void capture('library')}
          isIconOnly
          accessibilityLabel="Importer une photo"
        >
          <ImagePlus size={22} color={colors.primary} />
        </Button>
        {photo && (
          <Button
            variant="ghost"
            isDisabled={busy}
            isIconOnly
            accessibilityLabel="Reprendre la photo"
            onPress={() => {
              generation.current++;
              setResult(null);
              setPhoto(null);
              setCameraReady(false);
              setError('');
            }}
          >
            <Camera size={22} color={colors.primary} />
          </Button>
        )}
        {photo && !result?.cards.length && (
          <Button isDisabled={busy || !pack || !languages.ready} onPress={() => void scan()}>
            <Button.Label>{busy ? 'Traitement…' : 'Relancer la reconnaissance'}</Button.Label>
          </Button>
        )}
      </View>
      {!sessionId && (
        <Text style={{ color: colors.muted }}>
          Pour ajouter une carte à un dossier, ouvrez le scanner depuis un rachat ou un dépôt-vente.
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
        </>
      )}
      {!!languages.error && (
        <Text accessibilityRole="alert" style={{ color: colors.foreground }}>
          {languages.error}
        </Text>
      )}
    </ScreenLayout>
  );
}
