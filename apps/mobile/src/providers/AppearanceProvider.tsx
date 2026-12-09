import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Appearance, StatusBar, useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Uniwind } from 'uniwind';
type Preference = 'system' | 'light' | 'dark';
const Context = createContext<{
  preference: Preference;
  busy: boolean;
  error: string;
  select: (value: Preference) => Promise<void>;
} | null>(null);
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const [preference, setPreference] = useState<Preference>('system'),
    [busy, setBusy] = useState(true),
    [error, setError] = useState('');
  const apply = useCallback((value: Preference) => {
    setPreference(value);
    Appearance.setColorScheme(value === 'system' ? 'unspecified' : value);
    Uniwind.setTheme(value);
  }, []);
  useEffect(() => {
    void SecureStore.getItemAsync('cartelite.appearance')
      .then((value) => {
        if (value === 'light' || value === 'dark' || value === 'system') apply(value);
      })
      .catch(() => setError('Préférence d’apparence indisponible.'))
      .finally(() => setBusy(false));
  }, [apply]);
  async function select(value: Preference) {
    setBusy(true);
    setError('');
    try {
      await SecureStore.setItemAsync('cartelite.appearance', value);
      apply(value);
    } catch {
      setError('L’apparence n’a pas pu être sauvegardée.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Context.Provider value={{ preference, busy, error, select }}>{children}</Context.Provider>
  );
}
export function useAppearance() {
  const value = useContext(Context);
  if (!value) throw new Error('AppearanceProvider missing');
  return value;
}
