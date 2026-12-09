import { subscribeGroupedPage } from '../../../packages/domain/src/groupedPageSubscription';
import { pageNavigation } from './lib/pageNavigation';
import { EmptyPageScan } from '../../../packages/domain/src/emptyPageScan';
import { browseArgs } from '@tcg-marge/realtime';
import { realtime } from './realtime';
import { useEffect, useState } from 'react';
const emptyItems: never[] = [];
type Page<T> = { items: T[]; nextCursor: string | null; isDone: boolean };
export function useReadPage<T>(
  request: <R>(path: string) => Promise<R>,
  path: string,
  params: Record<string, string>,
  enabled: boolean,
  revision = 0,
  rememberNavigation = false,
) {
  const key = JSON.stringify([path, params, path === '/stock' ? 'grouped-v1' : null]);
  const [navigation, setNavigation] = useState<{ key: string; cursors: (string | undefined)[] }>({
    key,
    cursors: (rememberNavigation ? pageNavigation.get(request, key) : undefined) ?? [undefined],
  });
  function changePage(cursors: (string | undefined)[]) {
    if (rememberNavigation) pageNavigation.save(request, key, cursors);
    setNavigation({ key, cursors });
  }
  const cursors = navigation.key === key ? navigation.cursors : [undefined];
  const cursor = cursors[cursors.length - 1];
  const [result, setResult] = useState<{ key: string; cursor?: string; page: Page<T> }>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  const page = result?.key === key && result.cursor === cursor ? result.page : undefined;
  useEffect(() => {
    if (!enabled) {
      setResult(undefined);
      return;
    }
    let active = true;
    setBusy(true);
    setError('');
    let unsubscribe: (() => void) | undefined;
    const scan = new EmptyPageScan();
    const fail = (e: Error) => {
      if (active) {
        setError(e.message);
        setResult(undefined);
        setBusy(false);
      }
    };
    function subscribeAt(readCursor?: string) {
      let switching = false;
      unsubscribe = realtime.subscribe<Page<T>>(
        'readModels:browse',
        browseArgs(path, { ...params, cursor: readCursor }),
        (value) => {
          if (!active || switching) return;
          try {
            const next = scan.next(value, readCursor);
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
            setResult({ key, cursor, page: value });
            setBusy(false);
            setError('');
          } catch (reason) {
            fail(reason instanceof Error ? reason : new Error('Recherche impossible.'));
          }
        },
        fail,
      );
    }
    const timer = window.setTimeout(() => {
      if (path !== '/stock') {
        subscribeAt(cursor);
        return;
      }
      unsubscribe = subscribeGroupedPage<T>({
        cursor,
        subscribe: (next, update, failure) =>
          realtime.subscribe<Page<T>>(
            'readModels:browse',
            browseArgs(path, { ...params, cursor: next }),
            update,
            failure,
          ),
        loading: () => {
          if (active) setBusy(true);
        },
        update: (page) => {
          if (active) {
            setResult({ key, cursor, page });
            setBusy(false);
            setError('');
          }
        },
        fail,
      });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
      unsubscribe?.();
    };
  }, [key, cursor, enabled, revision, retry, request]);
  return {
    items: page?.items ?? emptyItems,
    busy,
    error,
    number: cursors.length,
    hasPrevious: cursors.length > 1,
    hasNext: !!page?.nextCursor,
    previous: () => {
      if (cursors.length > 1) changePage(cursors.slice(0, -1));
    },
    next: () => {
      if (page?.nextCursor) changePage([...cursors, page.nextCursor]);
    },
    reload: () => setRetry((v) => v + 1),
  };
}
