import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { parsePublishedPack, SCANNER_PACK_PREFIX, scannerPublicObjectUrl, type ScannerPackPointer } from './scannerPacks.js';

export interface PackObjectStore {
  head(key: string): Promise<{ etag: string; bytes: number } | null>;
  putFile(key: string, file: string, sha256: string, bytes: number): Promise<void>;
  verify(key: string, sha256: string, bytes: number): Promise<void>;
  putPointer(key: string, bytes: Uint8Array, previousEtag: string | null): Promise<void>;
}
async function fileDigest(file: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
/** Immutable create-only objects; latest is the only mutable key and uses compare-and-swap. */
export async function publishScannerPack(folder: string, store: PackObjectStore, progress: (value: { path: string; completed: number; total: number }) => void = () => {}, options: { publicBaseUrl?: string; activate?: boolean } = {}) {
  if (options.publicBaseUrl) scannerPublicObjectUrl(options.publicBaseUrl, `${SCANNER_PACK_PREFIX}/latest.json`);
  const root = await realpath(folder);
  const manifestPath = join(root, 'manifest.json');
  const manifestBytes = await readFile(manifestPath);
  const manifest = parsePublishedPack(JSON.parse(manifestBytes.toString('utf8')));
  const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');
  const files = [...manifest.assets, { path: 'manifest.json', bytes: manifestBytes.length, sha256: manifestSha256, role: 'manifest' }];
  // Check all local bytes before doing any external write.
  for (const asset of files) {
    const path = await realpath(join(root, asset.path));
    const rel = relative(root, path);
    if (rel.startsWith('..') || resolve(path) === root || (await stat(path)).size !== asset.bytes || await fileDigest(path) !== asset.sha256) {
      throw new Error(`Invalid local pack asset: ${asset.path}`);
    }
  }
  const latestKey = `${SCANNER_PACK_PREFIX}/latest.json`;
  const previous = await store.head(latestKey);
  let completed = 0;
  const total = files.reduce((sum, asset) => sum + asset.bytes, 0);
  for (const asset of files) {
    const key = `${SCANNER_PACK_PREFIX}/${manifest.id}/${asset.path}`;
    const existing = await store.head(key);
    if (!existing) await store.putFile(key, join(root, asset.path), asset.sha256, asset.bytes);
    // Existing keys are never overwritten, and are still read back and checked.
    await store.verify(key, asset.sha256, asset.bytes);
    completed += asset.bytes;
    progress({ path: asset.path, completed, total });
  }
  const pointer: ScannerPackPointer = { schemaVersion: 1, releaseId: manifest.id, manifestSha256, publishedAt: new Date().toISOString(),
    ...(options.publicBaseUrl ? { manifestUri: scannerPublicObjectUrl(options.publicBaseUrl, `${SCANNER_PACK_PREFIX}/${manifest.id}/manifest.json`) } : {}) };
  // `activate: false` uploads a release for testing by its manifest URL; devices keep following latest.
  if (options.activate === false) return { ...pointer, files: files.length, bytes: total, activated: false };
  const bytes = Buffer.from(JSON.stringify(pointer));
  await store.putPointer(latestKey, bytes, previous?.etag ?? null);
  await store.verify(latestKey, createHash('sha256').update(bytes).digest('hex'), bytes.length);
  return { ...pointer, files: files.length, bytes: total, activated: true };
}
