import test from 'node:test';
import assert from 'node:assert/strict';
import { publicPackDelivery } from '../src/features/scanner/publicPackDelivery';
import { SCANNER_ENGINE_VERSION, SCANNER_INDEX_VERSION } from '../src/features/scanner/packs/core';
const update = 'https://public.example/scanner/packs/latest.json';
const manifestUri = 'https://public.example/scanner/packs/releases/release-b/manifest.json';
const pointer = {
  schemaVersion: 1,
  releaseId: 'release-b',
  manifestUri,
  manifestSha256: 'a'.repeat(64),
  publishedAt: '2026-12-09',
};
const manifest = {
  schemaVersion: 1,
  id: 'release-b',
  engineVersion: SCANNER_ENGINE_VERSION,
  indexVersion: SCANNER_INDEX_VERSION,
  catalogueVersion: '2026',
  languages: ['fr'],
  referencesComplete: false,
  assets: [
    ['runtime.json', 'config'],
    ['model.onnx', 'model'],
    ['index.f32', 'index'],
    ['catalogue.json', 'catalogue'],
  ].map(([path, role]) => ({ path, role, bytes: 1, sha256: 'b'.repeat(64) })),
};
test('public latest pointer resolves versioned immutable files and passes pinned manifest checksum to installer', async () => {
  const calls: string[] = [];
  const transport = (async (uri: RequestInfo | URL) => {
    calls.push(String(uri));
    return new Response(JSON.stringify(String(uri) === update ? pointer : manifest), {
      status: 200,
    });
  }) as typeof fetch;
  const result = await publicPackDelivery(update, transport);
  assert.deepEqual(calls, [update, manifestUri]);
  assert.equal(result.releaseId, 'release-b');
  assert.equal(result.manifestSha256, pointer.manifestSha256);
  assert.equal(
    result.assets['model.onnx'],
    'https://public.example/scanner/packs/releases/release-b/model.onnx',
  );
  assert.ok(Date.parse(result.expiresAt) > Date.now());
});
test('public update rejects cross-server manifests before requesting them', async () => {
  let calls = 0;
  const transport = (async () => {
    calls++;
    return new Response(
      JSON.stringify({ ...pointer, manifestUri: 'https://unexpected.example/manifest.json' }),
    );
  }) as typeof fetch;
  await assert.rejects(publicPackDelivery(update, transport), /ne provient pas/);
  assert.equal(calls, 1);
});
test('public update rejects mismatched release identifiers and insecure sources', async () => {
  const transport = (async (uri: RequestInfo | URL) =>
    new Response(
      JSON.stringify(String(uri) === update ? pointer : { ...manifest, id: 'other' }),
    )) as typeof fetch;
  await assert.rejects(publicPackDelivery(update, transport), /ne correspond pas/);
  await assert.rejects(publicPackDelivery('http://public.example/latest.json', transport), /HTTPS/);
});
