import { createPublicKey } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}
function convex(args) {
  const result = spawnSync('pnpm', ['exec', 'convex', ...args], { stdio: 'inherit' });
  if (result.error || result.status !== 0) throw new Error(`Convex ${args[0]} failed (exit ${result.status ?? 'unknown'})`);
}

required('CONVEX_DEPLOY_KEY');
const dataModel = process.env.DATA_MODEL ?? 'legacy';
if (dataModel !== 'legacy') throw new Error('This Compose deployment target supports DATA_MODEL=legacy only');
const issuer = required('JWT_ISSUER');
if (new URL(issuer).protocol !== 'https:') throw new Error('JWT_ISSUER must use HTTPS in production');
const publicKey = createPublicKey(required('JWT_PUBLIC_KEY_PEM').replace(/\\n/g, '\n'));
if (publicKey.asymmetricKeyType !== 'rsa') throw new Error('JWT_PUBLIC_KEY_PEM must be an RSA public key');
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'tcg-rs256-v1', use: 'sig', alg: 'RS256' };
// Inline public JWKS avoids depending on Hono before Compose is allowed to start it.
const jwks = `data:text/plain;charset=utf-8;base64,${Buffer.from(JSON.stringify({ keys: [jwk] })).toString('base64')}`;
const cardmarketEnabled = process.env.CARDMARKET_WORKER_ENABLED === 'true';
const cardmarketApiSecret = process.env.CARDMARKET_API_SERVICE_SECRET?.trim();
const cardmarketWorkerSecret = process.env.CARDMARKET_WORKER_SERVICE_SECRET?.trim();
const onDemandTargetsPerDay = Number(process.env.CARDMARKET_ON_DEMAND_TARGETS_PER_DAY ?? 1000);
if (cardmarketEnabled && (!cardmarketApiSecret || !cardmarketWorkerSecret))
  throw new Error('Enabling Cardmarket requires both dedicated service secrets.');
if (cardmarketApiSecret && cardmarketApiSecret.length < 32)
  throw new Error('CARDMARKET_API_SERVICE_SECRET must contain at least 32 characters when set');
if (cardmarketWorkerSecret && cardmarketWorkerSecret.length < 32)
  throw new Error('CARDMARKET_WORKER_SERVICE_SECRET must contain at least 32 characters when set');
if (cardmarketEnabled && cardmarketApiSecret === cardmarketWorkerSecret)
  throw new Error('Cardmarket API and worker service secrets must be distinct.');
if (!Number.isSafeInteger(onDemandTargetsPerDay) || onDemandTargetsPerDay < 1)
  throw new Error('CARDMARKET_ON_DEMAND_TARGETS_PER_DAY must be a positive integer.');
const values = {
  JWT_ISSUER: issuer,
  JWT_AUDIENCE: required('JWT_AUDIENCE'),
  JWT_JWKS: jwks,
  CONVEX_AUTH_SECRET: required('CONVEX_AUTH_SECRET'),
  DATA_MODEL: dataModel,
  CARDMARKET_ON_DEMAND_TARGETS_PER_DAY: String(onDemandTargetsPerDay),
  ...(cardmarketApiSecret ? { CARDMARKET_API_SERVICE_SECRET: cardmarketApiSecret } : {}),
  ...(cardmarketWorkerSecret ? { CARDMARKET_WORKER_SERVICE_SECRET: cardmarketWorkerSecret } : {}),
};
if (values.CONVEX_AUTH_SECRET.length < 32) throw new Error('CONVEX_AUTH_SECRET must contain at least 32 characters');
const directory = mkdtempSync(join(tmpdir(), 'convex-env-'));
try {
  const file = join(directory, 'deployment.env');
  writeFileSync(file, Object.entries(values).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join('\n'), { mode: 0o600 });
  convex(['env', 'set', '--force', '--from-file', file]);
  // Coolify is noninteractive. Index removals are reviewed in Git; removing an
  // index preserves its documents. This permits the approved catalogue reduction.
  convex(['deploy', '--typecheck', 'enable', '--skip-large-indexes-check']);
  // Populate existing stock before Compose starts the new API/web containers.
  convex(['run', '--prod', 'stockSearch:build', '{}']);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
