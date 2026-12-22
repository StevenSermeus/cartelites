import { useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import type { ExecutionMode } from '../../../modules/cardcorpus-runtime';
import { usePalette } from '../../theme/usePalette';
import { readExecutionMode, saveExecutionMode } from './executionPreferences';

export function ScannerExecutionSettings() {
  const colors = usePalette();
  const [mode, setMode] = useState<ExecutionMode>('cpu');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void readExecutionMode().then(value => { if (active) setMode(value); })
      .catch(() => { if (active) setError('Réglage indisponible.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  async function select(value: ExecutionMode) {
    if (busy) return;
    setBusy(true); setError('');
    try { await saveExecutionMode(value); setMode(value); }
    catch { setError('Le réglage n’a pas pu être enregistré.'); }
    finally { setBusy(false); }
  }
  const choices: { value: ExecutionMode; title: string; detail: string }[] = [
    { value: 'cpu', title: 'CPU · recommandé', detail: 'Utilise le processeur du téléphone.' },
    { value: 'accelerated', title: Platform.OS === 'ios' ? 'Core ML · Neural Engine' : 'Accélération GPU / NPU', detail: Platform.OS === 'ios'
      ? 'Utilise les modèles Core ML du pack (CPU, GPU ou Neural Engine). Sans eux, ou en cas d’erreur, le modèle concerné reste sur le CPU.'
      : 'Android NNAPI utilise les accélérateurs compatibles du téléphone.' },
    { value: 'auto', title: 'Automatique', detail: 'Utilise actuellement le CPU, tant qu’un gain fiable n’est pas validé pour cet appareil.' },
  ];
  return <View style={{ gap: 12, paddingVertical: 16 }}>
    <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 22, fontWeight: '600' }}>Reconnaissance des cartes</Text>
    <Text style={{ color: colors.muted }}>Moteur utilisé au prochain scan. Ce choix est mémorisé sur ce téléphone.</Text>
    {choices.map(choice => <Pressable key={choice.value} accessibilityRole="radio"
      accessibilityState={{ checked: mode === choice.value, disabled: busy }} disabled={busy}
      onPress={() => void select(choice.value)}
      style={{ padding: 16, gap: 6, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <Text style={{ color: colors.foreground, fontWeight: '600' }}>{mode === choice.value ? '✓ ' : ''}{choice.title}</Text>
      <Text style={{ color: colors.muted }}>{choice.detail}</Text>
    </Pressable>)}
    <Text style={{ color: colors.muted }}>L’accélération peut être plus lente selon le modèle et le téléphone. Le système peut revenir au CPU ; le choix exclusif du GPU ou du NPU n’est pas disponible.</Text>
    {!!error && <Text accessibilityRole="alert" style={{ color: colors.foreground }}>{error}</Text>}
  </View>;
}
