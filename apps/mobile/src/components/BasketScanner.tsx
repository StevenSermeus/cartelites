import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Item } from '../data/apiRepository';
import { scanLabel } from '../data/cardLabels';
import { publicIdFromScan, formatLabelPrice } from '../../../../packages/domain/src/cardLabels';
import { useTheme, type ThemeColors } from '../theme/ThemeProvider';
import { MotionModal as Modal } from './MotionModal';

export type ScanResult = 'added' | 'blocked';
type Status = { tone: 'ok' | 'error' | 'info'; text: string } | null;

/** Caisse: a Bluetooth 2D scanner types the label URL then Enter; the camera reads the same QR. */
export function BasketScanner({ basketIds, disabled = false, onAdd }: { basketIds: readonly string[]; disabled?: boolean; onAdd: (item: Item) => ScanResult }) {
  const { colors, dark } = useTheme();
  const styles = createStyles(colors);
  const [code, setCode] = useState(''), [status, setStatus] = useState<Status>(null), [camera, setCamera] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const basket = useRef(new Set(basketIds)), pending = useRef(new Set<string>()), lastRead = useRef({ text: '', at: 0 });
  basket.current = new Set(basketIds);

  async function handle(text: string) {
    const publicId = publicIdFromScan(text);
    if (!publicId) return setStatus({ tone: 'error', text: 'Code non reconnu : scannez le QR d’une étiquette de la boutique.' });
    if (pending.current.has(publicId)) return;
    pending.current.add(publicId);
    try {
      const { item, available } = await scanLabel(publicId);
      if (basket.current.has(item._id)) return setStatus({ tone: 'info', text: `« ${item.name} » est déjà dans le panier.` });
      if (!available) return setStatus({ tone: 'error', text: item.status === 'sold' ? `« ${item.name} » est déjà vendue.` : `« ${item.name} » n’est pas disponible à la vente.` });
      if (onAdd(item) === 'blocked') return setStatus({ tone: 'error', text: 'Une vente est en cours d’enregistrement : le panier ne peut pas changer.' });
      basket.current.add(item._id);
      setStatus({ tone: 'ok', text: `« ${item.name} » ajoutée au panier · ${item.askingPriceCents === undefined ? 'prix à définir' : formatLabelPrice(item.askingPriceCents)}` });
    } catch (error) {
      setStatus({ tone: 'error', text: error instanceof Error ? error.message : 'Lecture impossible.' });
    } finally {
      pending.current.delete(publicId);
    }
  }
  async function openCamera() {
    const granted = permission?.granted || (await requestPermission()).granted;
    if (!granted) return setStatus({ tone: 'error', text: 'Autorisez la caméra dans les réglages pour scanner les étiquettes.' });
    setCamera(true);
  }
  const tone = status?.tone === 'error' ? colors.danger : status?.tone === 'ok' ? colors.success : colors.text;
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <TextInput accessibilityLabel="Scanner ou saisir le lien d’une étiquette" placeholder="Scannez le QR d’une étiquette" placeholderTextColor={colors.placeholder}
          value={code} editable={!disabled} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} returnKeyType="done" blurOnSubmit={false}
          keyboardAppearance={dark ? 'dark' : 'light'} style={styles.input}
          onSubmitEditing={() => { const value = code; setCode(''); void handle(value); }} />
        <Pressable accessibilityRole="button" disabled={disabled} onPress={() => void openCamera()} style={[styles.button, disabled && { opacity: 0.45 }]}>
          <Text style={styles.buttonText}>Caméra</Text>
        </Pressable>
      </View>
      <Text accessibilityLiveRegion="polite" style={[styles.status, { color: tone }]}>{status?.text ?? ''}</Text>
      {camera && (
        <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setCamera(false)}>
          <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
            <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                // The camera reports the same code many times per second.
                const now = Date.now();
                if (data === lastRead.current.text && now - lastRead.current.at < 2500) return;
                lastRead.current = { text: data, at: now };
                setCamera(false);
                void handle(data);
              }} />
            <Text style={styles.cameraHint}>Cadrez le QR de l’étiquette : l’exemplaire est ajouté au panier dès sa lecture.</Text>
            <Pressable accessibilityRole="button" onPress={() => setCamera(false)} style={[styles.button, { margin: 16 }]}>
              <Text style={styles.buttonText}>Fermer</Text>
            </Pressable>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { gap: 4, marginBottom: 12 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { flex: 1, minHeight: 46, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, color: colors.text, backgroundColor: colors.surface, fontSize: 15 },
  button: { minHeight: 46, borderRadius: 10, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  buttonText: { color: colors.onPrimary, fontWeight: '700' },
  status: { minHeight: 20, fontWeight: '600' },
  cameraHint: { color: '#fff', textAlign: 'center', padding: 16 },
});
