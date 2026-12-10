import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import legacySchema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
import { catalogPlanDigest, emptyCatalogDigest } from '../shared/catalogDigest';
const m = (name: string) => makeFunctionReference<'mutation'>('catalog:' + name),
  q = (name: string) => makeFunctionReference<'query'>('catalog:' + name);
const modules = {
  './functions/catalog.ts': () => import('../functions/catalog'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const canonicalModules = {
  './functions/catalog.ts': () => import('../rebuild/functions/catalog'),
  './functions/_generated/server.js': () => import('../rebuild/functions/_generated/server.js'),
};
const records: any[] = [
  { kind: 'game', id: 'pokemon', gameId: 'pokemon', name: 'Pokémon' },
  {
    kind: 'set',
    id: 'set',
    gameId: 'pokemon',
    language: 'en',
    name: 'Fixture',
    category: 'expansion',
  },
  ...Array.from({ length: 8 }, (_, i) => ({
    kind: 'card',
    id: 'card' + i,
    gameId: 'pokemon',
    language: 'en',
    setId: 'set',
    name: 'Pikachu ' + i,
    number: String(i + 1),
  })),
  ...Array.from({ length: 54 }, (_, i) => ({
    kind: 'printing',
    id: 'printing' + i,
    gameId: 'pokemon',
    language: 'en',
    setId: 'set',
    cardId: 'card' + (i % 8),
    name: 'Variant ' + i,
    variant: 'variant' + i,
  })),
];
const batches = (rows = records) =>
  Array.from({ length: Math.ceil(rows.length / 8) }, (_, i) => ({
    batchKey: String(i),
    records: rows.slice(i * 8, (i + 1) * 8),
  }));
async function begin(t: any, version = '1', rows = records) {
  return (
    await t.mutation(m('begin'), {
      sourceId: 'pokemon',
      gameId: 'pokemon',
      version,
      checksum: catalogPlanDigest(rows),
      expectedRecords: rows.length,
      expectedBatches: Math.ceil(rows.length / 8),
      attribution: 'Local fixture',
      languages: ['en'],
    })
  ).importId;
}
async function finish(t: any, importId: string) {
  for (let i = 0; i < 100; i++) {
    if ((await t.mutation(m('validate'), { importId })).complete) return;
  }
  throw Error('validation did not finish');
}
for (const [name, schema, mods] of [
  ['legacy', legacySchema, modules],
  ['canonical', canonicalSchema, canonicalModules],
] as const) {
  test(`${name} grouped batches retain per-batch retries, progress and exact checksum chain`, async () => {
    const t = convexTest(schema, mods),
      importId = await begin(t);
    const request = { importId, batches: batches() };
    const first = await t.mutation(m('batches'), request);
    assert.equal(first.submittedRecords, 64);
    assert.equal(first.submittedBatches, 8);
    assert.equal(first.inserted, 64);
    assert.equal(first.streamDigest, catalogPlanDigest(records));
    assert.equal(first.results.length, 8);
    assert.equal(
      first.results.every((r: any) => !r.replayed),
      true,
    );
    const retry = await t.mutation(m('batches'), request);
    assert.equal(
      retry.results.every((r: any) => r.replayed),
      true,
    );
    assert.equal(retry.submittedRecords, 64);
    assert.equal(retry.inserted, 64);
    assert.equal(retry.streamDigest, first.streamDigest);
    assert.equal((await t.mutation(m('batch'), { importId, ...batches()[0] })).replayed, true);
    await finish(t, importId);
    await t.mutation(m('publish'), { importId });
    assert.equal(
      (await t.mutation(m('batches'), request)).results.every((r: any) => r.replayed),
      true,
    );
    const detail = await t.query(q('detail'), {
      gameId: 'pokemon',
      language: 'en',
      kind: 'set',
      id: 'set',
    });
    assert.equal(detail.item.checklistCount, 8);
    assert.equal(detail.item.printingCount, 54);
    const separate = await begin(t, 'separate');
    for (let i = 0; i < 100; i++) {
      if ((await t.mutation(m('carryForward'), { importId: separate })).complete) break;
    }
    for (const batch of batches()) await t.mutation(m('batch'), { importId: separate, ...batch });
    assert.equal(
      (await t.query(q('status'), { importId: separate })).streamDigest,
      first.streamDigest,
    );
  });
  test(`${name} grouped partial imports resume and checksum rejects reordered batches`, async () => {
    const t = convexTest(schema, mods),
      importId = await begin(t);
    await t.mutation(m('batches'), { importId, batches: batches().slice(0, 4) });
    await assert.rejects(() => t.mutation(m('validate'), { importId }), /IMPORT_INCOMPLETE/);
    await assert.rejects(() => t.mutation(m('publish'), { importId }), /NOT_VALIDATED/);
    const resumed = await t.mutation(m('batches'), { importId, batches: batches().slice(3) });
    assert.equal(resumed.results[0].replayed, true);
    assert.equal(resumed.submittedRecords, 64);
    await finish(t, importId);
    const reordered = await begin(t, 'reordered');
    await t.mutation(m('batches'), { importId: reordered, batches: batches().reverse() });
    await assert.rejects(
      () => t.mutation(m('validate'), { importId: reordered }),
      /CHECKSUM_MISMATCH/,
    );
  });
  test(`${name} later grouped failure rolls back every earlier batch and projection write`, async () => {
    const t = convexTest(schema, mods),
      importId = await begin(t);
    const invalid = batches();
    invalid[7] = {
      ...invalid[7],
      records: invalid[7].records.map((r: any, i: number) =>
        i === 0 ? { ...r, language: 'zh' } : r,
      ),
    };
    await assert.rejects(
      () => t.mutation(m('batches'), { importId, batches: invalid }),
      /INVALID_LANGUAGE|CHINESE/,
    );
    const state = await t.query(q('status'), { importId });
    assert.equal(state.submittedRecords, 0);
    assert.equal(state.submittedBatches, 0);
    assert.equal(state.streamDigest, emptyCatalogDigest);
    await t.run(async (ctx) => {
      for (const table of [
        'catalogGames',
        'catalogCards',
        'catalogPrintings',
        'catalogSearchTerms',
        'catalogImportBatches',
        'catalogImportRecords',
      ] as const)
        assert.equal((await ctx.db.query(table).collect()).length, 0);
    });
    await t.mutation(m('batches'), { importId, batches: batches() });
    const changed = batches().map((b, i) =>
      i === 7
        ? {
            ...b,
            records: b.records.map((r: any, j: number) =>
              j === 0 ? { ...r, name: 'changed' } : r,
            ),
          }
        : b,
    );
    await assert.rejects(
      () => t.mutation(m('batches'), { importId, batches: changed }),
      /BATCH_CONFLICT/,
    );
    assert.equal(
      (await t.query(q('status'), { importId })).streamDigest,
      catalogPlanDigest(records),
    );
  });
  test(`${name} bulk count, card-write and UTF-8 payload limits preserve single-batch limits`, async () => {
    const t = convexTest(schema, mods),
      importId = await begin(t);
    for (const payload of [
      [],
      [...batches(), batches()[0]],
      [{ batchKey: 'oversize', records: Array(9).fill(records[0]) }],
      [{ batchKey: 'empty', records: [] }],
    ])
      await assert.rejects(
        () => t.mutation(m('batches'), { importId, batches: payload }),
        /BATCH(?:ES)?_LIMIT/,
      );
    const nineCards = Array.from({ length: 9 }, (_, i) => ({ ...records[2], id: 'nine' + i }));
    await assert.rejects(
      () => t.mutation(m('batches'), { importId, batches: batches(nineCards) }),
      /BATCHES_LIMIT/,
    );
    const text = '界'.repeat(1000),
      large = Array.from({ length: 64 }, (_, i) => ({
        kind: 'series',
        id: 'large' + i,
        gameId: 'pokemon',
        language: 'en',
        name: text,
        setName: text,
        code: text,
      }));
    assert.ok(JSON.stringify({ importId, batches: batches(large) }).length < 262144);
    assert.ok(
      new TextEncoder().encode(JSON.stringify({ importId, batches: batches(large) })).byteLength >
        262144,
    );
    await assert.rejects(
      () => t.mutation(m('batches'), { importId, batches: batches(large) }),
      /BATCHES_LIMIT/,
    );
    const fat = { ...records[0], name: 'x'.repeat(65537) };
    await assert.rejects(
      () => t.mutation(m('batches'), { importId, batches: [{ batchKey: 'fat', records: [fat] }] }),
      /BATCH_LIMIT/,
    );
    assert.equal((await t.query(q('status'), { importId })).submittedRecords, 0);
  });
}
for (const [name, schema, mods] of [
  ['legacy', legacySchema, modules],
  ['canonical', canonicalSchema, canonicalModules],
] as const)
  test(`${name} copying keeps card pages at eight and uses sixty-four for other rows and validation`, async () => {
    const t = convexTest(schema, mods);
    const data = [
      records[0],
      ...Array.from({ length: 69 }, (_, i) => ({
        kind: 'series',
        id: 'series' + i,
        gameId: 'pokemon',
        language: 'en',
        name: 'Era ' + i,
      })),
      records[1],
      ...Array.from({ length: 10 }, (_, i) => ({ ...records[2], id: 'card' + i })),
      ...Array.from({ length: 70 }, (_, i) => ({
        ...records[10],
        id: 'printing' + i,
        cardId: 'card' + (i % 10),
      })),
    ];
    const importId = await begin(t, 'pages', data);
    for (const batch of batches(data)) await t.mutation(m('batch'), { importId, ...batch });
    await t.mutation(m('validate'), { importId });
    await t.mutation(m('validate'), { importId });
    let progress = await t.query(q('status'), { importId });
    assert.equal(progress.phase, 1);
    assert.equal(progress.validated, 65);
    await finish(t, importId);
    await t.mutation(m('publish'), { importId });
    const next = await begin(t, 'copy', data);
    await t.mutation(m('carryForward'), { importId: next });
    await t.mutation(m('carryForward'), { importId: next });
    progress = await t.query(q('status'), { importId: next });
    assert.equal(progress.phase, 1);
    assert.equal(progress.carried, 65);
    await t.mutation(m('carryForward'), { importId: next });
    await t.mutation(m('carryForward'), { importId: next });
    await t.mutation(m('carryForward'), { importId: next });
    progress = await t.query(q('status'), { importId: next });
    assert.equal(progress.phase, 3);
    assert.equal(progress.carried, 79);
    await t.mutation(m('carryForward'), { importId: next });
    await t.mutation(m('carryForward'), { importId: next });
    progress = await t.query(q('status'), { importId: next });
    assert.equal(progress.phase, 4);
    assert.equal(progress.carried, 145);
  });
