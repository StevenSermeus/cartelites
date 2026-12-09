import { useEffect, useState } from 'react';
import type { Request } from './useGradingCompanies';
import { realtime } from './realtime';
import { type LabelSource } from '../../../packages/domain/src/cardLabels';
export type LabelledItem = LabelSource & { _id: string; name: string; publicId?: string };
export type LabelSummary = { toPrint: number; toReprint: number; upToDate: number };
export type PrintRequest = { mode: 'toPrint' | 'toReprint' } | { mode: 'items'; itemIds: string[] };
export function useLabelSummary(enabled: boolean) {
  const [summary, setSummary] = useState<LabelSummary | null>(null), [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    return realtime.subscribe<LabelSummary>('labels:summary', {}, value => { setSummary(value); setError(''); }, e => setError(e.message));
  }, [enabled]);
  return { summary, error };
}
let backfill: Promise<void> | undefined;
export function assignMissingPublicIds(request: Request) {
  backfill ??= (async () => {
    for (let batch = 0; batch < 100; batch++) {
      const result = await request<{ done: boolean }>('/labels/public-ids', { method: 'POST', body: '{}' });
      if (result.done) return;
    }
  })().catch(() => { backfill = undefined; });
  return backfill;
}
