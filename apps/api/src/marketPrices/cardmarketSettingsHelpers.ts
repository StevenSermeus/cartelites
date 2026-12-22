import { createHash } from 'node:crypto';
import {
  encryptAccounts,
  type CredentialsSnapshot,
  type EncryptedAccount,
} from './cardmarketCredentials.js';

export type AccountUpdateInput = { accountId?: string; username?: string; password?: string };
const safeOutcomes = new Set([
  'completed',
  'rate_limited',
  'challenge',
  'login_needed',
  'session_mismatch',
  'unavailable',
  'timeout',
  'lease_lost',
]);
const accountIdFor = (username: string) =>
  createHash('sha256').update(username.trim().toLowerCase()).digest('hex');

export function safeCardmarketDiagnostic(value: any) {
  if (!value || typeof value !== 'object') return { state: 'idle' };
  const output: Record<string, unknown> = {};
  for (const key of [
    'generation',
    'sampleCount',
    'createdAt',
    'startedAt',
    'completedAt',
    'deadlineAt',
  ])
    if ((Number.isSafeInteger(value[key]) && value[key] >= 0) || value[key] === null)
      output[key] = value[key];
  if (['queued', 'running', 'completed', 'expired'].includes(value.state))
    output.state = value.state;
  if (['anonymous', 'authenticated'].includes(value.mode)) output.mode = value.mode;
  for (const key of ['active', 'busy'])
    if (typeof value[key] === 'boolean') output[key] = value[key];
  for (const key of [
    'outcome',
    'requests',
    'successful',
    'lastHttpStatus',
    'elapsedMs',
    'observedIntervalMs',
    'requestIntervalMs',
    'retryAt',
  ]) {
    const item = value[key];
    if (key === 'outcome' && typeof item === 'string' && safeOutcomes.has(item)) output[key] = item;
    else if (
      ['requests', 'successful'].includes(key) &&
      Number.isInteger(item) &&
      item >= 0 &&
      item <= 20
    )
      output[key] = item;
    else if (key === 'lastHttpStatus' && Number.isInteger(item) && item >= 100 && item <= 599)
      output[key] = item;
    else if (
      ['elapsedMs', 'observedIntervalMs', 'requestIntervalMs'].includes(key) &&
      Number.isInteger(item) &&
      item >= 0 &&
      item <= 600000
    )
      output[key] = item;
    else if (key === 'retryAt' && Number.isInteger(item) && item > 0) output[key] = item;
  }
  for (const key of ['lastAnonymous', 'lastAuthenticated']) {
    const summary = value[key];
    if (!summary || typeof summary !== 'object') continue;
    const clean: Record<string, unknown> = {};
    for (const field of [
      'generation',
      'mode',
      'state',
      'outcome',
      'sampleCount',
      'requests',
      'successful',
      'lastHttpStatus',
      'elapsedMs',
      'observedIntervalMs',
      'requestIntervalMs',
      'retryAt',
      'createdAt',
      'startedAt',
      'completedAt',
    ]) {
      const fieldValue = summary[field];
      if (field === 'outcome' && typeof fieldValue === 'string' && safeOutcomes.has(fieldValue))
        clean[field] = fieldValue;
      else if (field === 'mode' && ['anonymous', 'authenticated'].includes(fieldValue))
        clean[field] = fieldValue;
      else if (
        field === 'state' &&
        ['queued', 'running', 'completed', 'expired'].includes(fieldValue)
      )
        clean[field] = fieldValue;
      else if (
        ['sampleCount', 'requests', 'successful'].includes(field) &&
        Number.isInteger(fieldValue) &&
        fieldValue >= 0 &&
        fieldValue <= 20
      )
        clean[field] = fieldValue;
      else if (
        field === 'lastHttpStatus' &&
        Number.isInteger(fieldValue) &&
        fieldValue >= 100 &&
        fieldValue <= 599
      )
        clean[field] = fieldValue;
      else if (
        ['elapsedMs', 'observedIntervalMs', 'requestIntervalMs'].includes(field) &&
        Number.isInteger(fieldValue) &&
        fieldValue >= 0 &&
        fieldValue <= 600000
      )
        clean[field] = fieldValue;
      else if (
        ['generation', 'retryAt', 'createdAt', 'startedAt', 'completedAt'].includes(field) &&
        Number.isInteger(fieldValue) &&
        fieldValue > 0
      )
        clean[field] = fieldValue;
    }
    output[key] = clean;
  }
  return output;
}

export function buildEncryptedAccountUpdate(
  entries: AccountUpdateInput[],
  current: CredentialsSnapshot,
  key: string | undefined,
): EncryptedAccount[] {
  const byId = new Map(current.accounts.map((account) => [account.accountId, account]));
  const fresh: { username: string; password: string }[] = [];
  const retained: EncryptedAccount[] = [];
  for (const entry of entries) {
    const username = entry.username?.trim() ?? '';
    const password = entry.password ?? '';
    const accountId = entry.accountId ?? (username ? accountIdFor(username) : undefined);
    const old = accountId ? byId.get(accountId) : undefined;
    if (old && !password && (!username || accountIdFor(username) === old.accountId)) {
      retained.push(old);
      continue;
    }
    if (!username || !password) throw new Error('credential_username_and_password_required');
    fresh.push({ username, password });
  }
  if (fresh.length && !key) throw new Error('credential_key_missing');
  const next = [...retained, ...encryptAccounts(fresh, key)];
  if (new Set(next.map((record) => record.accountId)).size !== next.length)
    throw new Error('credential_accounts_duplicate');
  return next;
}
