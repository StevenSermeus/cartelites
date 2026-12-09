import { useCallback, useEffect, useState } from 'react';
import { request } from '../data/apiRepository';
import { getSessionScope } from '../auth/session';
export function useResource<T>(path: string | null) {
  const scope = getSessionScope();
  const [revision, setRevision] = useState(0),
    [state, setState] = useState<{ key: string; data?: T; error?: string; loading: boolean }>({
      key: '',
      loading: true,
    });
  const key = `${scope}:${path}`;
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision explicitly requests a fresh server response.
  useEffect(() => {
    if (!path) return;
    let active = true;
    setState({ key, loading: true });
    request<T>(path).then(
      (data) => {
        if (active) setState({ key, loading: false, data });
      },
      (reason) => {
        if (active)
          setState({
            key,
            loading: false,
            error: reason instanceof Error ? reason.message : 'Chargement impossible.',
          });
      },
    );
    return () => {
      active = false;
    };
  }, [key, path, revision]);
  return {
    data: state.key === key ? state.data : undefined,
    error: state.key === key ? state.error : undefined,
    loading: !!path && (state.key !== key || state.loading),
    reload,
  };
}
