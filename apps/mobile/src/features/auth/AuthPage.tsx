import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  Text,
  View,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from 'heroui-native/button';
import { Input } from 'heroui-native/input';
import { useAuth } from '../../providers/AuthProvider';
import { usePalette } from '../../theme/usePalette';
import { requestPasswordReset, instanceFetch } from '../../auth/session';

type Mode = 'login' | 'register' | 'forgot' | 'reset';
export function AuthPage() {
  const auth = useAuth(),
    colors = usePalette();
  const [url, setUrl] = useState(auth.instance ?? process.env.EXPO_PUBLIC_API_URL ?? ''),
    [editingInstance, setEditingInstance] = useState(!auth.instance);
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState(''),
    [mode, setMode] = useState<Mode>('login'),
    [token, setToken] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  useEffect(() => {
    const accept = (url: string | null | undefined) => {
      if (!url) return;
      try {
        const parsed = new URL(url);
        const reset = parsed.searchParams.get('reset');
        if (reset) {
          setToken(reset);
          setMode('reset');
        }
      } catch {}
    };
    void Linking.getInitialURL().then(accept);
    const sub = Linking.addEventListener('url', (event) => accept(event.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (auth.instance) setUrl(auth.instance);
  }, [auth.instance]);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (editingInstance || !auth.instance) {
        await auth.configure(url);
        setEditingInstance(false);
      } else if (mode === 'forgot') {
        await requestPasswordReset(email);
        setMessage('Si ce compte existe, un lien lui sera envoyé.');
      } else if (mode === 'reset') {
        if (password.length < 12 || password !== confirm)
          throw new Error(
            'Les mots de passe doivent correspondre et contenir au moins 12 caractères.',
          );
        const response = await instanceFetch('/auth/password-reset/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, password }),
        });
        if (!response.ok)
          throw new Error('Le lien a expiré ou la réinitialisation est indisponible.');
        setMode('login');
        setToken('');
        setPassword('');
        setConfirm('');
        setMessage('Mot de passe remplacé. Connectez-vous.');
      } else {
        if (!email.trim() || password.length < 12)
          throw new Error('Saisissez votre e-mail et un mot de passe de 12 caractères minimum.');
        await auth.login(email, password, mode === 'register' && auth.signup);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Action impossible.');
    } finally {
      setBusy(false);
    }
  };
  const label = busy
    ? 'Un instant…'
    : editingInstance
      ? 'Connecter cette boutique'
      : mode === 'forgot'
        ? 'Envoyer le lien'
        : mode === 'reset'
          ? 'Enregistrer le mot de passe'
          : mode === 'register'
            ? 'Créer mon compte'
            : 'Se connecter';
  const secondary = mode === 'login' ? 'Mot de passe oublié' : 'Revenir à la connexion';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.container}>
          <Text style={[styles.brand, { color: colors.foreground }]}>Cartélites</Text>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
            {editingInstance
              ? 'Votre boutique'
              : mode === 'forgot'
                ? 'Retrouver votre accès'
                : mode === 'reset'
                  ? 'Nouveau mot de passe'
                  : mode === 'register'
                    ? 'Créer un compte'
                    : 'Bienvenue'}
          </Text>
          <Text style={{ color: colors.muted, lineHeight: 23 }}>
            {editingInstance ? 'Indiquez l’adresse de l’API de votre boutique.' : auth.instance}
          </Text>
          <View style={styles.form}>
            {editingInstance ? (
              <Input
                accessibilityLabel="Adresse de l’API"
                placeholder="https://api.votre-boutique.fr"
                value={url}
                onChangeText={setUrl}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
              />
            ) : (
              <>
                {mode !== 'reset' && (
                  <Input
                    accessibilityLabel="Adresse e-mail"
                    placeholder="Adresse e-mail"
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                  />
                )}
                {mode !== 'forgot' && (
                  <Input
                    accessibilityLabel="Mot de passe"
                    placeholder="Mot de passe (12 caractères minimum)"
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  />
                )}
                {mode === 'reset' && (
                  <Input
                    accessibilityLabel="Confirmer le mot de passe"
                    placeholder="Confirmer le mot de passe"
                    value={confirm}
                    onChangeText={setConfirm}
                    secureTextEntry
                  />
                )}
              </>
            )}
            {(error || auth.error) && (
              <Text accessibilityRole="alert" style={{ color: '#b42318' }}>
                {error || auth.error}
              </Text>
            )}
            {message && (
              <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground }}>
                {message}
              </Text>
            )}
            <Button isDisabled={busy} onPress={() => void run()}>
              <Button.Label>{label}</Button.Label>
            </Button>
            {!editingInstance && (
              <Button
                variant="ghost"
                onPress={() => {
                  setMode(mode === 'login' ? 'forgot' : 'login');
                  setError('');
                  setMessage('');
                }}
              >
                <Button.Label>{secondary}</Button.Label>
              </Button>
            )}
            {!editingInstance && auth.signup && mode === 'login' && (
              <Button variant="secondary" onPress={() => setMode('register')}>
                <Button.Label>{'Créer un compte'}</Button.Label>
              </Button>
            )}
            {!editingInstance && (
              <Button
                variant="ghost"
                onPress={() => {
                  setEditingInstance(true);
                  setError('');
                }}
              >
                <Button.Label>{'Changer de boutique'}</Button.Label>
              </Button>
            )}
            {auth.error && (
              <Button variant="secondary" onPress={() => void auth.verify()}>
                <Button.Label>{'Réessayer la connexion'}</Button.Label>
              </Button>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 28,
    gap: 20,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  brand: { fontSize: 20, fontWeight: '700' },
  title: { fontSize: 32, fontWeight: '700', letterSpacing: -1 },
  form: { gap: 16 },
});
