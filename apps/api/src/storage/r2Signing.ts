import { createHash, createHmac } from 'node:crypto';

export type R2Configuration = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();
const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
function location(config: R2Configuration, key: string) {
  const url = new URL(config.endpoint);
  if (url.username || url.password || url.search || url.hash) throw new Error('Invalid R2 endpoint configuration');
  url.pathname = `/${encode(config.bucket)}/${key.split('/').map(encode).join('/')}`;
  return url;
}
function signature(config: R2Configuration, now: Date, canonical: string) {
  const timestamp = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = timestamp.slice(0, 8);
  const scope = `${date}/auto/s3/aws4_request`;
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, date), 'auto'), 's3'), 'aws4_request');
  return { timestamp, scope, value: createHmac('sha256', signingKey).update(`AWS4-HMAC-SHA256\n${timestamp}\n${scope}\n${hash(canonical)}`).digest('hex') };
}
export function signR2Request(config: R2Configuration, method: 'HEAD' | 'PUT' | 'GET', key: string, payloadHash: string, extraHeaders: Record<string, string> = {}, now = new Date()) {
  const url = location(config, key);
  const timestamp = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const headers: Record<string, string> = { host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': timestamp };
  for (const [name, value] of Object.entries(extraHeaders)) headers[name.toLowerCase()] = value.trim().replace(/\s+/g, ' ');
  const names = Object.keys(headers).sort();
  const signedHeaders = names.join(';');
  const canonicalHeaders = names.map(name => `${name}:${headers[name]}\n`).join('');
  const canonical = `${method}\n${url.pathname}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const signed = signature(config, now, canonical);
  const { host: _host, ...requestHeaders } = headers;
  return { url: url.href, headers: { ...requestHeaders, Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${signed.scope}, SignedHeaders=${signedHeaders}, Signature=${signed.value}` } };
}
/** Read-only, object-specific URLs; no signing secret or write authority are returned. */
export function presignR2Get(config: R2Configuration, key: string, expiresSeconds = 7200, now = new Date()): string {
  if (!Number.isInteger(expiresSeconds) || expiresSeconds < 1 || expiresSeconds > 604800) throw new Error('Invalid signed URL lifetime');
  const url = location(config, key);
  const timestamp = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const scope = `${timestamp.slice(0, 8)}/auto/s3/aws4_request`;
  const query: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
    'X-Amz-Date': timestamp, 'X-Amz-Expires': String(expiresSeconds), 'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.keys(query).sort().map(key => `${encode(key)}=${encode(query[key]!)}`).join('&');
  const canonical = `GET\n${url.pathname}\n${canonicalQuery}\nhost:${url.host}\n\nhost\nUNSIGNED-PAYLOAD`;
  url.search = `${canonicalQuery}&X-Amz-Signature=${signature(config, now, canonical).value}`;
  return url.href;
}
