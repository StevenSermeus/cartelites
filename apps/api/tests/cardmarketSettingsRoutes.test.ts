import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import type { ConvexAccountRepository } from '../src/db/accountRepository.js';
import { decryptAccounts, encryptAccounts } from '../src/marketPrices/cardmarketCredentials.js';

const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const key = Buffer.alloc(32, 7).toString('base64');
Object.assign(process.env, {
  CONVEX_URL: 'https://example.convex.cloud',
  CONVEX_AUTH_SECRET: 'x'.repeat(32),
  R2_ENDPOINT: 'https://storage.example.test',
  R2_BUCKET: 'test',
  R2_ACCESS_KEY_ID: 'test',
  R2_SECRET_ACCESS_KEY: 'test',
  JWT_ISSUER: 'https://api.example.test',
  JWT_AUDIENCE: 'test',
  JWT_PRIVATE_KEY_PEM: keys.privateKey,
  JWT_PUBLIC_KEY_PEM: keys.publicKey,
  WEB_ORIGIN: 'https://example.test',
  CARDMARKET_CREDENTIALS_KEY: key,
});
const { cardmarketSettingsRoutes } = await import('../src/routes/cardmarketSettings.js');
const { issueToken } = await import('../src/auth/tokens.js');
const { env } = await import('../src/env.js');
const operatorToken = await issueToken('operator');
const otherToken = await issueToken('another-user');
const revokedToken = await issueToken('revoked-user');
const operatorHeaders = {
  Authorization: `Bearer ${operatorToken}`,
  'Content-Type': 'application/json',
};
const repo = { isSessionValid: async (ownerId: string) => ownerId !== 'revoked-user' } as unknown as ConvexAccountRepository;
const initialAccounts = encryptAccounts(
  [{ username: 'test-login', password: 'private-test-password' }],
  key,
);
function fixture() {
  const calls: { operation: string; payload?: Record<string, unknown> }[] = [];
  let conflict = false;
  const service = async (operation: string, payload?: Record<string, unknown>) => {
    calls.push({ operation, payload });
    if (operation === 'credentialsGet') return { revision: 3, accounts: initialAccounts };
    if (operation === 'credentialsSet') {
      if (conflict) throw new Error('CREDENTIALS_REVISION_CONFLICT');
      return { revision: 4 };
    }
    if (operation === 'configGet')
      return { requestIntervalMs: 30000, schedulingMode: 'balanced', updatedAt: 1 };
    if (operation === 'configSet') return { ...payload, updatedAt: 2 };
    if (operation === 'diagnosticGet') return null;
    if (operation === 'diagnosticStart')
      return { generation: 1, state: 'queued', mode: payload?.mode, sampleCount: 5 };
    throw new Error('unexpected operation');
  };
  return {
    app: cardmarketSettingsRoutes(repo, service),
    calls,
    conflict: () => {
      conflict = true;
    },
  };
}

test('all signed-in users can read and write settings; anonymous and revoked sessions are denied', async () => {
  const f = fixture();
  const anonymous = await f.app.request('/cardmarket-settings');
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await f.app.request('/cardmarket-settings', { headers: { Authorization: `Bearer ${revokedToken}` } })).status, 401);
  assert.equal(f.calls.length, 0);
  const response = await f.app.request('/cardmarket-settings', { headers: { Authorization: `Bearer ${otherToken}` } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const text = await response.text();
  for (const secret of [
    'private-test-password',
    'test-login',
    'ciphertext',
    initialAccounts[0].ciphertext,
    key,
  ])
    assert.equal(text.includes(secret), false);
  const save = await f.app.request('/cardmarket-settings/config', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${otherToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestIntervalMs: 12000 }),
  });
  assert.equal(save.status, 200);
});

test('cookie credential writes require both trusted Origin and CSRF token', async () => {
  const f = fixture();
  const body = JSON.stringify({ expectedRevision: 3, accounts: [] });
  const headers = {
    Cookie: `session=${otherToken}; csrf=nonce`,
    'Content-Type': 'application/json',
  };
  assert.equal(
    (await f.app.request('/cardmarket-settings/accounts', { method: 'PUT', headers, body })).status,
    403,
  );
  assert.equal(
    (
      await f.app.request('/cardmarket-settings/accounts', {
        method: 'PUT',
        headers: { ...headers, Origin: 'https://evil.invalid', 'x-csrf-token': 'nonce' },
        body,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.app.request('/cardmarket-settings/accounts', {
        method: 'PUT',
        headers: { ...headers, Origin: 'https://example.test', 'x-csrf-token': 'wrong' },
        body,
      })
    ).status,
    403,
  );
  assert.equal(f.calls.length, 0);
  assert.equal(
    (
      await f.app.request('/cardmarket-settings/accounts', {
        method: 'PUT',
        headers: { ...headers, Origin: 'https://example.test', 'x-csrf-token': 'nonce' },
        body,
      })
    ).status,
    200,
  );
});

test('web credentials are encrypted before Convex and revision conflicts cannot overwrite', async () => {
  const f = fixture();
  const save = (revision: number) =>
    f.app.request('/cardmarket-settings/accounts', {
      method: 'PUT',
      headers: operatorHeaders,
      body: JSON.stringify({
        expectedRevision: revision,
        accounts: [{ username: 'new-login', password: 'new-private-password' }],
      }),
    });
  assert.equal((await save(2)).status, 409);
  assert.equal(f.calls.filter((call) => call.operation === 'credentialsSet').length, 0);
  const result = await save(3);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { revision: 4, accountCount: 1 });
  const sent = f.calls.find((call) => call.operation === 'credentialsSet')!.payload!;
  assert.equal(JSON.stringify(sent).includes('new-private-password'), false);
  assert.equal(JSON.stringify(sent).includes('new-login'), false);
  assert.equal(decryptAccounts(sent.accounts as any, key)[0].password, 'new-private-password');
  f.conflict();
  assert.equal((await save(3)).status, 409);
});

test('clearing accounts works without a key but adding accounts fails closed', async () => {
  const f = fixture();
  const previous = env.CARDMARKET_CREDENTIALS_KEY;
  env.CARDMARKET_CREDENTIALS_KEY = '';
  try {
    assert.equal(
      (
        await f.app.request('/cardmarket-settings/accounts', {
          method: 'PUT',
          headers: operatorHeaders,
          body: JSON.stringify({ expectedRevision: 3, accounts: [] }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await f.app.request('/cardmarket-settings/accounts', {
          method: 'PUT',
          headers: operatorHeaders,
          body: JSON.stringify({
            expectedRevision: 3,
            accounts: [{ username: 'test', password: 'password' }],
          }),
        })
      ).status,
      503,
    );
    assert.equal(f.calls.filter((call) => call.operation === 'credentialsSet').length, 1);
  } finally {
    env.CARDMARKET_CREDENTIALS_KEY = previous;
  }
});

test('settings validate shared scheduling mode and bounded diagnostic input before enqueue', async () => {
  const f = fixture();
  const config = await f.app.request('/cardmarket-settings/config', {
    method: 'PATCH',
    headers: operatorHeaders,
    body: JSON.stringify({ schedulingMode: 'convention', requestIntervalMs: 30000 }),
  });
  assert.equal(config.status, 200);
  assert.equal((await config.json()).schedulingMode, 'convention');
  for (const body of [
    { mode: 'anonymous', sampleCount: 21 },
    { mode: 'anonymous', productUrl: 'https://private.invalid' },
  ])
    assert.equal(
      (
        await f.app.request('/cardmarket-settings/diagnostic', {
          method: 'POST',
          headers: operatorHeaders,
          body: JSON.stringify(body),
        })
      ).status,
      400,
    );
  const result = await f.app.request('/cardmarket-settings/diagnostic', {
    method: 'POST',
    headers: operatorHeaders,
    body: JSON.stringify({ mode: 'anonymous', sampleCount: 5 }),
  });
  assert.equal(result.status, 202);
  assert.equal((await result.json()).state, 'queued');
  assert.equal(f.calls.filter((call) => call.operation === 'diagnosticStart').length, 1);
});
