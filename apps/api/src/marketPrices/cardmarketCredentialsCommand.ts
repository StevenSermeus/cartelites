import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { stdin } from 'node:process';
import { encryptAccounts, type CredentialsSnapshot } from './cardmarketCredentials.js';
import { configuredAccounts } from './cardmarketWorkerSession.js';
import type { WorkerService } from './cardmarketWorkerRuntime.js';

const MAX_INPUT_BYTES = 32768;

export async function readPrivateAccountsFile(path: string): Promise<unknown> {
  if (!isAbsolute(path)) throw new Error('credential_file_requires_absolute_path');
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.size > MAX_INPUT_BYTES)
      throw new Error('credential_file_requires_private_permissions');
    // Bounded descriptor read also handles a file growing after stat().
    const bytes = Buffer.alloc(MAX_INPUT_BYTES + 1);
    try {
      let total = 0;
      while (total < bytes.length) {
        const { bytesRead } = await file.read(bytes, total, bytes.length - total, null);
        if (!bytesRead) break;
        total += bytesRead;
      }
      if (total > MAX_INPUT_BYTES) throw new Error('credential_input_too_large');
      try {
        return JSON.parse(bytes.subarray(0, total).toString('utf8'));
      } catch {
        throw new Error('credential_accounts_invalid');
      }
    } finally {
      bytes.fill(0);
    }
  } finally {
    await file.close();
  }
}

async function readAccountsStdin() {
  if (stdin.isTTY) throw new Error('credential_stdin_requires_pipe');
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for await (const chunk of stdin) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buffer);
      length += buffer.length;
      if (length > MAX_INPUT_BYTES) throw new Error('credential_input_too_large');
    }
    const bytes = Buffer.concat(chunks);
    try {
      try {
        return JSON.parse(bytes.toString('utf8'));
      } catch {
        throw new Error('credential_accounts_invalid');
      }
    } finally {
      bytes.fill(0);
    }
  } finally {
    chunks.forEach((chunk) => chunk.fill(0));
  }
}

/** CLI output is metadata only; plaintext is encrypted before any service call. */
export async function manageAccounts(
  args: string[],
  env: Record<string, string | undefined>,
  service: WorkerService,
) {
  const current = (await service('credentialsGet')) as CredentialsSnapshot;
  if (!args.length)
    return {
      revision: current.revision,
      accounts: current.accounts.map(({ accountId, keyId, version }) => ({
        accountId,
        keyId,
        version,
      })),
    };
  let raw: unknown;
  if (args.length === 2 && args[0] === '--file') raw = await readPrivateAccountsFile(args[1]);
  else if (args.length === 1 && args[0] === '--stdin') raw = await readAccountsStdin();
  else if (args.length === 1 && args[0] === '--clear') raw = [];
  else if (args.length === 1 && args[0] === '--import-env') {
    raw = configuredAccounts(env).map(({ username, password }) => ({ username, password }));
    if (!(raw as unknown[]).length) throw new Error('credential_import_empty');
  } else throw new Error('credential_command_invalid');
  const encrypted = encryptAccounts(raw, env.CARDMARKET_CREDENTIALS_KEY);
  const result = await service('credentialsSet', {
    expectedRevision: current.revision,
    accounts: encrypted,
  });
  return { revision: result.revision, accountCount: encrypted.length };
}
