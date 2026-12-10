import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pokemonPlan } from '../scripts/catalog/pokemon';
import { riftboundPlan } from '../scripts/catalog/riftbound';
import { executePlan } from '../scripts/catalog/import';
import { readSnapshot, sha256, safePath } from '../scripts/catalog/snapshot';
function fixture() {
  const set = 'japanese/base';
  const files: Record<string, any> = {
    'pokemon.json': {speciesCount:1,species:[{dex:25,name:'Pikachu',names:{en:'Pikachu',fr:'Pikachu',ja:'ピカチュウ'}}]},
    'index.json': {
      pictures: {
        sized: 'https://img.cardcorpus.com/s1/{width}/{id}.avif',
        widths: [240, 480, 960],
      },
      catalogs: [{ id: 'japanese' }],
    },
    'sets/japanese.json': { catalog: 'japanese', sets: [{ id: set }] },
    [`sets/${set}.json`]: {
      id: set,
      catalog: 'japanese',
      name: '基本',
      language: 'ja',
      type: 'expansion',
      code: 'BS',
      era: { id: 'japanese/original', name: 'Original' },
      cards: [
        {
          id: '1',
          set,
          name: 'ピカチュウ',
          species: [{id:25,name:'Pikachu'}],
          language: 'ja',
          number: { printed: '001/102' },
          defaultVariant: 'normal',
          picture: { front: { image: 'a'.repeat(32), of: { set, card: '1', id: 'normal' } } },
          variants: [
            { id: 'normal', name: 'Normal', picture: { front: { image: 'a'.repeat(32) } } },
            {
              id: 'reverse',
              name: 'Reverse',
              picture: { front: { image: 'a'.repeat(32), of: { set, card: '1', id: 'normal' } } },
            },
          ],
        },
      ],
    },
  };
  return {
    files,
    snapshot: {
      manifest: {
        revision: 'a'.repeat(40),
        source: 'pinned',
        attribution: 'CardCorpus CC BY 4.0',
        complete: true,
        catalogs: [],
        files: {},
      },
      load: async (path: string) => {
        if (!files[path]) throw Error('Missing fixture ' + path);
        return structuredClone(files[path]);
      },
    },
  };
}
test('Pokemon stable cards/printings and explicit stand-in image ownership, no network', async () => {
  const { snapshot } = fixture();
  const previous = global.fetch;
  global.fetch = async () => {
    throw Error('UPSTREAM_BLOCKED');
  };
  try {
    const a = await pokemonPlan(snapshot),
      b = await pokemonPlan(snapshot);
    assert.deepEqual(a, b);
    assert.equal(a.report.counts.card, 1);
    assert.equal(a.report.counts.printing, 2);
    const assets = a.records.filter((r) => r.kind === 'asset');
    assert.equal(assets.filter((r) => r.imageStatus === 'borrowed').length, 1);
    assert.ok(assets.find((r) => r.imageStatus === 'borrowed')?.borrowedFromPrintingId);
    assert.ok(
      assets.every((r) => r.imageTemplate === 'https://img.cardcorpus.com/s1/{width}/{id}.avif'),
    );
    assert.deepEqual(a.languages, ['ja']);
  } finally {
    global.fetch = previous;
  }
});
test('Pokemon rejects invalid references, duplicate cards, bad templates', async () => {
  for (const scenario of ['reference', 'duplicate', 'template']) {
    const f = fixture();
    if (scenario === 'reference') f.files['sets/japanese/base.json'].cards[0].set = 'other';
    if (scenario === 'duplicate')
      f.files['sets/japanese/base.json'].cards.push(f.files['sets/japanese/base.json'].cards[0]);
    if (scenario === 'template')
      f.files['index.json'].pictures.sized = 'https://evil.example/{width}/{id}.avif';
    await assert.rejects(() => pokemonPlan(f.snapshot));
  }
});
test('snapshot integrity and safe path refuse tampering and incomplete input', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'catalog-test-'));
  const content = '{"catalog":true}';
  await writeFile(join(dir, 'index.json'), content);
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      revision: 'a'.repeat(40),
      attribution: 'source',
      complete: true,
      files: { 'index.json': sha256(content) },
    }),
  );
  const snapshot = await readSnapshot(dir);
  assert.deepEqual(await snapshot.load('index.json'), { catalog: true });
  await writeFile(join(dir, 'index.json'), '{}');
  await assert.rejects(() => snapshot.load('index.json'), /CHECKSUM/);
  assert.throws(() => safePath('../private'));
  assert.throws(() => safePath('/absolute'));
});
test('driver stages bounded batches, resumes from server and never publishes implicitly', async () => {
  const plan = await pokemonPlan(fixture().snapshot);
  const seen = new Map<string, any>();
  let status = 'staging';
  let published = false;
  let fail = true;
  const call = async (name: string, args: any): Promise<any> => {
    if (name === 'begin') {
      assert.equal(args.expectedRecords, plan.records.length);
      return { importId: 'test', status };
    }
    if (name === 'batch') {
      assert.ok(args.records.length <= 8);
      if (args.batchKey === '1' && fail) {
        fail = false;
        throw Error('disconnect');
      }
      const old = seen.get(args.batchKey);
      if (old) assert.deepEqual(args.records, old);
      seen.set(args.batchKey, args.records);
      return {};
    }
    if (name === 'status') return { status };
    if (name === 'validate') {
      status = 'ready';
      return {};
    }
    if (name === 'publish') {
      published = true;
      status = 'published';
      return {};
    }
    throw Error(name);
  };
  await assert.rejects(() => executePlan(plan, call), /disconnect/);
  assert.equal(published, false);
  await executePlan(plan, call);
  assert.equal(published, false);
  assert.equal([...seen.values()].flat().length, plan.records.length);
  await executePlan(plan, call, true);
  assert.equal(published, true);
});
test('Riftbound preserves promo numbers and distinct Chinese scripts, rejects unknown languages', () => {
  const raw = {
    sets: [{ id: 's', name: 'Origins' }],
    cards: { c: { name: 'Card' } },
    printings: {
      a: {
        setId: 's',
        cardId: 'c',
        language: 'SC',
        shortCode: '1',
        publicCode: '1/10',
        printedName: '卡',
      },
      b: {
        setId: 's',
        cardId: 'c',
        language: 'SC',
        shortCode: '1',
        publicCode: '1/10-P',
        printedName: '卡',
      },
      c: {
        setId: 's',
        cardId: 'c',
        language: 'TC',
        shortCode: '1',
        publicCode: '1/10',
        printedName: '卡',
      },
    },
  };
  const plan = riftboundPlan(raw, 'a'.repeat(64), 'OpenRift');
  assert.equal(plan.records.filter((x) => x.kind === 'card').length, 3);
  assert.deepEqual(plan.languages, ['zh-Hans', 'zh-Hant']);
  raw.printings.a.language = 'ZH';
  assert.throws(() => riftboundPlan(raw, 'a'.repeat(64), 'OpenRift'), /UNSUPPORTED/);
});
test('SHA-256 and chained plan digest match Node crypto across unicode and block boundaries', async () => {
  const { sha256Text, catalogPlanDigest } = await import('../../../convex/shared/catalogDigest');
  for (const text of [
    '',
    'abc',
    '皮卡丘'.repeat(100),
    'a'.repeat(64),
    'a'.repeat(55),
    'a'.repeat(56),
  ])
    assert.equal(sha256Text(text), sha256(text));
  const plan = await pokemonPlan(fixture().snapshot);
  assert.equal(catalogPlanDigest(plan.records), plan.checksum);
  const f = fixture();
  f.files['sets/japanese/base.json'].cards[0].name = 'Changed';
  const corrected = await pokemonPlan(f.snapshot);
  assert.notEqual(corrected.version, plan.version);
});
