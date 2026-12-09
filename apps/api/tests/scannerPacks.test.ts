import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publishScannerPack, type PackObjectStore } from '../src/storage/publishScannerPack.js';
import { parsePublishedPack, scannerPackDelivery } from '../src/storage/scannerPacks.js';
import { presignR2Get, signR2Request } from '../src/storage/r2Signing.js';
const sha = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'publish-scanner-'));
  const runtime = '{"engineVersion":"1"}';
  const contents = { 'runtime.json': runtime, 'model.onnx': 'model', 'vectors.f32': 'vectors', 'rows.json': '[]' };
  const roles = ['config', 'model', 'index', 'catalogue'];
  for (const [path, content] of Object.entries(contents)) await writeFile(join(root, path), content);
  const manifest = { schemaVersion: 1, id: 'release-1', engineVersion: '1', indexVersion: '2', catalogueVersion: 'test', languages: ['fr'], referencesComplete: false,
    assets: Object.entries(contents).map(([path, content], i) => ({ path, bytes: Buffer.byteLength(content), sha256: sha(content), role: roles[i] })) };
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest));
  const objects = new Map<string, Uint8Array>();
  const events: string[] = [];
  const store: PackObjectStore = {
    async head(key) { const data = objects.get(key); return data ? { etag: sha(data), bytes: data.length } : null; },
    async putFile(key, file) { assert.ok(!objects.has(key)); objects.set(key, await readFile(file)); events.push(`put:${key}`); },
    async verify(key, expected, bytes) { const data = objects.get(key)!; assert.equal(data.length, bytes); assert.equal(sha(data), expected); events.push(`verified:${key}`); },
    async putPointer(key, bytes, previousEtag) { assert.equal(objects.has(key) ? sha(objects.get(key)!) : null, previousEtag); objects.set(key, bytes); events.push(`activate:${key}`); },
  };
  return { root, manifest, objects, events, store, cleanup: () => rm(root, { force: true, recursive: true }) };
}
test('publishing verifies immutable assets and manifest before atomically announcing a public release', async () => {
  const f = await fixture();
  try {
    const result = await publishScannerPack(f.root, f.store, undefined, { publicBaseUrl: 'https://scanner.example.test' });
    assert.equal(result.manifestUri, 'https://scanner.example.test/scanner/packs/release-1/manifest.json');
    const activation = f.events.findIndex(x => x.startsWith('activate:'));
    assert.ok(activation > f.events.indexOf('verified:scanner/packs/release-1/runtime.json'));
    assert.ok(activation > f.events.indexOf('verified:scanner/packs/release-1/manifest.json'));
    const puts = f.events.filter(x => x.startsWith('put:')).length;
    await publishScannerPack(f.root, f.store);
    assert.equal(f.events.filter(x => x.startsWith('put:')).length, puts, 'repeat publication never rewrites versioned assets');
  } finally { await f.cleanup(); }
});
test('corrupt local or remote assets and failed verification never update latest', async () => {
  const f = await fixture();
  try {
    f.store.verify = async () => { throw new Error('public verification failed'); };
    await assert.rejects(publishScannerPack(f.root, f.store), /verification failed/);
    assert.ok(!f.objects.has('scanner/packs/latest.json'));
    await writeFile(join(f.root, 'runtime.json'), 'altered');
    const events = f.events.length;
    await assert.rejects(publishScannerPack(f.root, f.store), /Invalid local pack/);
    assert.equal(f.events.length, events, 'all local files are checked before any write');
  } finally { await f.cleanup(); }
});
test('delivery verifies latest manifest hash and signs only declared immutable objects', async () => {
  const f = await fixture();
  try {
    await publishScannerPack(f.root, f.store);
    const signed: string[] = [];
    const deps = { read: async (key: string) => f.objects.has(key) ? new Response(f.objects.get(key)! as BodyInit) : new Response(null, { status: 404 }),
      presign: (key: string) => { signed.push(key); return `https://scanner.example.test/${key}?signature=temporary`; } };
    const delivery = await scannerPackDelivery(deps, new Date('2026-12-09T12:00:00Z'));
    assert.equal(delivery?.releaseId, 'release-1');
    assert.deepEqual(signed, ['scanner/packs/release-1/manifest.json', ...f.manifest.assets.map(a => `scanner/packs/release-1/${a.path}`)]);
    assert.equal(delivery?.expiresAt, '2026-12-09T14:00:00.000Z');
    f.objects.set('scanner/packs/release-1/manifest.json', Buffer.from('{}'));
    await assert.rejects(scannerPackDelivery(deps), /MANIFEST_CORRUPT/);
    assert.throws(() => parsePublishedPack({ ...f.manifest, assets: [{ ...f.manifest.assets[0], path: '../../private-file' }] }));
    assert.equal(await scannerPackDelivery({ ...deps, read: async () => new Response(null, { status: 404 }) }), null);
  } finally { await f.cleanup(); }
});
test('R2 object signatures encode paths, bind write conditions and never expose the signing secret', () => {
  const config = { endpoint: 'https://account.r2.cloudflarestorage.com', bucket: 'scanner', accessKeyId: 'identifier', secretAccessKey: 'secret-only-on-server' };
  const now = new Date('2026-12-09T12:00:00Z');
  const url = new URL(presignR2Get(config, 'scanner/packs/a b/model.onnx', 7200, now));
  assert.equal(url.pathname, '/scanner/scanner/packs/a%20b/model.onnx');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '7200');
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.equal(url.searchParams.get('X-Amz-Signature')?.length, 64);
  assert.ok(!url.href.includes(config.secretAccessKey));
  const request = signR2Request(config, 'PUT', 'scanner/packs/v1/runtime.json', sha('{}'), { 'if-none-match': '*' }, now);
  assert.match(request.headers.Authorization, /SignedHeaders=host;if-none-match;x-amz-content-sha256;x-amz-date/);
  assert.equal(request.headers['if-none-match'], '*');
  assert.throws(() => presignR2Get(config, 'x', 604801, now));
});
