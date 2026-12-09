import { useEffect, useRef, useState } from 'react';
import { captureAccountScope } from '../auth/session';
import {
  request,
  recoverFinancialAttempt,
  finishFinancialAttempt,
  uploadCurrentFinancialFiles,
} from '../data/apiRepository';
import { submittedAttempts } from '../data/purchaseAttemptStorage';
import type { AttemptContext, AttemptScope, SubmittedAttempt } from '../data/submittedAttempt';
export function useFinancialOperation<T>(path: string) {
  const [failure,setFailure] = useState<unknown>();
  const [scope, setScope] = useState<AttemptScope>(),
    [attempt, setAttempt] = useState<SubmittedAttempt>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    lock = useRef(false);
  useEffect(() => {
    let active = true;
    const update = () => {
      void captureAccountScope()
        .then(async (value) => {
          await submittedAttempts.load(value);
          value.assertActive();
          if (active) {
            setScope(value);
            setAttempt(submittedAttempts.list(value.owner).find((row) => row.path === path));
          }
        })
        .catch((reason) => {
          if (active) setError(reason instanceof Error ? reason.message : 'Reprise indisponible.');
        });
    };
    update();
    const stop = submittedAttempts.subscribe(update);
    return () => {
      active = false;
      stop();
    };
  }, [path]);
  async function submit(payload: object, context: AttemptContext = {}): Promise<T | undefined> {
    if (lock.current || !scope) return;
    lock.current = true;
    setBusy(true);
    setError('');setFailure(undefined);
    try {
      scope.assertActive();
      const existing = submittedAttempts.list(scope.owner).find((row) => row.path === path);
      if (
        existing &&
        context.purchaseDraftId &&
        existing.context.purchaseDraftId !== context.purchaseDraftId
      )
        throw new Error(
          'Un autre rachat attend une confirmation. Reprenez son brouillon avant de continuer.',
        );
      const result = existing
        ? await recoverFinancialAttempt(existing)
        : await request<T>(path, payload, 'POST', context);
      await uploadCurrentFinancialFiles(path, scope);
      scope.assertActive();
      return result as T;
    } catch (reason) {
      setFailure(reason);
      setError(reason instanceof Error ? reason.message : 'Résultat non confirmé.');
      return undefined;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function release() {
    if (!scope) return;
    try {
      await finishFinancialAttempt(path, scope);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Opération non résolue.');
      throw reason;
    }
  }
  return { failure, submit, release, attempt, busy, error, ready: !!scope, frozen: busy || !!attempt };
}
