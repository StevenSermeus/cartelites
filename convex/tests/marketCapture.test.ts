import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { defineSchema, defineTable, makeFunctionReference } from 'convex/server';
import { v } from 'convex/values';
import { marketTables, validateCapture, type Capture } from '../shared/marketCapture';
const schema = defineSchema({
  ...marketTables,
  accounts: defineTable({ sessionVersion: v.number(), disabledAt: v.optional(v.number()) }),
});
const m = (name: string) => makeFunctionReference<'mutation'>(`marketCapture:${name}`);
const hash = 'a'.repeat(64),
  digest = 'b'.repeat(64);
const capture = (patch: Partial<Capture> = {}): Capture => ({
  requestId: 'request-1',
  productUrl: 'https://www.cardmarket.com/en/Pokemon/Products/Singles/Base-Set/Pikachu',
  productName: 'Pikachu',
  externalProductId: null,
  observedAt: Date.now(),
  parserVersion: 'cardmarket-dom/1.0.0',
  page: 1,
  hasNextPage: true,
  coverage: 'visible-page',
  filters: [{ name: 'language', value: 'French' }],
  rowsSeen: 1,
  rowsSkipped: 0,
  offers: [
    {
      listingId: '1234',
      priceMinor: 100,
      currency: 'EUR',
      quantity: 1,
      condition: 'NM',
      language: 'fr',
      shippingMinor: null,
      seller: 'seller',
    },
  ],
  ...patch,
});
for (const target of ['legacy', 'canonical']) {
  const modules =
    target === 'legacy'
      ? {
          './functions/marketCapture.ts': () => import('../functions/marketCapture'),
          './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
        }
      : {
          './functions/marketCapture.ts': () => import('../rebuild/functions/marketCapture'),
          './functions/_generated/server.js': () =>
            import('../rebuild/functions/_generated/server.js'),
        };
  async function setup() {
    const t = convexTest(schema, modules),
      actor = await t.run((ctx) => ctx.db.insert('accounts', { sessionVersion: 0 }));
    const credentialId = await t.mutation(m('issue'), {
      actor,
      tokenHash: hash,
      label: 'test',
      expiresAt: Date.now() + 86400000,
    });
    return { t, actor, credentialId };
  }
  test(`${target}: lifetime credentials list privately, delete idempotently and retain observations`, async () => {
    const { t, actor } = await setup();
    const lifetimeHash = 'f'.repeat(64);
    const credentialId = await t.mutation(m('issue'), {
      actor,
      tokenHash: lifetimeHash,
      label: 'Lifetime',
      expiresAt: null,
    });
    const otherActor = await t.run((ctx) => ctx.db.insert('accounts', { sessionVersion: 0 }));
    const page = await t.mutation(m('list'), { actor, cursor: null, limit: 1 });
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].credentialId, credentialId);
    assert.equal(page.items[0].expiresAt, null);
    assert.equal('tokenHash' in page.items[0], false);
    assert.ok(page.nextCursor);
    const next = await t.mutation(m('list'), { actor, cursor: page.nextCursor, limit: 1 });
    assert.equal(next.items.length, 1);
    assert.equal(next.nextCursor, null);
    assert.deepEqual(
      (await t.mutation(m('list'), { actor: otherActor, cursor: null, limit: 25 })).items,
      [],
    );
    await assert.rejects(
      t.mutation(m('remove'), { actor: otherActor, credentialId }),
      /MARKET_CREDENTIAL_NOT_FOUND/,
    );
    await t.mutation(m('ingest'), { tokenHash: lifetimeHash, capture: capture(), digest });
    const before = await t.run((ctx) => ctx.db.query('marketListingObservations').collect());
    await t.mutation(m('remove'), { actor, credentialId });
    assert.deepEqual(await t.mutation(m('remove'), { actor, credentialId }), { deleted: true });
    assert.equal(
      (await t.mutation(m('list'), { actor, cursor: null, limit: 25 })).items.some(
        (row: any) => row.credentialId === credentialId,
      ),
      false,
    );
    await assert.rejects(
      t.mutation(m('ingest'), { tokenHash: lifetimeHash, capture: capture(), digest }),
      /INVALID_MARKET_CREDENTIAL/,
    );
    assert.deepEqual(
      await t.run((ctx) => ctx.db.query('marketListingObservations').collect()),
      before,
    );
    const resetId = await t.mutation(m('issue'), {
      actor,
      tokenHash: 'e'.repeat(64),
      label: 'reset',
      expiresAt: null,
    });
    await t.run((ctx) => ctx.db.patch(actor, { sessionVersion: 1 }));
    assert.equal(
      (await t.mutation(m('list'), { actor, cursor: null, limit: 25 })).items.find(
        (row: any) => row.credentialId === resetId,
      ).invalidated,
      true,
    );
    await assert.rejects(
      t.mutation(m('ingest'), { tokenHash: 'e'.repeat(64), capture: capture(), digest }),
      /INVALID_MARKET_CREDENTIAL/,
    );
  });
  test(`${target}: immutable observations, retries, changed sightings and partial pages`, async () => {
    const { t } = await setup(),
      c = capture();
    const first = await t.mutation(m('ingest'), { tokenHash: hash, capture: c, digest });
    assert.equal(first.replayed, false);
    assert.equal(
      (await t.mutation(m('ingest'), { tokenHash: hash, capture: c, digest })).replayed,
      true,
    );
    await assert.rejects(
      t.mutation(m('ingest'), { tokenHash: hash, capture: c, digest: 'c'.repeat(64) }),
      /MARKET_RETRY_CONFLICT/,
    );
    const next = capture({
      requestId: 'request-2',
      observedAt: c.observedAt + 1,
      offers: [{ ...c.offers[0], priceMinor: 150 }],
      coverage: 'partial-page',
      rowsSeen: 2,
      rowsSkipped: 1,
    });
    await t.mutation(m('ingest'), { tokenHash: hash, capture: next, digest: 'c'.repeat(64) });
    await t.mutation(m('ingest'), {
      tokenHash: hash,
      capture: capture({ requestId: 'empty-page', rowsSeen: 0, rowsSkipped: 0, offers: [] }),
      digest: 'd'.repeat(64),
    });
    const state = await t.run(async (ctx) => ({
      observations: await ctx.db.query('marketListingObservations').collect(),
      listings: await ctx.db.query('marketListings').collect(),
      mappings: await ctx.db.query('marketProductMappings').collect(),
      captures: await ctx.db.query('marketCaptures').collect(),
    }));
    assert.deepEqual(
      state.observations.map((o) => o.priceMinor),
      [100, 150],
    );
    assert.equal(state.listings.length, 1);
    assert.equal(state.listings[0].firstSeenAt, c.observedAt);
    assert.equal(state.listings[0].lastSeenAt, next.observedAt);
    assert.equal('soldAt' in state.listings[0], false);
    assert.equal(state.mappings[0].status, 'unknown');
    assert.equal(state.captures.length, 3);
    assert.equal(state.observations[0].receivedAt >= c.observedAt, true);
  });
  test(`${target}: revoked, expired and reset credentials reject; malformed input rolls back`, async () => {
    const { t, actor, credentialId } = await setup();
    await assert.rejects(
      t.mutation(m('ingest'), { tokenHash: 'f'.repeat(64), capture: capture(), digest }),
      /INVALID_MARKET_CREDENTIAL/,
    );
    await assert.rejects(
      t.mutation(m('ingest'), { tokenHash: hash, capture: capture({ rowsSeen: 2 }), digest }),
      /INVALID_MARKET_CAPTURE/,
    );
    assert.equal((await t.run((ctx) => ctx.db.query('marketCaptures').collect())).length, 0);
    await t.run((ctx) => ctx.db.patch(actor, { sessionVersion: 1 }));
    await assert.rejects(
      t.mutation(m('ingest'), { tokenHash: hash, capture: capture(), digest }),
      /INVALID_MARKET_CREDENTIAL/,
    );
    await t.run((ctx) => ctx.db.patch(actor, { sessionVersion: 0 }));
    await t.mutation(m('revoke'), { actor, credentialId });
    await assert.rejects(
      t.mutation(m('ingest'), { tokenHash: hash, capture: capture(), digest }),
      /INVALID_MARKET_CREDENTIAL/,
    );
    await t.run((ctx) => ctx.db.patch(credentialId, { revokedAt: undefined, expiresAt: 1 }));
    await assert.rejects(
      t.mutation(m('ingest'), { tokenHash: hash, capture: capture(), digest }),
      /INVALID_MARKET_CREDENTIAL/,
    );
  });
  test(`${target}: listing identity conflicts roll back the whole capture`, async () => {
    const { t } = await setup();
    await t.mutation(m('ingest'), { tokenHash: hash, capture: capture(), digest });
    await assert.rejects(
      t.mutation(m('ingest'), {
        tokenHash: hash,
        capture: capture({
          requestId: 'other',
          productUrl: 'https://www.cardmarket.com/en/Pokemon/Products/Singles/Base-Set/Other',
        }),
        digest: 'e'.repeat(64),
      }),
      /MARKET_LISTING_CONFLICT/,
    );
    assert.equal((await t.run((ctx) => ctx.db.query('marketProducts').collect())).length, 1);
  });
}
test('capture validator rejects oversized, stale, future, duplicates, cookies and minima', () => {
  const now = Date.now();
  for (const bad of [
    capture({ offers: Array(101).fill(capture().offers[0]) }),
    capture({ observedAt: 0 }),
    capture({ observedAt: now + 3600000 }),
    capture({ offers: [capture().offers[0], capture().offers[0]], rowsSeen: 2 }),
    { ...capture(), cookies: 'secret' },
    capture({ productUrl: 'https://www.cardmarket.com/en/Pokemon/Products/Search' }),
    capture({ rowsSkipped: 1, rowsSeen: 2 }),
  ])
    assert.throws(() => validateCapture(bad, now), /INVALID_MARKET_CAPTURE/);
  validateCapture(capture({ offers: [{ ...capture().offers[0], language: 'zh-Hans' }] }), now);
  validateCapture(capture({ offers: [{ ...capture().offers[0], language: 'zh-Hant' }] }), now);
});
test('credential limits ignore revoked, expired and reset-invalid credentials; product source evidence is immutable', async () => {
  const t = convexTest(schema, {
    './functions/marketCapture.ts': () => import('../functions/marketCapture'),
    './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
  });
  const actor = await t.run(async (ctx) => {
    const actor = await ctx.db.insert('accounts', { sessionVersion: 1 });
    for (let i = 0; i < 101; i++)
      await ctx.db.insert('marketCredentials', {
        actor,
        tokenHash: String(i).padStart(64, '0'),
        label: 'old',
        scope: 'market:capture',
        sessionVersion: 0,
        createdAt: Date.now(),
        expiresAt: Date.now() + 86400000,
        windowAt: 0,
        windowCount: 0,
      });
    return actor;
  });
  await t.mutation(m('issue'), {
    actor,
    tokenHash: hash,
    label: 'replacement',
    expiresAt: Date.now() + 86400000,
  });
  await t.mutation(m('ingest'), { tokenHash: hash, capture: capture(), digest });
  await t.mutation(m('ingest'), {
    tokenHash: hash,
    capture: capture({ requestId: 'known', externalProductId: '123', productName: 'New evidence' }),
    digest: 'e'.repeat(64),
  });
  const result = await t.run(async (ctx) => ({
    product: await ctx.db.query('marketProducts').first(),
    captures: await ctx.db.query('marketCaptures').collect(),
  }));
  assert.equal(result.product?.externalProductId, '123');
  assert.equal(result.captures[0].externalProductId, null);
  assert.equal(result.captures[1].externalProductId, '123');
  assert.equal(result.captures[1].productName, 'New evidence');
});

test('lifetime credentials count toward the bounded active credential limit', async () => {
  const t = convexTest(schema, {
    './functions/marketCapture.ts': () => import('../functions/marketCapture'),
    './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
  });
  const actor = await t.run(async (ctx) => {
    const actor = await ctx.db.insert('accounts', { sessionVersion: 0 });
    for (let i = 0; i < 100; i++)
      await ctx.db.insert('marketCredentials', {
        actor,
        tokenHash: String(i).padStart(64, '0'),
        label: 'Lifetime',
        scope: 'market:capture',
        sessionVersion: 0,
        createdAt: Date.now(),
        expiresAt: null,
        windowAt: 0,
        windowCount: 0,
      });
    return actor;
  });
  await assert.rejects(
    t.mutation(m('issue'), { actor, tokenHash: hash, label: 'Extra', expiresAt: null }),
    /MARKET_CREDENTIAL_LIMIT/,
  );
});
