/** Usage: node --env-file=/secure/production.env --import tsx scripts/publish-scanner-pack.ts /path/to/pack [--no-activate]
 * --no-activate uploads and verifies the release without moving latest.json. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { publishScannerPack, type PackObjectStore } from '../src/storage/publishScannerPack.js';
import { scannerPublicObjectUrl } from '../src/storage/scannerPacks.js';
import { signR2Request, type R2Configuration } from '../src/storage/r2Signing.js';

const folder = process.argv[2];
if (!folder) throw new Error('Provide the local pack directory');
const config: R2Configuration = {
  endpoint: process.env.SCANNER_R2_ENDPOINT ?? process.env.R2_ENDPOINT ?? '', bucket: process.env.SCANNER_R2_BUCKET ?? '',
  accessKeyId: process.env.SCANNER_R2_ACCESS_KEY_ID ?? process.env.R2_ACCESS_KEY_ID ?? '',
  secretAccessKey: process.env.SCANNER_R2_SECRET_ACCESS_KEY ?? process.env.R2_SECRET_ACCESS_KEY ?? '',
};
if (!process.env.SCANNER_R2_BUCKET || config.bucket === process.env.R2_BUCKET) throw new Error('Set SCANNER_R2_BUCKET to the separate scanner bucket, never the existing private application bucket');
if (Object.values(config).some(value => !value)) throw new Error('R2 configuration is incomplete');
const endpoint = new URL(config.endpoint);
if (endpoint.protocol !== 'https:' || !endpoint.hostname.endsWith('.r2.cloudflarestorage.com')) {
  throw new Error('Publication requires the configured Cloudflare R2 HTTPS endpoint; local fixture storage is not a production destination');
}
const emptyHash = createHash('sha256').update('').digest('hex');
async function request(method: 'HEAD' | 'GET' | 'PUT', key: string, payloadHash = emptyHash, headers: Record<string, string> = {}, body?: ReturnType<typeof createReadStream> | Uint8Array) {
  const signed = signR2Request(config, method, key, payloadHash, headers);
  const options = { method, headers: signed.headers, ...(body ? { body, duplex: 'half' } : {}) };
  try { return await fetch(signed.url, options as RequestInit); }
  catch { throw new Error(`R2 ${method} network failure for ${key}`); }
}
const store: PackObjectStore = {
  async head(key) {
    const result = await request('HEAD', key);
    if (result.status === 404) return null;
    if (!result.ok) throw new Error(`R2 HEAD failed (${result.status}) for ${key}`);
    const etag = result.headers.get('etag');
    if (!etag) throw new Error(`R2 HEAD missing ETag for ${key}`);
    return { etag, bytes: Number(result.headers.get('content-length')) };
  },
  async putFile(key, file, sha256, bytes) {
    const result = await request('PUT', key, sha256, {
      'if-none-match': '*', 'content-length': String(bytes), 'x-amz-meta-sha256': sha256,
      'content-type': key.endsWith('.json') ? 'application/json' : key.endsWith('.png') ? 'image/png' : 'application/octet-stream',
      'cache-control': `${process.env.SCANNER_PACK_PUBLIC_BASE_URL ? 'public' : 'private'}, max-age=31536000, immutable`,
    }, createReadStream(file));
    await result.body?.cancel();
    if (!result.ok && result.status !== 412) throw new Error(`R2 PUT failed (${result.status}) for ${key}`);
  },
  async verify(key, expected, bytes) {
    // Public releases are verified through the public domain before latest is changed.
    const result = process.env.SCANNER_PACK_PUBLIC_BASE_URL
      ? await fetch(scannerPublicObjectUrl(process.env.SCANNER_PACK_PUBLIC_BASE_URL, key), { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } })
      : await request('GET', key);
    if (!result.ok || !result.body) { await result.body?.cancel(); throw new Error(`R2 verification failed (${result.status}) for ${key}`); }
    const hash = createHash('sha256');
    let received = 0;
    for await (const chunk of result.body) { hash.update(chunk); received += chunk.length; }
    if (received !== bytes || hash.digest('hex') !== expected) throw new Error(`R2 object differs from immutable release: ${key}`);
  },
  async putPointer(key, bytes, etag) {
    const hash = createHash('sha256').update(bytes).digest('hex');
    const result = await request('PUT', key, hash, {
      ...(etag ? { 'if-match': etag } : { 'if-none-match': '*' }),
      'content-type': 'application/json', 'content-length': String(bytes.length), 'cache-control': 'no-store',
    }, bytes);
    await result.body?.cancel();
    if (result.status === 412) throw new Error('Another publisher changed latest.json; verified release retained, latest was not overwritten');
    if (!result.ok) throw new Error(`R2 latest activation failed (${result.status})`);
  },
};
try {
  const result = await publishScannerPack(folder, store, progress => console.log(JSON.stringify(progress)), { publicBaseUrl: process.env.SCANNER_PACK_PUBLIC_BASE_URL, activate: !process.argv.includes('--no-activate') });
  console.log(JSON.stringify({ published: true, ...result }));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Publication failed');
  process.exitCode = 1;
}
