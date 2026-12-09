import { createHash } from 'node:crypto';

export const SCANNER_PACK_PREFIX = 'scanner/packs';
const token = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;
const digest = /^[a-f0-9]{64}$/;
export type PublishedPackAsset = { path: string; bytes: number; sha256: string; role: string };
export type PublishedPackManifest = { schemaVersion: 1; id: string; engineVersion: string; indexVersion: string; catalogueVersion: string; languages: string[]; referencesComplete: boolean; assets: PublishedPackAsset[] };
export type ScannerPackPointer = { schemaVersion: 1; releaseId: string; manifestSha256: string; publishedAt: string; manifestUri?: string };
export function safeScannerAssetPath(path: unknown): path is string {
  return typeof path === 'string' && path.length <= 500 && path.split('/').every(part => token.test(part));
}
export function parsePublishedPack(value: unknown): PublishedPackManifest {
  const m = value as PublishedPackManifest;
  if (!m || m.schemaVersion !== 1 || typeof m.id !== 'string' || !token.test(m.id) || m.engineVersion !== '1' || m.indexVersion !== '2' ||
    typeof m.catalogueVersion !== 'string' || !m.catalogueVersion || typeof m.referencesComplete !== 'boolean' ||
    !Array.isArray(m.languages) || !m.languages.length || m.languages.some(x => typeof x !== 'string' || !token.test(x)) ||
    !Array.isArray(m.assets) || !m.assets.length || m.assets.length > 500000) throw new Error('INVALID_SCANNER_PACK_MANIFEST');
  const paths = new Set<string>();
  const roles = new Set(['model', 'index', 'catalogue', 'reference', 'config', 'license']);
  let bytes = 0;
  for (const asset of m.assets) {
    if (!asset || !safeScannerAssetPath(asset.path) || asset.path === 'manifest.json' || paths.has(asset.path) ||
      !Number.isSafeInteger(asset.bytes) || asset.bytes < 0 || !digest.test(asset.sha256) || !roles.has(asset.role)) throw new Error('INVALID_SCANNER_PACK_ASSET');
    paths.add(asset.path);
    bytes += asset.bytes;
  }
  if (!Number.isSafeInteger(bytes) || !paths.has('runtime.json') || !m.assets.some(a => a.role === 'model') ||
    !m.assets.some(a => a.role === 'index') || !m.assets.some(a => a.role === 'catalogue')) throw new Error('INVALID_SCANNER_PACK_MANIFEST');
  return m;
}
export function parseScannerPackPointer(value: unknown): ScannerPackPointer {
  const p = value as ScannerPackPointer;
  if (!p || p.schemaVersion !== 1 || typeof p.releaseId !== 'string' || !token.test(p.releaseId) || !digest.test(p.manifestSha256) ||
    typeof p.publishedAt !== 'string' || !Number.isFinite(Date.parse(p.publishedAt))) throw new Error('INVALID_SCANNER_PACK_POINTER');
  return p;
}
export function scannerPublicObjectUrl(base: string, key: string): string {
  const url = new URL(base.endsWith('/') ? base : `${base}/`);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('INVALID_SCANNER_PUBLIC_URL');
  return new URL(key, url).href;
}
export type ScannerPackDelivery = { releaseId: string; manifestUri: string; manifestSha256: string; assets: Record<string, string>; expiresAt: string };
export async function scannerPackDelivery(deps: {
  read: (key: string) => Promise<Response>;
  presign: (key: string, expiresSeconds: number, now: Date) => string;
}, now = new Date()): Promise<ScannerPackDelivery | null> {
  const latest = await deps.read(`${SCANNER_PACK_PREFIX}/latest.json`);
  if (latest.status === 404) { await latest.body?.cancel(); return null; }
  if (!latest.ok) { await latest.body?.cancel(); throw new Error('SCANNER_PACK_STORAGE_UNAVAILABLE'); }
  const pointer = parseScannerPackPointer(await latest.json());
  const prefix = `${SCANNER_PACK_PREFIX}/${pointer.releaseId}`;
  const stored = await deps.read(`${prefix}/manifest.json`);
  if (!stored.ok) { await stored.body?.cancel(); throw new Error('SCANNER_PACK_MANIFEST_UNAVAILABLE'); }
  const bytes = new Uint8Array(await stored.arrayBuffer());
  if (bytes.length > 128 * 1024 * 1024 || createHash('sha256').update(bytes).digest('hex') !== pointer.manifestSha256) throw new Error('SCANNER_PACK_MANIFEST_CORRUPT');
  const manifest = parsePublishedPack(JSON.parse(new TextDecoder().decode(bytes)));
  if (manifest.id !== pointer.releaseId) throw new Error('SCANNER_PACK_RELEASE_MISMATCH');
  const expiresSeconds = 7200;
  return {
    releaseId: pointer.releaseId, manifestUri: deps.presign(`${prefix}/manifest.json`, expiresSeconds, now),
    manifestSha256: pointer.manifestSha256,
    assets: Object.fromEntries(manifest.assets.map(asset => [asset.path, deps.presign(`${prefix}/${asset.path}`, expiresSeconds, now)])),
    expiresAt: new Date(now.getTime() + expiresSeconds * 1000).toISOString(),
  };
}
