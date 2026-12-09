import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../providers/AuthProvider';
export function useResource<T>(path: string | null) {
  const { request } = useAuth();
  const [revision, setRevision] = useState(0),
    [state, setState] = useState<{
      key: string | null;
      data?: T;
      error?: string;
      loading: boolean;
    }>({ key: null, loading: true });
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision explicitly requests a fresh server response.
  useEffect(() => {
    if (!path) return;
    let active = true;
    const controller = new AbortController();
    setState({ key: path, loading: true });
    request<T>(path, { signal: controller.signal }).then(
      (data) => {
        if (active) setState({ key: path, data, loading: false });
      },
      (reason) => {
        if (active)
          setState({
            key: path,
            error: reason instanceof Error ? reason.message : 'Chargement impossible.',
            loading: false,
          });
      },
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [path, request, revision]);
  return {
    data: state.key === path ? state.data : undefined,
    error: state.key === path ? state.error : undefined,
    loading: !!path && (state.key !== path || state.loading),
    reload,
  };
}
