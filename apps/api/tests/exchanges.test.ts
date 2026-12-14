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
  BREVO_API_KEY: 'test',
  BREVO_FROM_EMAIL: 'shop@example.test',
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

const { ConvexError } = await import('convex/values');
const { createExchangeReceiptPdf } = await import('../src/receipts/exchangeReceipt.js');
const { receiptIdentity } = await import('../src/receiptIdentity.js');
const input = {
  operationId: randomUUID(),
  sellerId: 'client',
  occurredAt: Date.now(),
  outgoing: [{ itemId: 'stock', name: 'Donnée', quantity: 1, valueCents: 1500 }],
  incoming: [{ name: 'Reçue', quantity: 1, valueCents: 1000, askingPriceCents: 1800 }],
  direction: 'received',
  cashCents: 200,
  bankCents: 300,
};
test('exchange API forwards mixed complement and requires an identified client', async (t) => {
  let calls = 0;
  t.mock.method(ConvexHttpClient.prototype, 'mutation', async (ref, args) => {
    calls++;
    assert.equal(getFunctionName(ref), 'exchanges:create');
    assert.deepEqual(args, input);
    return 'exchange';
  });
  assert.equal((await app().request('/exchanges', post(input, false))).status, 401);
  assert.equal((await app().request('/exchanges', post({ ...input, sellerId: '' }))).status, 422);
  const response = await app().request('/exchanges', post(input));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: 'exchange' });
  assert.equal(calls, 1);
});
test('business rejection is definitive but connectivity failures are not disguised as rejections', async (t) => {
  t.mock.method(ConvexHttpClient.prototype, 'mutation', async () => {
    throw new ConvexError({ code: 'INVALID_EXCHANGE', message: 'Article indisponible.' });
  });
  const response = await app().request('/exchanges', post(input));
  assert.equal(response.status, 422);
  assert.equal((await response.json()).message, 'Article indisponible.');
});
test('VAT field is forwarded on client create and update', async (t) => {
  const calls: any[] = [];
  t.mock.method(ConvexHttpClient.prototype, 'mutation', async (ref, args) => {
    calls.push(args);
    return 'client';
  });
  const payload = { operationId: randomUUID(), name: 'Société', vatNumber: 'BE0123456789' };
  assert.equal((await app().request('/sellers', post(payload))).status, 201);
  assert.equal(
    (
      await app().request('/sellers/client', {
        ...post({ name: 'Société', vatNumber: '' }),
        method: 'PATCH',
      })
    ).status,
    200,
  );
  assert.equal(calls[0].vatNumber, 'BE0123456789');
  assert.equal(calls[1].vatNumber, '');
});
test('customer PDF contains identity and both trade sides but no internal costs or resale targets', () => {
  const snapshot = {
    ...input,
    reference: 'ECH-TEST',
    direction: 'received' as const,
    client: { name: 'Entreprise test', vatNumber: 'BE0123456789' },
    outgoing: [{ ...input.outgoing[0], costCents: 777 }],
    incoming: [{ ...input.incoming[0], costCents: 277 }],
  };
  const pdf = createExchangeReceiptPdf(snapshot, receiptIdentity);
  const text = [...pdf.matchAll(/<([0-9a-f]+)>/g)]
    .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
    .join(' ');
  assert.match(pdf, /^%PDF-1.4/);
  assert.match(text, /BE0123456789/);
  assert.match(text, /DONNÉ PAR LA BOUTIQUE/);
  assert.match(text, /REÇU PAR LA BOUTIQUE/);
  assert.match(text, /2,00 EUR/);
  assert.match(text, /3,00 EUR/);
  assert.doesNotMatch(text, /7,77|2,77|18,00/);
});

test('signed exchange PDF identifies the person representing the client company', () => {
  const signature = [
    [
      [0.1, 0.8],
      [0.2, 0.3],
      [0.3, 0.6],
      [0.5, 0.2],
      [0.8, 0.7],
    ],
  ];
  const pdf = createExchangeReceiptPdf(
    {
      ...input,
      direction: 'received',
      reference: 'ECH-SIGNED',
      client: { name: 'Entreprise test', vatNumber: 'BE123' },
      representative: { name: 'Jean Dupont', capacity: 'Gérant' },
      signatory: { firstName: 'Alice', lastName: 'Martin', capacity: 'Gérante' },
      signatures: { company: signature, client: signature, signedAt: Date.now() },
    },
    receiptIdentity,
  );
  const text = [...pdf.matchAll(/<([0-9a-f]+)> Tj/g)]
    .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
    .join(' ');
  assert.match(text, /Jean Dupont/);
  assert.match(text, /Gérant/);
  assert.match(text, /Entreprise test/);
  assert.match(text, /Alice Martin/);
  assert.match(text, /Signé le/);
  assert.equal((pdf.match(/1\.3 w 1 J 1 j/g) ?? []).length, 2);
});

test('exchange signing archives both signatures and dossier downloads the same immutable original', async (t) => {
  const { receiptRoutes } = await import('../src/routes/receipts.js');
  const sig = [
    [
      [0.1, 0.8],
      [0.2, 0.3],
      [0.3, 0.6],
      [0.5, 0.2],
      [0.8, 0.7],
    ],
  ];
  const snapshot = {
    ...input,
    reference: 'ECH-ORIGINAL',
    client: { name: 'Company', vatNumber: 'BE123' },
    representative: { name: 'Marie Dupont', capacity: 'Mandataire' },
    signatory: { firstName: 'Alice', lastName: 'Martin', capacity: 'Gérante' },
  };
  let row: any = { _id: 'doc', kind: 'exchange', snapshot, identity: receiptIdentity };
  let stored: Buffer | undefined;
  t.mock.method(ConvexHttpClient.prototype, 'action', async (_ref, args) => {
    const p = args.payload;
    switch (args.operation) {
      case 'receiptPrepare':
        assert.equal(p.kind, 'exchange');
        return { id: 'doc', snapshot, consent: 'Consent' };
      case 'receiptSign':
        row = { ...row, signedAt: 1000, companySignature: p.company, clientSignature: p.client };
        return row;
      case 'receiptGet':
        assert.equal(p.ownerId, 'employee');
        return row;
      case 'receiptArchive':
        row = { ...row, ...p };
        return;
      case 'receiptClaimEmail':
        return false;
      default:
        assert.fail(args.operation);
    }
  });
  t.mock.method(ConvexHttpClient.prototype, 'query', async () => ({
    ...snapshot,
    signedReceiptId: 'doc',
  }));
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    if (init?.method === 'PUT') {
      stored = Buffer.from(init.body as Uint8Array);
      return new Response(null, { status: 200 });
    }
    return new Response(stored!);
  });
  const receipts = receiptRoutes({
    isSessionValid: async () => true,
  } as unknown as ConvexAccountRepository);
  const draft = await receipts.request(
    '/prepare',
    post({ kind: 'exchange', targetId: 'exchange' }),
  );
  assert.equal(draft.status, 200);
  assert.ok((await draft.json()).pdfBase64);
  const signed = await receipts.request(
    '/doc/sign',
    post({ company: sig, client: sig, accepted: true }),
  );
  assert.equal(signed.status, 200);
  const get = { headers: { Authorization: `Bearer ${token}` } };
  const archived = await app().request('/exchanges/exchange/pdf', get);
  assert.equal(archived.status, 200);
  const pdf = await archived.json();
  assert.match(pdf.filename, /echange-.*-signe.pdf/);
  assert.deepEqual(Buffer.from(pdf.pdfBase64, 'base64'), stored);
});

test('purchase API forwards sealed product types and rejects unsupported types', async (t) => {
  const body = {
    operationId: randomUUID(),
    sellerId: 'seller',
    occurredAt: Date.now(),
    reference: 'R-SEALED',
    items: [
      {
        operationId: randomUUID(),
        name: 'Display',
        productType: 'sealed',
        purchasePriceCents: 9000,
        vatRegime: 'margin',
      },
    ],
  };
  let calls = 0;
  t.mock.method(ConvexHttpClient.prototype, 'mutation', async (ref, args) => {
    calls++;
    assert.equal(getFunctionName(ref), 'operations:createPurchase');
    assert.deepEqual(args, body);
    return { purchaseId: 'purchase', itemIds: ['display'] };
  });
  assert.equal((await app().request('/purchases', post(body))).status, 201);
  assert.equal(
    (
      await app().request(
        '/purchases',
        post({ ...body, items: [{ ...body.items[0], productType: 'invalid' }] }),
      )
    ).status,
    400,
  );
  assert.equal(calls, 1);
});

test('exchange API keeps selected catalogue metadata on incoming cards', async (t) => {
  const body = {
    ...input,
    incoming: [
      {
        ...input.incoming[0],
        productType: 'card',
        tcg: 'pokemon',
        language: 'fr',
        catalogueImageUrl: 'https://example.test/card.png',
        catalogueReference: {
          provider: 'catalog',
          cardId: 'card',
          setId: 'set',
          printedLanguage: 'fr',
          catalogueVersion: 'v1',
        },
      },
    ],
  };
  t.mock.method(ConvexHttpClient.prototype, 'mutation', async (_ref, args) => {
    assert.deepEqual(args, body);
    return 'exchange';
  });
  assert.equal((await app().request('/exchanges', post(body))).status, 201);
});
