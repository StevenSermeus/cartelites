import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rename, rm, stat, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { createScannerPacks, parsePackManifest, packSourceUri, type PackStorage } from '../src/features/scanner/packs/core';

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'scanner-packs-'));
  const storage: PackStorage = {
    rootUri: pathToFileURL(join(root, 'installed')).href,
    async mkdir(p) { await mkdir(join(root, 'installed', p), { recursive: true }); },
    async list(p) { return readdir(join(root, 'installed', p)); },
    async read(p) { return readFile(join(root, 'installed', p), 'utf8'); },
    async write(p, value) { await writeFile(join(root, 'installed', p), value); },
    async move(a, b) { await rename(join(root, 'installed', a), join(root, 'installed', b)); },
    async remove(p) { await rm(join(root, 'installed', p), { recursive: true, force: true }); },
    async stat(p) { try { return { bytes: (await stat(join(root, 'installed', p))).size }; } catch { return null; } },
    async sha256(p) { return createHash('sha256').update(await readFile(join(root, 'installed', p))).digest('hex'); },
    async copyFrom(uri, p) { await copyFile(fileURLToPath(uri), join(root, 'installed', p)); },
    async freeBytes() { return 1000000000; }, uniqueId: randomUUID,
  };
  async function release(id: string) {
    const source = join(root, id);
    await mkdir(source);
    const contents = { 'runtime.json': '{}', 'model.onnx': `model-${id}`, 'index.f32': 'floats', 'rows.json': '[]' };
    const roles = ['config', 'model', 'index', 'catalogue'];
    const assets = Object.entries(contents).map(([path, text], i) => ({ path, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex'), role: roles[i] }));
    for (const [path, content] of Object.entries(contents)) await writeFile(join(source, path), content);
    const manifest = { schemaVersion: 1, id, engineVersion: '1', indexVersion: '2', catalogueVersion: 'test', languages: ['en'], referencesComplete: false, assets };
    await writeFile(join(source, 'manifest.json'), JSON.stringify(manifest));
    return { uri: pathToFileURL(join(source, 'manifest.json')).href, source, manifest };
  }
  return { root, storage, release, packs: createScannerPacks(storage), clean: () => rm(root, { recursive: true, force: true }) };
}

test('a verified pack survives restart and rollback switches to the previous verified release', async () => {
  const s = await setup();
  try {
    const one = await s.release('v1');
    const two = await s.release('v2');
    const progress: number[] = [];
    await s.packs.install(one.uri, p => progress.push(p.completed));
    await s.packs.install(two.uri);
    const restarted = createScannerPacks(s.storage);
    assert.equal((await restarted.getActive())?.manifest.id, 'v2');
    assert.equal((await restarted.rollback()).manifest.id, 'v1');
    assert.equal((await restarted.status()).previous?.manifest.id, 'v2');
    assert.equal(progress.at(-1), one.manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0));
    assert.ok(progress.every((value, index) => index === 0 || value >= progress[index - 1]));
    await restarted.verifyActive();
  } finally { await s.clean(); }
});
test('corrupt update preserves active and verified staging files but removes the invalid asset', async () => {
  const s = await setup();
  try {
    await s.packs.install((await s.release('good')).uri);
    const bad = await s.release('bad');
    await writeFile(join(bad.source, 'model.onnx'), 'corrupt');
    await assert.rejects(s.packs.install(bad.uri), /vérification/);
    assert.equal((await s.packs.getActive())?.manifest.id, 'good');
    const [stage] = await readdir(join(s.root, 'installed/staging'));
    assert.match(stage, /^[a-f0-9]{64}$/);
    assert.equal(await readFile(join(s.root, 'installed/staging', stage, 'runtime.json'), 'utf8'), '{}');
    await assert.rejects(stat(join(s.root, 'installed/staging', stage, 'model.onnx')), { code: 'ENOENT' });
  } finally { await s.clean(); }
});
test('failed activation does not expose a fully downloaded but uncommitted pack', async () => {
  const s = await setup();
  try {
    await s.packs.install((await s.release('good')).uri);
    const original = s.storage.move;
    s.storage.move = async (a, b, d) => { if (b.startsWith('activations/')) throw new Error('simulated interruption'); await original(a, b, d); };
    const interrupted = await s.release('interrupted');
    await assert.rejects(s.packs.install(interrupted.uri), /interruption/);
    const restarted = createScannerPacks(s.storage);
    assert.equal((await restarted.getActive())?.manifest.id, 'good');
    assert.equal((await restarted.status()).pending?.releaseId, 'interrupted');
    s.storage.move = original;
    const copy = s.storage.copyFrom;
    s.storage.copyFrom = async (uri, path, progress, asset) => {
      assert.equal(asset, undefined, 'fully downloaded uncommitted pack must reuse every asset');
      await copy(uri, path, progress, asset);
    };
    assert.equal((await restarted.install(interrupted.uri)).manifest.id, 'interrupted');
    assert.equal((await restarted.status()).pending, null);
  } finally { await s.clean(); }
});
test('rollback rejects a damaged previous version without replacing current activation', async () => {
  const s = await setup();
  try {
    const old = await s.packs.install((await s.release('old')).uri);
    await s.packs.install((await s.release('new')).uri);
    await writeFile(join(fileURLToPath(old.rootUri), 'model.onnx'), 'bad');
    await assert.rejects(s.packs.rollback(), /corrompu/);
    assert.equal((await s.packs.getActive())?.manifest.id, 'new');
  } finally { await s.clean(); }
});
test('incompatible manifests, traversal and duplicate files are refused before installation', async () => {
  const s = await setup();
  try {
    const { manifest } = await s.release('v1');
    assert.throws(() => parsePackManifest({ ...manifest, engineVersion: '2' }), /incompatible/);
    assert.throws(() => parsePackManifest({ ...manifest, indexVersion: '1' }), /incompatible/);
    for (const path of ['../model', '/model', 'a/../model', 'a\\model', 'a/%2e%2e/model']) {
      assert.throws(() => parsePackManifest({ ...manifest, assets: [{ ...manifest.assets[0], path }, ...manifest.assets.slice(1)] }));
    }
    assert.throws(() => parsePackManifest({ ...manifest, assets: [...manifest.assets, manifest.assets[0]] }));
    assert.throws(() => parsePackManifest({ ...manifest, assets: [...manifest.assets, { ...manifest.assets[0], path: 'runtime.json.partial' }] }), /réservé/);
    assert.throws(() => packSourceUri('http://example.test/manifest.json'));
    assert.equal(packSourceUri('https://example.test/packs/v1/manifest.json', 'models/a.onnx'), 'https://example.test/packs/v1/models/a.onnx');
  } finally { await s.clean(); }
});
test('insufficient disk space and concurrent installs preserve transaction ordering', async () => {
  const s = await setup();
  try {
    const one = await s.release('one');
    const two = await s.release('two');
    s.storage.freeBytes = async () => 1;
    await assert.rejects(s.packs.install(one.uri), /Espace/);
    assert.equal(await s.packs.getActive(), null);
    s.storage.freeBytes = async () => 1000000000;
    await Promise.all([s.packs.install(one.uri), s.packs.install(two.uri)]);
    assert.equal((await s.packs.getActive())?.manifest.id, 'two');
    assert.equal((await s.packs.status()).previous?.manifest.id, 'one');
  } finally { await s.clean(); }
});

test('cleanup retains leased inference packs until the scan finishes', async () => {
  const s = await setup();
  try {
    const first = await s.packs.install((await s.release('first')).uri);
    let release!: () => void;
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const wait = new Promise<void>(resolve => { release = resolve; });
    const scanning = s.packs.withActive(async pack => { assert.equal(pack.manifest.id, 'first'); started(); await wait; });
    await ready;
    await s.packs.install((await s.release('second')).uri);
    await s.packs.install((await s.release('third')).uri);
    assert.ok(await stat(fileURLToPath(first.rootUri)));
    release();
    await scanning;
    await assert.rejects(stat(fileURLToPath(first.rootUri)), { code: 'ENOENT' });
    assert.equal((await readdir(join(s.root, 'installed/packs'))).length, 2);
  } finally { await s.clean(); }
});
test('restart validates active files before handing a release to inference', async () => {
  const s = await setup();
  try {
    const pack = await s.packs.install((await s.release('release')).uri);
    await writeFile(join(fileURLToPath(pack.rootUri), 'model.onnx'), 'corruption');
    const restarted = createScannerPacks(s.storage);
    await assert.rejects(restarted.withActive(async () => assert.fail('must not run')), /corrompu/);
  } finally { await s.clean(); }
});

test('restart rechecks sizes without rehashing a pack verified on this device', async () => {
  const s = await setup();
  try {
    const pack = await s.packs.install((await s.release('release')).uri);
    let hashes = 0;
    const counting: PackStorage = { ...s.storage, async sha256(p) { hashes++; return s.storage.sha256(p); } };
    assert.equal((await createScannerPacks(counting).getActive())?.manifest.id, 'release');
    assert.equal(hashes, 0);
    await writeFile(join(fileURLToPath(pack.rootUri), 'index.f32'), 'short');
    await assert.rejects(createScannerPacks(counting).withActive(async () => assert.fail('must not run')), /corrompu/);
    await rm(join(fileURLToPath(pack.rootUri), 'verified.stamp'));
    await writeFile(join(fileURLToPath(pack.rootUri), 'index.f32'), 'floats');
    assert.equal((await createScannerPacks(counting).getActive())?.manifest.id, 'release');
    assert.ok(hashes > 0);
  } finally { await s.clean(); }
});

test('assets for another platform are neither downloaded nor required', async () => {
  const s = await setup();
  try {
    const release = await s.release('mixed');
    const model = Buffer.from('coreml-weights');
    await mkdir(join(release.source, 'coreml'));
    await writeFile(join(release.source, 'coreml/model.bin'), model);
    release.manifest.assets.push({
      path: 'coreml/model.bin', bytes: model.length, role: 'model', platform: 'ios',
      sha256: createHash('sha256').update(model).digest('hex'),
    } as never);
    await writeFile(join(release.source, 'manifest.json'), JSON.stringify(release.manifest));
    const android = createScannerPacks({ ...s.storage, platform: 'android' });
    const pack = await android.install(release.uri);
    await assert.rejects(stat(join(fileURLToPath(pack.rootUri), 'coreml/model.bin')), { code: 'ENOENT' });
    await createScannerPacks({ ...s.storage, platform: 'android' }).verifyActive();
    const ios = createScannerPacks({ ...s.storage, platform: 'ios' });
    await assert.rejects(ios.verifyActive(), /corrompu/);
  } finally { await s.clean(); }
});

test('malformed activation records cannot cause cleanup to discard the last valid release', async () => {
  const s = await setup();
  try {
    const installed = await s.packs.install((await s.release('good')).uri);
    await writeFile(join(s.root, 'installed/activations/000000000002.json'), JSON.stringify({ generation: 2 }));
    const restarted = createScannerPacks(s.storage);
    assert.equal((await restarted.getActive())?.manifest.id, 'good');
    assert.ok(await stat(fileURLToPath(installed.rootUri)));
    await restarted.install((await s.release('recovered')).uri);
    assert.equal((await restarted.getActive())?.manifest.id, 'recovered');
  } finally { await s.clean(); }
});

test('authenticated delivery uses explicit signed URLs and pins the published manifest digest', async () => {
  const s = await setup();
  try {
    const release = await s.release('signed');
    const manifestBytes = await readFile(join(release.source, 'manifest.json'));
    const base = 'https://objects.example.test/bucket/scanner/packs/signed/';
    const delivery = { releaseId: 'signed', manifestUri: `${base}manifest.json?signature=manifest`,
      manifestSha256: createHash('sha256').update(manifestBytes).digest('hex'), expiresAt: new Date(Date.now() + 600000).toISOString(),
      assets: Object.fromEntries(release.manifest.assets.map(a => [a.path, `${base}${a.path}?signature=${a.path}`])) };
    const original = s.storage.copyFrom;
    const requested: string[] = [];
    s.storage.copyFrom = async (uri, path) => { requested.push(uri); const name = new URL(uri).pathname.split('/').pop()!; await original(pathToFileURL(join(release.source, name)).href, path); };
    await s.packs.install(delivery);
    assert.equal((await s.packs.getActive())?.manifest.id, 'signed');
    assert.ok(requested.every(uri => uri.includes('?signature=')));
    await assert.rejects(s.packs.install({ ...delivery, manifestSha256: '0'.repeat(64) }), /manifeste reçu/);
    await assert.rejects(s.packs.install({ ...delivery, expiresAt: '2020-01-01' }), /expiré/);
    await assert.rejects(s.packs.install({ ...delivery, assets: { ...delivery.assets, 'runtime.json': 'https://elsewhere.test/runtime.json?sig=x' } }), /invalide/);
    assert.equal((await s.packs.getActive())?.manifest.id, 'signed');
  } finally { await s.clean(); }
});

test('download progress includes bytes within each file and separates verification from activation', async () => {
  const s = await setup();
  try {
    const release = await s.release('streamed');
    const copy = s.storage.copyFrom;
    s.storage.copyFrom = async (uri, destination, progress) => {
      if (progress) {
        const bytes = (await stat(fileURLToPath(uri))).size;
        progress(Math.floor(bytes / 2));
        progress(Number.NaN);
        progress(0); // A late callback must not move the counter backwards.
      }
      await copy(uri, destination);
    };
    const updates: Array<import('../src/features/scanner/packs/core').PackProgress> = [];
    await s.packs.install(release.uri, value => updates.push(value));
    assert.ok(updates.some(p => p.phase === 'downloading' && p.completed > 0 && p.completed < p.total));
    assert.ok(updates.some(p => p.phase === 'verifying'));
    assert.equal(updates.at(-1)?.phase, 'installing');
    assert.equal(updates.at(-1)?.completed, updates.at(-1)?.total);
    for (let i = 1; i < updates.length; i++) {
      assert.ok(updates[i].completed >= updates[i - 1].completed);
      assert.ok(updates[i].completed <= updates[i].total);
    }
    assert.equal((await s.packs.getActive())?.manifest.id, 'streamed');
  } finally { await s.clean(); }
});

test('process restart resumes partial bytes and reuses SHA-verified complete assets with remaining-space accounting', async () => {
  const s = await setup();
  try {
    await s.packs.install((await s.release('active')).uri);
    const next = await s.release('resume');
    const copy = s.storage.copyFrom;
    const requests: string[] = [];
    let interrupted = false;
    s.storage.copyFrom = async (uri, path, progress, asset) => {
      if (!asset) return copy(uri, path);
      requests.push(asset.path);
      if (asset.path === 'model.onnx' && !interrupted) {
        interrupted = true;
        await writeFile(join(s.root, 'installed', `${path}.partial`), Buffer.from('mod'));
        throw new Error('force-close');
      }
      if (asset.path === 'model.onnx') {
        const prefix = await readFile(join(s.root, 'installed', `${path}.partial`));
        assert.equal(prefix.toString(), 'mod');
        const bytes = await readFile(fileURLToPath(uri));
        await writeFile(join(s.root, 'installed', path), Buffer.concat([prefix, bytes.subarray(prefix.length)]));
        await rm(join(s.root, 'installed', `${path}.partial`));
        progress?.(asset.bytes);
      } else await copy(uri, path, progress, asset);
    };
    await assert.rejects(s.packs.install(next.uri), /force-close/);
    const restarted = createScannerPacks(s.storage);
    const pending = (await restarted.status()).pending!;
    assert.equal(pending.releaseId, 'resume');
    assert.equal(pending.completed, 5); // Complete runtime plus three durable model bytes.
    assert.equal((await restarted.getActive())?.manifest.id, 'active');
    s.storage.freeBytes = async () => 8 * 1024 * 1024 + pending.total - pending.completed;
    const start = requests.length;
    await restarted.install(next.uri);
    // Unchanged index and rows are copied from the active release, not downloaded again.
    assert.deepEqual(requests.slice(start), ['model.onnx']);
    assert.equal((await restarted.getActive())?.manifest.id, 'resume');
    assert.equal((await restarted.status()).pending, null);
  } finally { await s.clean(); }
});

test('corrupt completed resume files are replaced and corrupt completed partial downloads are discarded before retry', async () => {
  const s = await setup();
  try {
    const next = await s.release('integrity');
    const copy = s.storage.copyFrom;
    let first = true;
    s.storage.copyFrom = async (uri, path, progress, asset) => {
      if (asset?.path === 'model.onnx' && first) {
        first = false;
        await writeFile(join(s.root, 'installed', `${path}.partial`), 'BAD');
        throw new Error('interrupted');
      }
      await copy(uri, path, progress, asset);
    };
    await assert.rejects(s.packs.install(next.uri), /interrupted/);
    const [stage] = await readdir(join(s.root, 'installed/staging'));
    await writeFile(join(s.root, 'installed/staging', stage, 'runtime.json'), '!!'); // Same size, incorrect SHA.
    const fetched: string[] = [];
    s.storage.copyFrom = async (uri, path, progress, asset) => {
      if (asset) fetched.push(asset.path);
      if (asset?.path === 'model.onnx') {
        const original = await readFile(fileURLToPath(uri));
        await writeFile(join(s.root, 'installed', path), Buffer.concat([Buffer.from('BAD'), original.subarray(3)]));
        await writeFile(join(s.root, 'installed', `${path}.chunk`), 'bad chunk');
      } else await copy(uri, path, progress, asset);
    };
    const restarted = createScannerPacks(s.storage);
    await assert.rejects(restarted.install(next.uri), /vérification/);
    assert.deepEqual(fetched, ['runtime.json', 'model.onnx']);
    for (const suffix of ['', '.partial', '.chunk']) await assert.rejects(stat(join(s.root, 'installed/staging', stage, `model.onnx${suffix}`)), { code: 'ENOENT' });
    s.storage.copyFrom = copy;
    await restarted.install(next.uri);
    await restarted.verifyActive();
  } finally { await s.clean(); }
});

test('a changed manifest under the same release id invalidates only its previous unfinished download', async () => {
  const s = await setup();
  try {
    await s.packs.install((await s.release('active')).uri);
    const next = await s.release('same-id');
    const copy = s.storage.copyFrom;
    s.storage.copyFrom = async (uri, path, progress, asset) => {
      if (asset?.path === 'model.onnx') {
        await writeFile(join(s.root, 'installed', `${path}.partial`), 'prefix');
        throw new Error('interrupted');
      }
      await copy(uri, path, progress, asset);
    };
    await assert.rejects(s.packs.install(next.uri), /interrupted/);
    const [before] = await readdir(join(s.root, 'installed/staging'));
    const bytes = Buffer.from('a different model');
    await writeFile(join(next.source, 'model.onnx'), bytes);
    const model = next.manifest.assets.find(a => a.path === 'model.onnx')!;
    model.bytes = bytes.length;
    model.sha256 = createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(next.source, 'manifest.json'), JSON.stringify(next.manifest));
    const restarted = createScannerPacks(s.storage);
    await assert.rejects(restarted.install(next.uri), /interrupted/);
    const stages = await readdir(join(s.root, 'installed/staging'));
    assert.equal(stages.length, 1);
    assert.notEqual(stages[0], before);
    assert.equal((await restarted.getActive())?.manifest.id, 'active');
    assert.equal((await readdir(join(s.root, 'installed/pending'))).length, 1);
  } finally { await s.clean(); }
});
