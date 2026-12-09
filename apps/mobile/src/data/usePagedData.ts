import { subscribeGroupedPage } from '../../../../packages/domain/src/groupedPageSubscription';
import { EmptyPageScan } from '../../../../packages/domain/src/emptyPageScan';
import { browseArgs } from '@tcg-marge/realtime';
import { realtime } from './realtime';
import { getSessionScope } from '../auth/session';
import { useEffect, useMemo, useState } from 'react';
import { type ReadPage } from './apiRepository';
import { visiblePage } from './pagedSnapshot';

export function usePagedData<T>(
  path: string,
  params: Record<string, string | number | undefined>,
  enabled = true,
  revision = 0,
) {
  const key = JSON.stringify([
    getSessionScope(),
    path,
    params,
    path === '/stock' ? 'grouped-v1' : null,
  ]);
  const [position, setPosition] = useState<{ key: string; cursors: (string | undefined)[] }>({
    key,
    cursors: [undefined],
  });
  const cursors = position.key === key ? position.cursors : [undefined];
  const cursor = cursors.at(-1);
  const [result, setResult] = useState<{ key: string; cursor?: string; page: ReadPage<T> }>({
    key: '',
    page: { items: [], nextCursor: null, isDone: true },
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    // Keep the same scoped page mounted behind a native detail/basket route.
    // A new session/query key remains invisible through `current` below.
    if (!enabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    let unsubscribe: (() => void) | undefined;
    const scan = new EmptyPageScan();
    const fail = (e: Error) => {
      if (active) {
        setResult({ key, cursor, page: { items: [], nextCursor: null, isDone: true } });
        setError(e.message);
        setLoading(false);
      }
    };
    function subscribeAt(readCursor?: string) {
      let switching = false;
      unsubscribe = realtime.subscribe<ReadPage<T>>(
        'readModels:browse',
        browseArgs(path, { ...params, cursor: readCursor }),
        (page) => {
          if (!active || switching) return;
          try {
            const next = scan.next(page, readCursor);
            if (next) {
              switching = true;
              void Promise.resolve().then(() => {
                if (active) {
                  unsubscribe?.();
                  subscribeAt(next);
                }
              });
              return;
            }
            setResult({ key, cursor, page });
            setLoading(false);
            setError('');
          } catch (reason) {
            fail(reason instanceof Error ? reason : new Error('Recherche impossible.'));
          }
        },
        fail,
      );
    }
    const timer = setTimeout(() => {
      if (path !== '/stock') {
        subscribeAt(cursor);
        return;
      }
      unsubscribe = subscribeGroupedPage<T>({
        cursor,
        subscribe: (next, update, failure) =>
          realtime.subscribe<ReadPage<T>>(
            'readModels:browse',
            browseArgs(path, { ...params, cursor: next }),
            update,
            failure,
          ),
        loading: () => {
          if (active) setLoading(true);
        },
        update: (page) => {
          if (active) {
            setResult({ key, cursor, page });
            setLoading(false);
            setError('');
          }
        },
        fail,
      });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, [key, cursor, enabled, revision, retry]);
  const current = useMemo(() => visiblePage(result, key, cursor), [result, key, cursor]);
  return {
    ...current,
    loading,
    error,
    page: cursors.length,
    hasPrevious: cursors.length > 1,
    previous: () => setPosition({ key, cursors: cursors.slice(0, -1) }),
    next: () => {
      if (current.nextCursor) setPosition({ key, cursors: [...cursors, current.nextCursor] });
    },
    reload: () => setRetry((r) => r + 1),
  };
}
