import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptAccounts,
  encryptAccounts,
  type CredentialsSnapshot,
} from '../src/marketPrices/cardmarketCredentials.js';
import {
  buildEncryptedAccountUpdate,
  safeCardmarketDiagnostic,
} from '../src/marketPrices/cardmarketSettingsHelpers.js';

const key = Buffer.alloc(32, 7).toString('base64');

test('Cardmarket account updates preserve unchanged encrypted envelopes and encrypt replacements', () => {
  const existing = encryptAccounts([{ username: 'old', password: 'secret-old' }], key);
  const snapshot: CredentialsSnapshot = { revision: 6, accounts: existing };
  const retained = buildEncryptedAccountUpdate(
    [{ accountId: existing[0]!.accountId }],
    snapshot,
    key,
  );
  assert.deepEqual(retained, existing);
  const replaced = buildEncryptedAccountUpdate(
    [{ accountId: existing[0]!.accountId, username: 'new', password: 'secret-new' }],
    snapshot,
    key,
  );
  assert.notDeepEqual(replaced[0], existing[0]);
  assert.deepEqual(
    decryptAccounts(replaced, key).map(({ username }) => username),
    ['new'],
  );
});

test('Cardmarket account updates cap duplicates and require both values for new accounts', () => {
  const snapshot: CredentialsSnapshot = { revision: 0, accounts: [] };
  assert.throws(
    () => buildEncryptedAccountUpdate([{ username: 'new', password: '' }], snapshot, key),
    /credential_username_and_password_required/,
  );
  assert.throws(
    () =>
      buildEncryptedAccountUpdate(
        [
          { username: 'same', password: 'one' },
          { username: 'SAME', password: 'two' },
        ],
        snapshot,
        key,
      ),
    /credential_accounts_duplicate/,
  );
  assert.throws(
    () => buildEncryptedAccountUpdate([{ username: 'new', password: 'pw' }], snapshot, undefined),
    /credential_key_missing/,
  );
  assert.deepEqual(buildEncryptedAccountUpdate([], snapshot, undefined), []);
});

test('diagnostic projection preserves only bounded outcome metrics and safe summaries', () => {
  const safe = safeCardmarketDiagnostic({
    generation: 1,
    mode: 'anonymous',
    state: 'completed',
    outcome: 'completed',
    requests: 5,
    successful: 4,
    lastHttpStatus: 200,
    elapsedMs: 12000,
    observedIntervalMs: 30000,
    retryAt: 12345,
    accountId: 'private-id',
    token: 'private-token',
    error: 'password=secret',
    ciphertext: 'blob',
    lastAnonymous: {
      mode: 'anonymous',
      outcome: 'rate_limited',
      requests: 1,
      successful: 0,
      lastHttpStatus: 429,
      accountId: 'hidden',
    },
  });
  assert.deepEqual(safe, {
    generation: 1,
    mode: 'anonymous',
    state: 'completed',
    outcome: 'completed',
    requests: 5,
    successful: 4,
    lastHttpStatus: 200,
    elapsedMs: 12000,
    observedIntervalMs: 30000,
    retryAt: 12345,
    lastAnonymous: {
      mode: 'anonymous',
      outcome: 'rate_limited',
      requests: 1,
      successful: 0,
      lastHttpStatus: 429,
    },
  });
});
