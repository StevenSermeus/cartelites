import { catalogPlanDigest } from '../shared/catalogDigest';
import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import legacySchema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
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
const manifest = (version: string) => ({
  expectedRecords: 25,
  expectedBatches: 4,
  sourceId: 'pokemon',
  gameId: 'pokemon',
  version,
  checksum: catalogPlanDigest(records),
  attribution: 'CardCorpus test fixtures',
  languages: ['en', 'ja', 'zh-Hans', 'zh-Hant'],
});
const records: any[] = [
  { kind: 'game', id: 'pokemon', gameId: 'pokemon', name: 'Pokémon' },
  ...['en', 'ja', 'zh-Hans', 'zh-Hant'].flatMap((language) => [
    {
      kind: 'series',
      id: 'series:' + language,
      gameId: 'pokemon',
      language,
      name: 'Scarlet & Violet',
    },
    {
      kind: 'set',
      id: 'set:' + language,
      gameId: 'pokemon',
      language,
      name: 'Promo Collection',
      seriesId: 'series:' + language,
      category: 'promo',
      code: 'SVP',
    },
    {
      kind: 'card',
      id: 'card:' + language,
      gameId: 'pokemon',
      language,
      name:
        language === 'ja'
          ? 'ピカチュウ'
          : language === 'zh-Hans'
            ? '皮卡丘 简体'
            : language === 'zh-Hant'
              ? '皮卡丘 繁體'
              : 'Pikachu',
      setId: 'set:' + language,
      setName: 'Promo Collection',
      code: 'SVP',
      number: '001',
      assetId: 'asset:' + language,
      defaultPrintingId: 'printing:' + language,
    },
    {
      kind: 'printing',
      id: 'printing:' + language,
      gameId: 'pokemon',
      language,
      name: 'Pikachu normal',
      cardId: 'card:' + language,
      setId: 'set:' + language,
      variant: 'normal',
      assetId: 'asset:' + language,
    },
    {
      kind: 'asset',
      id: 'asset:' + language,
      gameId: 'pokemon',
      language,
      printingId: 'printing:' + language,
      imageId: 'image1',
      imageTemplate: 'https://img.cardcorpus.com/s1/{width}/{id}.avif',
      imageSizes: [240, 480, 960],
      imageStatus: 'own',
      attribution: 'CardCorpus',
    },
    {
      kind: 'externalRef',
      id: 'external:' + language,
      gameId: 'pokemon',
      language,
      provider: 'cardcorpus',
      externalId: '["set","card"]',
      targetKind: 'printing',
      targetId: 'printing:' + language,
      verified: true,
    },
  ]),
];
async function begin(t: any, version = '1') {
  return (
    await t.mutation(m('begin'), {
      ...manifest(version),
      ...(version !== '1'
        ? {
            expectedRecords: 1,
            expectedBatches: 1,
            checksum: catalogPlanDigest(
              version === '2'
                ? [{ ...records[0], name: 'Pokémon updated' }]
                : version === '3'
                  ? [
                      {
                        kind: 'card',
                        gameId: 'pokemon',
                        id: 'bad',
                        language: 'en',
                        name: 'Missing set',
                        setId: 'absent',
                      },
                    ]
                  : [records[0]],
            ),
          }
        : {}),
    })
  ).importId;
}
async function carry(t: any, importId: string) {
  for (let i = 0; i < 100; i++) {
    if ((await t.mutation(m('carryForward'), { importId })).complete) return;
  }
  throw Error('carry did not finish');
}
async function batch(t: any, importId: string, data = records) {
  for (let i = 0; i < data.length; i += 8)
    await t.mutation(m('batch'), { importId, batchKey: String(i), records: data.slice(i, i + 8) });
}
async function validate(t: any, importId: string) {
  for (let i = 0; i < 100; i++) {
    if ((await t.mutation(m('validate'), { importId })).complete) return;
  }
  throw Error('validate did not finish');
}
async function publish(t: any, importId: string) {
  await validate(t, importId);
  return t.mutation(m('publish'), { importId });
}
for (const [label, schema, mods] of [
  ['legacy', legacySchema, modules],
  ['canonical', canonicalSchema, canonicalModules],
] as const) {
  test(`${label} borrowed image reports donor language without changing card language`, async () => {
    const t = convexTest(schema, mods);
    const importId = await begin(t); await batch(t, importId); await publish(t, importId);
    await t.run(async ctx => {
      const asset = await ctx.db.query('catalogAssets').filter(q => q.eq(q.field('id'), 'asset:ja')).first();
      assert.ok(asset);
      await ctx.db.patch(asset._id, { imageStatus: 'borrowed', borrowedFromPrintingId: 'printing:en' });
    });
    const page = await t.query(q('detail'), { gameId: 'pokemon', language: 'ja', kind: 'card', id: 'card:ja' });
    assert.equal(page.item.language, 'ja');
    assert.equal(page.item.imageLanguage, 'en');
    assert.equal(page.items[0].imageLanguage, 'en');
  });
  test(`${label} browse sorts releases globally and derives era starts before pagination`, async () => {
    const t = convexTest(schema, mods);
    await t.run(async (ctx) => {
      await ctx.db.insert('catalogSources', { id: 'pokemon', gameId: 'pokemon', attribution: 'test', languages: ['fr'], publishedGeneration: 'dates', publishedVersion: '1', updatedAt: 0 });
      const common = { generation: 'dates', sourceId: 'pokemon', digest: 'test', gameId: 'pokemon', language: 'fr' };
      for (const id of ['old', 'new', 'unknown']) {
        await ctx.db.insert('catalogSeries', { ...common, kind: 'series', id, name: id });
      }
      for (const record of [
        { id: 'a', seriesId: 'old', releaseDate: '2000-02', category: 'expansion' },
        { id: 'z', seriesId: 'new', releaseDate: '2025-01-01', category: 'expansion' },
        { id: 'b', seriesId: 'old', releaseDate: '2026-01-01', category: 'promo' },
        { id: 'c', seriesId: 'unknown', category: 'expansion' },
      ]) await ctx.db.insert('catalogSets', { ...common, kind: 'set', name: record.id, ...record });
    });
    const args = { gameId: 'pokemon', language: 'fr', kind: 'set', size: 2 };
    const first = await t.query(q('browse'), args);
    assert.deepEqual(first.items.map((row: any) => row.id), ['b', 'z']);
    const second = await t.query(q('browse'), { ...args, cursor: first.nextCursor });
    assert.deepEqual(second.items.map((row: any) => row.id), ['a', 'c']);
    assert.equal(second.nextCursor, null);
    await assert.rejects(t.query(q('browse'), { ...args, seriesId: 'old', cursor: first.nextCursor }), /CATALOG_INVALID_CURSOR/);
    const filtered = await t.query(q('browse'), { ...args, category: 'expansion' });
    assert.deepEqual(filtered.items.map((row: any) => row.id), ['z', 'a']);
    const eras = await t.query(q('browse'), { ...args, kind: 'series', size: 24 });
    assert.deepEqual(eras.items.map((row: any) => row.id), ['new', 'old', 'unknown']);
    assert.equal(eras.items[1].releaseDate, '2000-02');
    assert.equal(eras.items[1].releaseDateInferred, true);
  });
  test(`${label} catalog without published data is not initialized, not unavailable or empty`, async () => {
    const t = convexTest(schema, mods);
    assert.deepEqual(await t.query(q('games'), {}), {status:'not_initialized',items:[]});
    const args = {gameId:'pokemon',language:'fr'};
    for (const [operation,extra] of [
      ['search',{query:'Pikachu'}],
      ['browse',{kind:'series'}],
      ['detail',{kind:'card',id:'unknown-card'}],
      ['resolve',{provider:'cardcorpus',externalId:'unknown-card'}],
    ] as const) {
      const result = await t.query(q(operation), {...args,...extra});
      assert.equal(result.status,'not_initialized');
      assert.equal(result.version,undefined);
    }
    await begin(t);
    assert.deepEqual(await t.query(q('games'), {}), {status:'not_initialized',items:[]});
  });
  test(`${label} catalog imports resume and publish atomically, preserving missing and historical records`, async () => {
    const t = convexTest(schema, mods),
      importId = await begin(t);
    assert.equal(await begin(t), importId);
    await assert.rejects(
      () => t.mutation(m('begin'), { ...manifest('1'), checksum: 'b'.repeat(64) }),
      /VERSION_CONFLICT/,
    );
    assert.equal(
      (await t.query(q('search'), { gameId: 'pokemon', language: 'en' })).status,
      'not_initialized',
    );
    await batch(t, importId);
    const replay = await t.mutation(m('batch'), {
      importId,
      batchKey: '0',
      records: records.slice(0, 8),
    });
    assert.equal(replay.replayed, true);
    await assert.rejects(
      () => t.mutation(m('batch'), { importId, batchKey: '0', records: [records[0]] }),
      /BATCH_CONFLICT/,
    );
    await assert.rejects(
      () =>
        t.mutation(m('batch'), {
          importId,
          batchKey: 'changed',
          records: [{ ...records[0], name: 'Changed' }],
        }),
      /DUPLICATE_CONFLICT/,
    );
    await assert.rejects(() => t.mutation(m('publish'), { importId }), /NOT_VALIDATED/);
    await publish(t, importId);
    const set = await t.query(q('detail'), {
      gameId: 'pokemon',
      language: 'en',
      kind: 'set',
      id: 'set:en',
    });
    assert.equal(set.item.checklistCount, 1);
    assert.equal(set.item.printingCount, 1);
    const before = await t.query(q('search'), { gameId: 'pokemon', language: 'en' });
    assert.equal(before.items[0].id, 'card:en');
    assert.equal(before.items[0].imageTemplate, 'https://img.cardcorpus.com/s1/{width}/{id}.avif');
    const next = await begin(t, '2');
    await carry(t, next);
    await batch(t, next, [{ ...records[0], name: 'Pokémon updated' }]);
    assert.deepEqual(await t.query(q('search'), { gameId: 'pokemon', language: 'en' }), before);
    await publish(t, next);
    assert.equal((await t.query(q('status'),{importId})).currentlyPublished,false);
    assert.equal((await t.mutation(m('publish'),{importId})).published,false);
    assert.equal(
      (await t.query(q('search'), { gameId: 'pokemon', language: 'en' })).items[0].id,
      'card:en',
    );
    const counts = await t.run((ctx) => ctx.db.query('catalogCards').collect());
    assert.equal(counts.length, 8);
    const bad = await begin(t, '3');
    await carry(t, bad);
    await batch(t, bad, [
      {
        kind: 'card',
        gameId: 'pokemon',
        id: 'bad',
        language: 'en',
        name: 'Missing set',
        setId: 'absent',
      },
    ]);
    await assert.rejects(() => validate(t, bad), /DANGLING_REFERENCE/);
    assert.equal((await t.query(q('search'), { gameId: 'pokemon', language: 'en' })).version, '2');
  });
  test(`${label} catalog multilingual indexed queries, pagination, mappings and bounds require no network`, async () => {
    const t = convexTest(schema, mods),
      importId = await begin(t);
    await batch(t, importId);
    await publish(t, importId);
    for (const [language, query] of [
      ['en', 'Pikach SVP 001'],
      ['en','SVP001'],
      ['ja', 'ピカチュウ 001'],
      ['zh-Hans', '皮卡丘 简体'],
      ['zh-Hant', '皮卡丘 繁體'],
    ]) {
      const result = await t.query(q('search'), { gameId: 'pokemon', language, query, size: 1 });
      assert.equal(result.items.length, 1);
      assert.equal(result.items[0].language, language);
    }
    assert.equal(
      (await t.query(q('search'), { gameId: 'pokemon', language: 'zh-Hans', query: '繁體' }))
        .status,
      'empty',
    );
    assert.equal(
      (await t.query(q('search'), { gameId: 'pokemon', language: 'zh' })).status,
      'unsupported',
    );
    assert.equal(
      (await t.query(q('search'), { gameId: 'pokemon', language: 'en', query: 'SVP 999' })).items
        .length,
      0,
    );
    await assert.rejects(
      () => t.query(q('search'), { gameId: 'pokemon', language: 'en', size: 49 }),
      /INVALID_QUERY/,
    );
    assert.equal((await t.query(q('search'),{gameId:'pokemon',language:'en',query:'!!!'})).status,'empty');
    const resolved = await t.query(q('resolve'), {
      gameId: 'pokemon',
      language: 'en',
      provider: 'cardcorpus',
      externalId: '["set","card"]',
    });
    assert.equal(resolved.item.id, 'printing:en');
    const detail = await t.query(q('detail'), {
      gameId: 'pokemon',
      language: 'en',
      kind: 'card',
      id: 'card:en',
    });
    assert.equal(detail.items.length, 1);
    assert.equal(detail.items[0].variant, 'normal');
    assert.equal(
      (
        await t.query(q('detail'), {
          gameId: 'pokemon',
          language: 'ja',
          kind: 'card',
          id: 'card:en',
        })
      ).item,
      null,
    );
    assert.equal(JSON.stringify(detail).includes('generation'), false);
    assert.equal(JSON.stringify(detail).includes('_creationTime'), false);
  });
  test(`${label} malformed, oversize and conflicting duplicate inputs are atomic`, async () => {
    const t = convexTest(schema, mods),
      importId = await begin(t);
    await assert.rejects(
      () =>
        t.mutation(m('batch'), { importId, batchKey: 'large', records: Array(9).fill(records[0]) }),
      /BATCH_LIMIT/,
    );
    await assert.rejects(
      () =>
        t.mutation(m('batch'), { importId, batchKey: 'dupe', records: [records[0], records[0]] }),
      /DUPLICATE_RECORD/,
    );
    await assert.rejects(
      () =>
        t.mutation(m('batch'), {
          importId,
          batchKey: 'bad',
          records: [
            records[0],
            {
              kind: 'asset',
              gameId: 'pokemon',
              id: 'asset',
              language: 'en',
              attribution: 'x',
              imageStatus: 'own',
              imageId: 'x',
              imageTemplate: 'https://evil.example/x',
            },
          ],
        }),
      /IMAGE_URL/,
    );
    assert.equal((await t.run((ctx) => ctx.db.query('catalogGames').collect())).length, 0);
  });
}
test('partial import cannot publish; independently staged revisions use optimistic publication guard', async () => {
  const t = convexTest(legacySchema, modules),
    first = await begin(t);
  await t.mutation(m('batch'), { importId: first, batchKey: '0', records: records.slice(0, 8) });
  await assert.rejects(() => validate(t, first), /IMPORT_INCOMPLETE/);
  await assert.rejects(() => t.mutation(m('publish'), { importId: first }), /NOT_VALIDATED/);
  await batch(t, first);
  await publish(t, first);
  const a = await begin(t, 'a'),
    b = await begin(t, 'b');
  await carry(t, a);
  await carry(t, b);
  await batch(t, a, [records[0]]);
  await batch(t, b, [records[0]]);
  await publish(t, a);
  await validate(t, b);
  await assert.rejects(() => t.mutation(m('publish'), { importId: b }), /PUBLICATION_CONFLICT/);
  assert.equal((await t.query(q('games'), {})).items[0].version, 'a');
});
test('bounded search pagination preserves matching candidates and distinct external mappings stay ambiguous', async () => {
  const t = convexTest(legacySchema, modules);
  const data = [
    ...records,
    ...Array.from({ length: 15 }, (_, i) => ({
      kind: 'card',
      id: 'extra:' + String(i).padStart(2, '0'),
      gameId: 'pokemon',
      language: 'en',
      name: 'Pikachu',
      setId: 'set:en',
      setName: 'Promo Collection',
      number: String(i + 2),
    })),
    {
      ...records.find((r) => r.kind === 'externalRef' && r.language === 'en'),
      id: 'external:ambiguous',
    },
  ];
  const { importId } = await t.mutation(m('begin'), {
    ...manifest('many'),
    checksum: catalogPlanDigest(data),
    expectedRecords: data.length,
    expectedBatches: Math.ceil(data.length / 8),
  });
  await batch(t, importId, data);
  await publish(t, importId);
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('UPSTREAM_BLOCKED');
  };
  try {
    let cursor = null;
    const ids: string[] = [];
    let requests = 0;
    do {
      const page = await t.query(q('search'), {
        gameId: 'pokemon',
        language: 'en',
        query: 'Pikachu',
        setId: 'set:en',
        size: 3,
        cursor,
      });
      assert.ok(page.items.length <= 3);
      ids.push(...page.items.map((r: any) => r.id));
      cursor = page.nextCursor;
      assert.ok(++requests < 20);
    } while (cursor);
    assert.equal(ids.length, 16);
    assert.equal(new Set(ids).size, 16);
    const map = await t.query(q('resolve'), {
      gameId: 'pokemon',
      language: 'en',
      provider: 'cardcorpus',
      externalId: '["set","card"]',
    });
    assert.equal(map.status, 'ambiguous');
    const set = await t.query(q('detail'), {
      gameId: 'pokemon',
      language: 'en',
      kind: 'set',
      id: 'set:en',
      size: 2,
    });
    assert.equal(set.item.checklistCount, 16);
    assert.equal(set.item.printingCount, 1);
    assert.equal(set.items.length, 2);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});
test('checksum mismatch refuses validated publication even with exact manifest counts', async () => {
  const t = convexTest(legacySchema, modules);
  const { importId } = await t.mutation(m('begin'), {
    ...manifest('wrong-digest'),
    checksum: 'f'.repeat(64),
  });
  await batch(t, importId);
  await assert.rejects(() => validate(t, importId), /CHECKSUM_MISMATCH/);
  assert.equal((await t.query(q('games'), {})).status, 'not_initialized');
});
