import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { WorkerAccount } from './cardmarketWorkerSession.js';

export type EncryptedAccount = {
  accountId: string;
  version: 1;
  keyId: string;
  iv: string;
  tag: string;
  ciphertext: string;
};
export type CredentialsSnapshot = { revision: number; accounts: EncryptedAccount[] };

export function parseAccounts(value: unknown): WorkerAccount[] {
  if (!Array.isArray(value) || value.length > 2) throw new Error('credential_accounts_invalid');
  const accounts = value.map((entry) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      Object.keys(entry).some((key) => !['username', 'password'].includes(key)) ||
      typeof entry.username !== 'string' ||
      typeof entry.password !== 'string' ||
      !entry.username.trim() ||
      !entry.password ||
      entry.username.length > 200 ||
      entry.password.length > 4096
    )
      throw new Error('credential_accounts_invalid');
    const username = entry.username.trim();
    return {
      accountId: createHash('sha256').update(username.toLowerCase()).digest('hex'),
      username,
      password: entry.password as string,
    };
  });
  if (new Set(accounts.map((account) => account.accountId)).size !== accounts.length)
    throw new Error('credential_accounts_duplicate');
  return accounts;
}

function base64(value: unknown, length?: number): Buffer {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 10924 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  )
    throw new Error('credential_encoding_invalid');
  const bytes = Buffer.from(value, 'base64');
  if (
    bytes.toString('base64') !== value ||
    (length !== undefined && bytes.length !== length) ||
    bytes.length > 8192
  )
    throw new Error('credential_encoding_invalid');
  return bytes;
}

function credentialKey(value: string | undefined) {
  if (!value) throw new Error('credential_key_missing');
  try {
    return base64(value, 32);
  } catch {
    throw new Error('credential_key_invalid');
  }
}
function keyId(key: Buffer) {
  return createHash('sha256')
    .update('tcg-marge:cardmarket:key-id:1:')
    .update(key)
    .digest('hex')
    .slice(0, 16);
}
function additionalData(record: Pick<EncryptedAccount, 'accountId' | 'version' | 'keyId'>) {
  return Buffer.from(
    JSON.stringify([
      'tcg-marge',
      'cardmarket-credentials',
      record.version,
      record.accountId,
      record.keyId,
    ]),
    'utf8',
  );
}

/** Standard Node authenticated encryption. Neither key nor plaintext enters the service payload. */
export function encryptAccounts(value: unknown, keyValue: string | undefined): EncryptedAccount[] {
  const accounts = parseAccounts(value);
  if (!accounts.length) return [];
  const key = credentialKey(keyValue);
  try {
    return accounts.map((account) => {
      const metadata = { accountId: account.accountId, version: 1 as const, keyId: keyId(key) };
      const iv = randomBytes(12);
      const plaintext = Buffer.from(
        JSON.stringify({ username: account.username, password: account.password }),
        'utf8',
      );
      if (plaintext.length > 8192) {
        plaintext.fill(0);
        throw new Error('credential_accounts_invalid');
      }
      try {
        const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
        cipher.setAAD(additionalData(metadata));
        const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
        return {
          ...metadata,
          iv: iv.toString('base64'),
          tag: cipher.getAuthTag().toString('base64'),
          ciphertext: ciphertext.toString('base64'),
        };
      } finally {
        plaintext.fill(0);
      }
    });
  } finally {
    key.fill(0);
  }
}

export function decryptAccounts(
  records: EncryptedAccount[],
  keyValue: string | undefined,
): WorkerAccount[] {
  if (!Array.isArray(records) || records.length > 2) throw new Error('credential_envelope_invalid');
  if (!records.length) return [];
  const key = credentialKey(keyValue);
  try {
    const accounts = records.map((record) => {
      if (
        !record ||
        record.version !== 1 ||
        !/^[a-f0-9]{64}$/.test(record.accountId) ||
        record.keyId !== keyId(key) ||
        Object.keys(record).sort().join(',') !== 'accountId,ciphertext,iv,keyId,tag,version'
      )
        throw new Error('credential_decryption_failed');
      const decipher = createDecipheriv('aes-256-gcm', key, base64(record.iv, 12), {
        authTagLength: 16,
      });
      decipher.setAAD(additionalData(record));
      decipher.setAuthTag(base64(record.tag, 16));
      let plaintext: Buffer | undefined;
      try {
        const pending = decipher.update(base64(record.ciphertext));
        try {
          plaintext = Buffer.concat([pending, decipher.final()]);
        } finally {
          pending.fill(0);
        }
        const account = parseAccounts([JSON.parse(plaintext.toString('utf8'))])[0];
        if (account.accountId !== record.accountId) throw new Error('credential_decryption_failed');
        return account;
      } finally {
        plaintext?.fill(0);
      }
    });
    if (new Set(accounts.map((account) => account.accountId)).size !== accounts.length)
      throw new Error('credential_decryption_failed');
    return accounts;
  } catch {
    throw new Error('credential_decryption_failed');
  } finally {
    key.fill(0);
  }
}
