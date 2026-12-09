import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import {
  defaultRecognitionLanguages,
  validateRecognitionSelection,
  type RecognitionLanguage,
} from '@tcg-marge/domain';
const key = 'card-scanner-languages-v1';
let writes = Promise.resolve();
export function useScannerLanguages() {
  const [selected, setSelected] = useState<RecognitionLanguage[]>([...defaultRecognitionLanguages]);
  const [ready, setReady] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    void SecureStore.getItemAsync(key)
      .then((raw) => {
        if (!alive || !raw) return;
        const saved: unknown = JSON.parse(raw);
        if (!Array.isArray(saved) || saved.some((value) => typeof value !== 'string'))
          throw new Error('invalid');
        setSelected(validateRecognitionSelection(saved));
      })
      .catch(() => {
        if (alive)
          setError(
            'Les langues enregistrées sont indisponibles. Les langues par défaut sont utilisées.',
          );
      })
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  function toggle(language: RecognitionLanguage) {
    if (!ready) return;
    const next = selected.includes(language)
      ? selected.filter((value) => value !== language)
      : [...selected, language];
    if (!next.length) {
      setError('Conservez au moins une langue.');
      return;
    }
    setSelected(next);
    setError('');
    writes = writes
      .catch(() => undefined)
      .then(() => SecureStore.setItemAsync(key, JSON.stringify(next)));
    void writes.catch(() => setError('Les langues ont changé mais leur mémorisation a échoué.'));
  }
  return { selected, toggle, ready, error };
}
