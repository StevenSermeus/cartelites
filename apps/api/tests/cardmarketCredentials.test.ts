import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { chmod, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  decryptAccounts,
  encryptAccounts,
  parseAccounts,
} from '../src/marketPrices/cardmarketCredentials.js';
import {
  manageAccounts,
  readPrivateAccountsFile,
} from '../src/marketPrices/cardmarketCredentialsCommand.js';

const key = randomBytes(32).toString('base64');
const accounts = [{ username: 'Compte de test', password: 'mot-de-passe-test-€-sans-valeur' }];

test('standard credential encryption round trips Unicode and keeps plaintext out of stored envelopes', () => {
  const first = encryptAccounts(accounts, key);
  const second = encryptAccounts(accounts, key);
  assert.deepEqual(decryptAccounts(first, key), parseAccounts(accounts));
  assert.notEqual(first[0].iv, second[0].iv);
  assert.equal(Buffer.from(first[0].iv, 'base64').length, 12);
  assert.equal(Buffer.from(first[0].tag, 'base64').length, 16);
  assert.equal(JSON.stringify(first).includes(accounts[0].username), false);
  assert.equal(JSON.stringify(first).includes(accounts[0].password), false);
  assert.equal(JSON.stringify(first).includes(key), false);
});

test('configured credentials require the matching key and authenticated record metadata', () => {
  const encrypted = encryptAccounts(accounts, key);
  assert.throws(() => decryptAccounts(encrypted, undefined), /credential_key_missing/);
  assert.throws(
    () => decryptAccounts(encrypted, randomBytes(32).toString('base64')),
    /credential_decryption_failed/,
  );
  for (const patch of [
    { tag: randomBytes(16).toString('base64') },
    { ciphertext: randomBytes(24).toString('base64') },
    { iv: randomBytes(12).toString('base64') },
    { accountId: 'a'.repeat(64) },
    { tag: Buffer.alloc(8).toString('base64') },
    { username: 'not-an-envelope-field' },
  ])
    assert.throws(
      () => decryptAccounts([{ ...encrypted[0], ...patch }], key),
      /credential_decryption_failed/,
    );
  assert.throws(() => encryptAccounts(accounts, 'not-a-key'), /credential_key_invalid/);
  assert.deepEqual(decryptAccounts([], undefined), []);
});

test('account input rejects duplicates, unexpected fields and oversized or incomplete values', () => {
  for (const value of [
    [{ username: 'alice' }],
    [{ username: 'alice', password: '' }],
    [{ username: 'alice', password: 'x', plaintext: true }],
    [
      { username: 'alice', password: 'x' },
      { username: 'ALICE', password: 'y' },
    ],
    Array.from({ length: 3 }, (_, i) => ({ username: `account-${i}`, password: 'x' })),
  ])
    assert.throws(() => encryptAccounts(value, key), /credential_accounts/);
});

test('account setup reads only bounded private regular files and never sends plaintext to Convex', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cm-credential-test-'));
  const file = join(directory, 'accounts.json');
  try {
    await writeFile(file, JSON.stringify(accounts), { mode: 0o600 });
    const calls: Array<{ operation: string; payload: any }> = [];
    const service = async (operation: string, payload?: any) => {
      calls.push({ operation, payload });
      return operation === 'credentialsGet' ? { revision: 3, accounts: [] } : { revision: 4 };
    };
    const result = await manageAccounts(
      ['--file', file],
      { CARDMARKET_CREDENTIALS_KEY: key },
      service,
    );
    assert.deepEqual(result, { revision: 4, accountCount: 1 });
    assert.equal(calls[1].payload.expectedRevision, 3);
    assert.deepEqual(decryptAccounts(calls[1].payload.accounts, key), parseAccounts(accounts));
    assert.ok(!JSON.stringify(calls).includes(accounts[0].password));
    assert.ok(!JSON.stringify(calls).includes(accounts[0].username));
    await chmod(file, 0o644);
    await assert.rejects(
      readPrivateAccountsFile(file),
      /credential_file_requires_private_permissions/,
    );
    await chmod(file, 0o600);
    const link = join(directory, 'link.json');
    await symlink(file, link);
    await assert.rejects(readPrivateAccountsFile(link));
    await writeFile(file, 'x'.repeat(32769));
    await assert.rejects(
      readPrivateAccountsFile(file),
      /credential_file_requires_private_permissions/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('account listing shows only metadata; clear needs no key; raw environment is migration-only', async () => {
  const encrypted = encryptAccounts(accounts, key);
  const calls: Array<{ operation: string; payload: any }> = [];
  const service = async (operation: string, payload?: any) => {
    calls.push({ operation, payload });
    return operation === 'credentialsGet' ? { revision: 2, accounts: encrypted } : { revision: 3 };
  };
  const listed = await manageAccounts(
    [],
    { CARDMARKET_USERNAME: 'ignored', CARDMARKET_PASSWORD: 'ignored' },
    service,
  );
  assert.deepEqual(listed, {
    revision: 2,
    accounts: [{ accountId: encrypted[0].accountId, keyId: encrypted[0].keyId, version: 1 }],
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(await manageAccounts(['--clear'], {}, service), {
    revision: 3,
    accountCount: 0,
  });
  assert.deepEqual(calls.at(-1)?.payload, { expectedRevision: 2, accounts: [] });
  await assert.rejects(manageAccounts(['--import-env'], {}, service), /credential_import_empty/);
  await manageAccounts(
    ['--import-env'],
    {
      CARDMARKET_USERNAME: 'migration',
      CARDMARKET_PASSWORD: 'test-only',
      CARDMARKET_CREDENTIALS_KEY: key,
    },
    service,
  );
  assert.equal(decryptAccounts(calls.at(-1)?.payload.accounts, key)[0].username, 'migration');
  await assert.rejects(
    manageAccounts(['--password', 'never-accepted'], {}, service),
    /credential_command_invalid/,
  );
});
