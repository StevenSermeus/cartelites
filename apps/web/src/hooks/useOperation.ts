import { useRef, useState } from 'react';
import { AccountRecoveryVault } from '../lib/accountScope';
import { SubmittedAttempt } from '../lib/submittedAttempt';
import { useAuth } from '../providers/AuthProvider';
const vault = new AccountRecoveryVault<Map<string, SubmittedAttempt<unknown>>>((rows) =>
  [...rows.values()].some((row) => row.state !== 'idle'),
);
export function useOperation<T>(key: string) {
  const { request, status } = useAuth();
  const accountId = status?.accountId;
  if (!accountId) throw new Error('Une session est requise.');
  const rows = vault.forAccount(accountId, () => new Map());
  if (!rows.has(key)) rows.set(key, new SubmittedAttempt(accountId));
  const attempt = rows.get(key)! as SubmittedAttempt<T>;
  const lock = useRef(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [, update] = useState(0);
  async function submit(path: string, payload: object): Promise<T | undefined> {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      attempt.prepare(path, payload, undefined);
      return await attempt.execute(request);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enregistrement non confirmé.');
      return undefined;
    } finally {
      lock.current = false;
      setBusy(false);
      update((value) => value + 1);
    }
  }
  function release() {
    attempt.release();
    update((value) => value + 1);
    setError('');
  }
  return {
    submit,
    release,
    busy,
    error,
    state: attempt.state,
    frozen: busy || attempt.state !== 'idle',
    current: attempt.current,
  };
}
