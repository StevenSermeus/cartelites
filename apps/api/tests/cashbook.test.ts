import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import test from 'node:test';
import { ConvexHttpClient } from 'convex/browser';
import { getFunctionName } from 'convex/server';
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
  WEB_ORIGIN: 'https://example.test',
});
const { operationRoutes } = await import('../src/routes/operations.js');
const { issueToken } = await import('../src/auth/tokens.js');
const token = await issueToken('employee');
const app = () =>
  operationRoutes({ isSessionValid: async () => true } as unknown as ConvexAccountRepository);
const post = (body: unknown, authenticated = true) => ({
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    ...(authenticated ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

test('cashbook routes require authentication and validate cents and dates', async (t) => {
  const mutation = t.mock.method(ConvexHttpClient.prototype, 'mutation', async () => ({
    ok: true,
  }));
  const body = {
    day: '2026-12-12',
    openingCents: 10000,
    addedCents: 0,
    removedCents: 0,
    countedCents: null,
    revision: 0,
  };
  assert.equal((await app().request('/cashbook/day', post(body, false))).status, 401);
  for (const invalid of [
    { ...body, day: '2026-02-30' },
    { ...body, openingCents: -1 },
    { ...body, openingCents: 1.5 },
  ])
    assert.equal((await app().request('/cashbook/day', post(invalid))).status, 400);
  assert.equal(mutation.mock.callCount(), 0);
  assert.equal((await app().request('/cashbook/day', post(body))).status, 200);
  assert.equal(getFunctionName(mutation.mock.calls[0].arguments[0]), 'cashbook:saveDay');
  assert.deepEqual(mutation.mock.calls[0].arguments[1], body);
});
test('cashbook reads relay the chosen day and payment conflicts return 409', async (t) => {
  const query = t.mock.method(ConvexHttpClient.prototype, 'query', async () => ({
    expectedCashCents: 10000,
  }));
  const headers = { Authorization: `Bearer ${token}` };
  assert.equal((await app().request('/cashbook?day=2026-12-12')).status, 401);
  assert.equal((await app().request('/cashbook?day=invalid', { headers })).status, 400);
  assert.equal((await app().request('/cashbook?day=2026-12-12', { headers })).status, 200);
  assert.equal(getFunctionName(query.mock.calls[0].arguments[0]), 'cashbook:day');
  assert.deepEqual(query.mock.calls[0].arguments[1], { day: '2026-12-12' });
  t.mock.method(ConvexHttpClient.prototype, 'mutation', async () => {
    throw Error('CASHBOOK_CONFLICT');
  });
  assert.equal(
    (
      await app().request(
        '/cashbook/purchase',
        post({
          purchaseId: 'purchase',
          day: '2026-12-12',
          cashCents: 1000,
          bankCents: 0,
          expectedTotalCents: 1000,
          revision: 0,
        }),
      )
    ).status,
    409,
  );
});

test('purchase creation forwards payment and rejects invalid payment dates', async (t) => {
  const mutation = t.mock.method(ConvexHttpClient.prototype, 'mutation', async () => ({
    purchaseId: 'created',
    itemIds: [],
  }));
  const body = {
    operationId: randomUUID(),
    sellerId: 'seller',
    occurredAt: 1000,
    reference: 'R',
    items: [
      { operationId: randomUUID(), name: 'Card', purchasePriceCents: 1000, vatRegime: 'margin' },
    ],
    payment: { day: '2026-12-12', cashCents: 400, bankCents: 600 },
  };
  assert.equal((await app().request('/purchases', post(body))).status, 201);
  assert.equal(getFunctionName(mutation.mock.calls[0].arguments[0]), 'operations:createPurchase');
  assert.deepEqual((mutation.mock.calls[0].arguments[1] as any).payment, body.payment);
  assert.equal(
    (
      await app().request(
        '/purchases',
        post({ ...body, payment: { ...body.payment, day: '2026-02-30' } }),
      )
    ).status,
    400,
  );
  assert.equal(mutation.mock.callCount(), 1);
  mutation.mock.mockImplementation(async () => {
    throw Error('INVALID_PURCHASE_PAYMENT');
  });
  assert.equal((await app().request('/purchases', post(body))).status, 400);
});

test('cashbook API forwards denomination quantities and rejects invalid quantities', async (t) => {
  const mutation = t.mock.method(ConvexHttpClient.prototype, 'mutation', async () => ({
    ok: true,
  }));
  const body = {
    day: '2026-12-13',
    openingCents: 218570,
    addedCents: 4050,
    removedCents: 0,
    countedCents: 10050,
    cashCount: [
      { denominationCents: 5000, quantity: 2 },
      { denominationCents: 50, quantity: 1 },
    ],
    revision: 1,
  };
  assert.equal((await app().request('/cashbook/day', post(body))).status, 200);
  assert.deepEqual(mutation.mock.calls[0].arguments[1], body);
  for (const quantity of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(
      (
        await app().request(
          '/cashbook/day',
          post({ ...body, cashCount: [{ denominationCents: 50, quantity }] }),
        )
      ).status,
      400,
    );
  }
  mutation.mock.mockImplementation(async () => {
    throw Error('CASHBOOK_COUNT_MISMATCH');
  });
  const result = await app().request('/cashbook/day', post(body));
  assert.equal(result.status, 400);
  assert.match((await result.json()).error, /billets et pièces/);
});
