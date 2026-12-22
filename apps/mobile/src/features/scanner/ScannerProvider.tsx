import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Crypto from 'expo-crypto';
import { createScannerSessions } from '../../data/scannerSession';
import type { ScanSelection } from './scanSelection';
import type { RootStack } from '../../navigation/types';
import { warmScanner } from './recognitionWarmup';
import { useScannerLanguages } from './useScannerLanguages';
const Context = createContext<ReturnType<typeof createScannerSessions> | null>(null);
export function ScannerProvider({ children }: { children: ReactNode }) {
  const sessions = useRef(createScannerSessions()).current;
  const languages = useScannerLanguages();
  useEffect(() => {
    if (!languages.ready) return;
    const warm = () => void warmScanner(languages.selected).catch(() => undefined);
    // After the first screen settles, so start-up rendering keeps priority.
    const timer = setTimeout(warm, 1500);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') warm();
    });
    return () => {
      clearTimeout(timer);
      listener.remove();
    };
  }, [languages.ready, languages.selected]);
  return <Context.Provider value={sessions}>{children}</Context.Provider>;
}
export function useScannerSessions() {
  const value = useContext(Context);
  if (!value) throw new Error('ScannerProvider missing');
  return value;
}
export function usePhotoScanner(
  destination: 'purchase' | 'deposit' | 'exchange',
  draftId: string,
  accept: (photo: ScanSelection[]) => boolean,
) {
  const sessions = useScannerSessions(),
    navigation = useNavigation<NativeStackNavigationProp<RootStack>>();
  const instance = useId(),
    owner = `${instance}:${draftId}`;
  const live = useRef({ draftId, accept });
  live.current = { draftId, accept };
  useEffect(() => () => sessions.cancelOwner(owner), [sessions, owner]);
  return () => {
    const id = Crypto.randomUUID();
    sessions.begin(
      id,
      owner,
      (photo) => live.current.draftId === draftId && live.current.accept(photo),
    );
    navigation.navigate('CardScanner', { sessionId: id, destination });
  };
}
