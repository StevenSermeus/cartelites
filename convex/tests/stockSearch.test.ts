import assert from 'node:assert/strict';
import test from 'node:test';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import schema from '../functions/schema';
import { authenticated } from './helpers/session';
import { normalizeStockSearch, stockSearchText } from '../shared/stockSearch';
const modules = {
  './functions/readModels.ts': () => import('../functions/readModels'),
  './functions/stockSearch.ts': () => import('../functions/stockSearch'),
  './functions/inventory.ts': () => import('../functions/inventory'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const browse = makeFunctionReference<'query'>('readModels:browse');
const backfill = makeFunctionReference<'mutation'>('stockSearch:backfill');
const build = makeFunctionReference<'action'>('stockSearch:build');
const receive = makeFunctionReference<'mutation'>('inventory:receive');
const update = makeFunctionReference<'mutation'>('inventory:updateProduct');
const base = {
  ownerId: 'staff',
  origin: 'supplier' as const,
  vatRegime: 'other' as const,
  status: 'available' as const,
  purchaseOccurredAt: 1,
  createdAt: 1,
  quantity: 1,
};

test('native search paginates old Deoxys matches directly after a resumable legacy backfill', async () => {
  const t = convexTest(schema, modules),
    user = await authenticated(t, 'staff');
  const ids = await t.run(async (ctx) => {
    const ids = [];
    for (let i = 0; i < 2; i++)
      ids.push(
        await ctx.db.insert('items', {
          ...base,
          operationId: `deoxys-${i}`,
          name: 'Deoxys Lenticulaire Promo film',
          series: 'Movie Commemoration VS Pack',
          identifier: '001',
          language: 'ja',
        }),
      );
    for (let i = 0; i < 600; i++)
      await ctx.db.insert('items', {
        ...base,
        operationId: `other-${i}`,
        name: 'Pikachu',
        privateNotes: 'Deoxys must not be indexed from private notes',
      });
    return ids;
  });
  await assert.rejects(t.query(browse, { resource: 'stock', search: 'deoxys' }), /UNAUTHENTICATED/);
  await assert.rejects(
    user.query(browse, { resource: 'stock', search: 'deoxys' }),
    /en préparation/,
  );
  const firstBatch = await t.mutation(backfill, {});
  assert.equal(firstBatch.complete, false);
  assert.equal(firstBatch.processed, 50);
  const finished = await t.action(build, {});
  assert.deepEqual(finished, { complete: true, processed: 602 });
  assert.deepEqual(await t.action(build, {}), finished);
  const first = await user.query(browse, { resource: 'stock', search: 'DEOX', size: 1 });
  assert.equal(first.items.length, 1);
  assert.ok(ids.includes(first.items[0]._id));
  assert.ok(first.nextCursor);
  const second = await user.query(browse, {
    resource: 'stock',
    search: 'DEOX',
    size: 1,
    cursor: first.nextCursor,
  });
  assert.equal(second.items.length, 1);
  assert.notEqual(first.items[0]._id, second.items[0]._id);
  assert.equal(second.isDone, true);
  assert.deepEqual(new Set([...first.items, ...second.items].map((i) => i._id)), new Set(ids));
  assert.equal((await user.query(browse, { resource: 'stock', search: '001' })).items.length, 2);
  assert.equal(
    (await user.query(browse, { resource: 'stock', search: 'commemoration' })).items.length,
    2,
  );
  assert.equal((await user.query(browse, { resource: 'stock', search: 'missing' })).isDone, true);
  await assert.rejects(
    user.query(browse, { resource: 'stock', search: 'pikachu', size: 1, cursor: first.nextCursor }),
    /INVALID_CURSOR/,
  );
});

test('real inventory mutations keep indexed names and identifiers current without a rebuild', async () => {
  const t = convexTest(schema, modules),
    user = await authenticated(t, 'staff');
  await t.action(build, {});
  const received = await user.mutation(receive, {
    operationId: 'receive',
    supplier: 'Supplier',
    reference: 'R1',
    occurredAt: 1,
    lines: [
      {
        product: {
          name: 'Déoxys',
          productType: 'card',
          series: 'Promo cinéma',
          identifier: '109/128',
          askingPriceCents: 500,
          taxRateBps: 0,
        },
        quantity: 1,
        unitCostCents: 100,
      },
    ],
  });
  const itemId = received.itemIds[0];
  for (const search of ['deoxys', 'déox', 'cinema', '109/128']) {
    const result = await user.query(browse, { resource: 'stock', search });
    assert.deepEqual(
      result.items.map((i) => i._id),
      [itemId],
    );
  }
  await user.mutation(update, {
    itemId,
    name: 'デオキシス',
    description: '',
    series: 'Nouvelle série',
    identifier: '002',
    serialNumber: 'CERT-987',
    askingPriceCents: 500,
    hiddenFromCatalogue: false,
    gradingGrade: '',
    gradingCertificate: '',
    privateNotes: 'Dracaufeu',
  });
  for (const search of ['デオキシス', 'nouvelle', '002', 'CERT-987']) {
    assert.deepEqual(
      (await user.query(browse, { resource: 'stock', search })).items.map((i) => i._id),
      [itemId],
    );
  }
  for (const search of ['deoxys', 'cinema', '109/128', 'dracaufeu']) {
    assert.deepEqual((await user.query(browse, { resource: 'stock', search })).items, []);
  }
});

test('database predicates exclude sold and hidden matches before pagination', async () => {
  const t = convexTest(schema, modules),
    user = await authenticated(t, 'staff');
  await t.run(async (ctx) => {
    await ctx.db.insert('items', { ...base, operationId: 'visible', name: 'Deoxys' });
    for (let i = 0; i < 50; i++)
      await ctx.db.insert('items', {
        ...base,
        operationId: `hidden-${i}`,
        name: 'Deoxys',
        hiddenFromCatalogue: true,
      });
    for (let i = 0; i < 50; i++)
      await ctx.db.insert('items', {
        ...base,
        operationId: `sold-${i}`,
        name: 'Deoxys',
        status: 'sold',
      });
  });
  await t.action(build, {});
  const result = await user.query(browse, {
    resource: 'stock',
    search: 'deoxys',
    visibility: 'visible',
    size: 1,
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].operationId, 'visible');
  if (result.nextCursor) {
    const end = await user.query(browse, {
      resource: 'stock',
      search: 'deoxys',
      visibility: 'visible',
      size: 1,
      cursor: result.nextCursor,
    });
    assert.deepEqual(end.items, []);
    assert.equal(end.isDone, true);
  }
  assert.equal(
    (await user.query(browse, { resource: 'stock', search: 'deoxys', status: 'sold', size: 50 }))
      .items.length,
    50,
  );
  await assert.rejects(
    user.query(browse, { resource: 'stock', search: 'deoxys', purchaseId: 'bad-id' }),
    /INVALID_FILTER/,
  );
  await assert.rejects(
    user.query(browse, { resource: 'stock', search: Array(17).fill('deoxys').join(' ') }),
    /16 mots/,
  );
});

test('rebuilding after a raw import restores only derived search data', async () => {
  const t = convexTest(schema, modules),
    user = await authenticated(t, 'staff');
  await t.action(build, {});
  const id = await t.run((ctx) =>
    ctx.db.insert('items', {
      ...base,
      operationId: 'raw-import',
      name: 'Deoxys',
      revision: 12,
      askingPriceCents: 52500,
    }),
  );
  const before = await t.run((ctx) => ctx.db.get(id));
  await t.action(build, { restart: true });
  const after = await t.run((ctx) => ctx.db.get(id));
  assert.ok(after);
  const { stockSearchText: text, ...businessFields } = after;
  assert.deepEqual(businessFields, before);
  assert.equal(text, stockSearchText(after));
  const result = await user.query(browse, { resource: 'stock', search: 'deoxys' });
  assert.deepEqual(
    result.items.map((item) => item._id),
    [id],
  );
  assert.equal(Object.hasOwn(result.items[0], 'stockSearchText'), false);
});

test('search normalization preserves Asian scripts and never copies private metadata', () => {
  assert.equal(normalizeStockSearch('  DÉOXYS 109/128 '), 'deoxys 109 128');
  const text = stockSearchText({
    name: '噴火龍 デオキシス',
    privateNotes: 'secret',
    privateAttributes: { note: 'hidden' },
  });
  assert.ok(text.includes('噴火龍'));
  assert.ok(text.includes(normalizeStockSearch('デオキシス')));
  assert.ok(!text.includes('secret') && !text.includes('hidden'));
});
