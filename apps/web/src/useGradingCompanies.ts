import { useCallback, useEffect, useRef, useState } from 'react';
export type Request = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
type Company = { _id: string; name: string; revision: number; archivedAt?: number };
export function useGradingCompanies(request: Request, enabled = true) {
  const [companies, setCompanies] = useState<Company[]>([]), [error, setError] = useState(''), [loading, setLoading] = useState(enabled);
  const generation = useRef(0);
  const reload = useCallback(async () => {
    const current = ++generation.current;
    if (!enabled) { setCompanies([]); setError(''); setLoading(false); return; }
    setLoading(true);
    try {
      const rows = await request<Company[]>('/grading-companies');
      if (current !== generation.current) return;
      setCompanies(rows); setError('');
    } catch (reason) {
      if (current === generation.current) setError(reason instanceof Error ? reason.message : 'Chargement impossible.');
    } finally { if (current === generation.current) setLoading(false); }
  }, [request, enabled]);
  useEffect(() => { void reload(); return () => { generation.current++; }; }, [reload]);
  return { companies: enabled ? companies : [], error: enabled ? error : '', loading: enabled && loading, reload };
}
