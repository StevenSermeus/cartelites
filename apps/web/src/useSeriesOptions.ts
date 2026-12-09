import { useEffect, useState } from 'react';
import { realtime } from './realtime';
export function useSeriesOptions(tcg: string, includeUnavailable = false, enabled = true) {
  const key = JSON.stringify([tcg, includeUnavailable, enabled]);
  const [result, setResult] = useState<{ key: string; options: string[]; error?: string }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setResult(undefined);
    const stop = realtime.subscribe<string[]>('readModels:stockSeries', { tcg, includeUnavailable },
      options => { if (active) setResult({ key, options }); },
      error => { if (active) setResult({ key, options: [], error: error.message }); });
    return () => { active = false; stop(); };
  }, [key, retry]);
  const current = enabled && result?.key === key ? result : undefined;
  return { options: current?.options ?? [], error: current?.error, loading: enabled && !current, reload: () => setRetry(value => value + 1) };
}
