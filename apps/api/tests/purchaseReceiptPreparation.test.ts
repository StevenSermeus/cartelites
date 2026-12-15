import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { ConvexHttpClient } from 'convex/browser';
import type { ConvexAccountRepository } from '../src/db/accountRepository.js';

// Ephemeral test keys: exercise the real auth middleware without external services.
const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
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
  BREVO_API_KEY: 'test',
  BREVO_FROM_EMAIL: 'shop@example.test',
  WEB_ORIGIN: 'https://example.test',
});

const { issueToken } = await import('../src/auth/tokens.js');
const { receiptRoutes } = await import('../src/routes/receipts.js');
const token = await issueToken('employee');
const snapshot = {
  reference: 'R-LOCAL-TEST',
  occurredAt: 1795000000000,
  status: 'active',
  client: { name: '山田\u200b 太郎', address: 'Tokyo\u202f/ 東京都' },
  signatory: { firstName: 'Alice', lastName: 'Martin', capacity: 'Gérante' },
  items: [
    {
      name: 'デオキシス\u200b ★\ufe0f',
      series: 'Promo',
      identifier: '001',
      marketValueCents: 10000,
      discountPercent: 50,
      purchasePriceCents: 5000,
    },
  ],
};
function app() {
  return receiptRoutes({ isSessionValid: async () => true } as unknown as ConvexAccountRepository);
}
const post = () => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: JSON.stringify({ kind: 'purchase', targetId: 'local-fixture' }),
});
test('purchase preparation succeeds with copied invisible characters and Japanese names', async (t) => {
  t.mock.method(ConvexHttpClient.prototype, 'action', async () => ({
    id: 'draft',
    snapshot,
    consent: 'Consent',
  }));
  const response = await app().request('/prepare', post());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(Buffer.from(body.pdfBase64, 'base64').toString('ascii').startsWith('%PDF'));
  assert.equal(
    body.snapshot.client.name,
    snapshot.client.name,
    'rendering must not mutate the source snapshot',
  );
});
test('unsupported visible glyphs return a precise safe error instead of receipt unavailable', async (t) => {
  t.mock.method(ConvexHttpClient.prototype, 'action', async () => ({
    id: 'draft',
    snapshot: { ...snapshot, items: [{ ...snapshot.items[0], name: 'Carte \u{10FFFF}' }] },
    consent: 'Consent',
  }));
  const response = await app().request('/prepare', post());
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.error, 'PDF_UNSUPPORTED_CHARACTER');
  assert.match(body.message, /U\+10FFFF/);
});
test('unrecognized upstream errors never expose backend details', async (t) => {
  t.mock.method(ConvexHttpClient.prototype, 'action', async () => {
    throw new Error('private upstream details');
  });
  const response = await app().request('/prepare', post());
  assert.deepEqual(await response.json(), { error: 'RECEIPT_UNAVAILABLE' });
});

test('purchase preparation embeds emoji instead of rejecting the whole receipt', async (t) => {
  t.mock.method(ConvexHttpClient.prototype, 'action', async () => ({
    id: 'draft',
    snapshot: { ...snapshot, items: [{ ...snapshot.items[0], name: 'デオキシス 🔥 ✨ 🃏' }] },
    consent: 'Consent',
  }));
  const response = await app().request('/prepare', post());
  assert.equal(response.status, 200);
  assert.ok((await response.json()).pdfBase64);
});
