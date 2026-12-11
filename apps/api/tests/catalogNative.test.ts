import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeNativePlan, nativeManifests, nativeDocumentDigest, nativeTables } from '../scripts/catalog/native';
import { catalogBatchDigest, emptyCatalogDigest, canonicalCatalogRecord, compactCatalogDigest } from '../../../convex/shared/catalogDigest';

const target = { url: 'http://127.0.0.1:3210', adminKey: 'secret-never-written' };
const plan: any = {
  sourceId: 'native-test', gameId: 'pokemon', version: 'v1', checksum: 'a'.repeat(64),
  languages: ['ja'], attribution: 'fixture', report: {}, records: [
    { kind: 'card', id: 'card:1', gameId: 'pokemon', setId: 'set:1', language: 'ja', name: 'ピカチュウ', number: '001' },
    { kind: 'game', id: 'pokemon', gameId: 'pokemon', name: 'Pokémon' },
    { kind: 'set', id: 'set:1', gameId: 'pokemon', language: 'ja', name: '基本' },
  ],
};
function driver() {
  const state: any = { status: 'native', nativeAudited: false, validated: 0 };
  const calls: string[] = [];
  const call = async (name: string, args: any) => {
    calls.push(name);
    if (name === 'nativeBegin') return { importId: 'generation-test', status: state.status };
    if (name === 'status') return { ...state };
    if (name === 'nativeAudit') { state.nativeAudited = true; state.status = 'staging'; }
    if (name === 'validate') { state.status = 'ready'; state.validated = plan.records.length; }
    if (name === 'publish') state.status = 'published';
    return {};
  };
  return { state, calls, call };
}
const directory = () => mkdtemp(join(tmpdir(), 'catalog-native-test-'));

test('native manifest digest matches backend wire hash and deterministic sorted input', () => {
  const document = { term: '日本語', language: 'ja', cardId: 'x', setId: 'y' };
  assert.equal(nativeDocumentDigest(emptyCatalogDigest, document), catalogBatchDigest(emptyCatalogDigest, [document]));
  const manifest = nativeManifests(plan);
  assert.deepEqual(manifest, nativeManifests({ ...plan, records: [...plan.records].reverse() }));
  assert.equal(manifest.length, nativeTables.length);
  assert.equal(manifest.find(row => row.table === 'catalogCards')?.count, 1);
  assert.ok(manifest.find(row => row.table === 'catalogSearchTerms')!.count > 0);
  assert.throws(() => nativeManifests({ ...plan, records: [...plan.records, plan.records[0]] }), /DUPLICATE_ENTITY/);
});

test('native JSONL contains only catalog rows, persists receipts without credentials, validates before publish', async () => {
  const dir = await directory(), backend = driver(), imported: string[] = [];
  const result = await executeNativePlan(plan, backend.call, target, dir, true, {
    importTable: async (table, file) => {
      imported.push(table);
      const rows = (await readFile(file, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
      assert.ok(rows.every(row => row.generation === 'generation-test'));
      if (table !== 'catalogSearchTerms') assert.ok(rows.every(row => row.sourceId === plan.sourceId && /^sha256:[a-f0-9]{64}$/.test(row.digest)));
      else assert.ok(rows.every(row => row.language === 'ja'));
    },
  });
  assert.equal(result.status, 'published');
  assert.deepEqual(imported, ['catalogGames', 'catalogSets', 'catalogCards', 'catalogSearchTerms']);
  assert.ok(backend.calls.indexOf('nativeAudit') < backend.calls.indexOf('validate'));
  assert.ok(backend.calls.indexOf('validate') < backend.calls.indexOf('publish'));
  assert.ok(!(await readFile(join(dir, 'native-receipt.json'), 'utf8')).includes(target.adminKey));
  const repeat = await executeNativePlan(plan, backend.call, target, dir, true, {
    importTable: async () => { throw Error('must not append twice'); },
  });
  assert.equal(repeat.replayed, true);
});

test('stage then publish reuses completed native tables and does not append twice', async () => {
  const dir = await directory(), backend = driver();
  const staged = await executeNativePlan(plan, backend.call, target, dir, false, { importTable: async () => {} });
  assert.equal(staged.status, 'ready');
  const result = await executeNativePlan(plan, backend.call, target, dir, true, { importTable: async () => { throw Error('duplicate'); } });
  assert.equal(result.status, 'published');
  assert.equal(backend.calls.filter(name => name === 'nativeAudit').length, 1);
});

test('failed append stays uncertain and cannot be replayed or published', async () => {
  const dir = await directory(), backend = driver();
  await assert.rejects(executeNativePlan(plan, backend.call, target, dir, true, { importTable: async () => { throw Error('interrupted'); } }), /interrupted/);
  assert.ok(!backend.calls.includes('publish'));
  const receipt = JSON.parse(await readFile(join(dir, 'native-receipt.json'), 'utf8'));
  assert.equal(receipt.tables.catalogGames, 'started');
  await assert.rejects(executeNativePlan(plan, backend.call, target, dir, true, { importTable: async () => { throw Error('must not retry'); } }), /NATIVE_APPEND_UNCERTAIN/);
});

test('native target mismatch and concurrent invocations fail closed', async () => {
  const dir = await directory(), backend = driver();
  await mkdir(join(dir, '.native-lock'));
  await assert.rejects(executeNativePlan(plan, backend.call, target, dir), /NATIVE_IMPORT_LOCKED/);
  const other = await directory();
  await executeNativePlan(plan, backend.call, target, other, false, { importTable: async () => {} });
  await assert.rejects(executeNativePlan(plan, backend.call, { ...target, url: 'https://other.invalid' }, other), /NATIVE_RECEIPT_MISMATCH/);
});

test('native isolated CLI directory rejects ambient dotenv before starting backend work', async () => {
  const dir = await directory(), backend = driver();
  await writeFile(join(dir, '.env.local'), 'CONVEX_DEPLOYMENT=wrong-target');
  await assert.rejects(executeNativePlan(plan, backend.call, target, dir), /NATIVE_DIRECTORY_CONTAINS_ENV/);
  assert.equal(backend.calls.length, 0);
});

test('native search terms follow UTF-8 index ordering for supplementary Han', async () => {
  const dir = await directory(), backend = driver();
  const multilingual = { ...plan, records: plan.records.map((row: any) => row.kind === 'card' ? { ...row, name: '𠀀﨎', number: undefined } : row) };
  let terms: string[] = [];
  await executeNativePlan(multilingual, backend.call, target, dir, false, {
    importTable: async (table, file) => {
      if (table === 'catalogSearchTerms') terms = (await readFile(file, 'utf8')).trim().split('\n').map(line => JSON.parse(line).term);
    },
  });
  assert.deepEqual(terms, ['﨎', '𠀀']);
});

test('native compact documents preserve the legacy manifest wire digest',()=>{
 const record=plan.records[0];
 const legacy={...record,sourceId:plan.sourceId,digest:canonicalCatalogRecord(record)};
 const compact={...legacy,digest:compactCatalogDigest(legacy.digest)};
 assert.equal(nativeDocumentDigest(emptyCatalogDigest,compact),catalogBatchDigest(emptyCatalogDigest,[legacy]));
 assert.equal(nativeDocumentDigest(emptyCatalogDigest,compact),nativeDocumentDigest(emptyCatalogDigest,legacy));
});
