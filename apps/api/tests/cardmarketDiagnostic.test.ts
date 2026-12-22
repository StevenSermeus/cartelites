import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'patchright';
import {
  runCardmarketDiagnostic,
  type DiagnosticClaim,
} from '../src/marketPrices/cardmarketDiagnostic.js';

const job: DiagnosticClaim = {
  generation: 1,
  token: 'fenced',
  mode: 'anonymous',
  sampleCount: 3,
  productUrl: 'https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837',
  requestIntervalMs: 30_000,
  deadlineAt: 600_000,
};
function fixture(statuses = [200], signedIn = false) {
  let now = 0,
    requests = 0,
    nextRequestAt = 0,
    healthy = true;
  const operations: { operation: string; payload?: Record<string, unknown> }[] = [];
  const page = {
    goto: async () => {
      const status = statuses[Math.min(requests++, statuses.length - 1)];
      return { status: () => status, headers: () => ({ 'retry-after': '600' }) };
    },
    title: async () => 'Psyduck',
    locator: (selector: string) => ({
      count: async () =>
        selector === '#FilterForm' ? 1 : selector.includes('/Logout') ? Number(signedIn) : 0,
    }),
  } as unknown as Page;
  const service = async (operation: string, payload?: Record<string, unknown>) => {
    operations.push({ operation, payload });
    if (operation === 'diagnosticHeartbeat') return { ok: healthy };
    if (operation === 'sessionPermit') {
      if (now < nextRequestAt) return { granted: false, retryAt: nextRequestAt };
      nextRequestAt = now + 30_000;
      return { granted: true, permitToken: 'session:worker:1' };
    }
    return {};
  };
  return {
    page,
    service,
    operations,
    options: {
      now: () => now,
      sleep: async (ms: number) => {
        now += ms;
      },
    },
    loseLease: () => {
      healthy = false;
    },
    requests: () => requests,
  };
}

test('diagnostic respects shared cadence and bounded samples, reports observed interval', async () => {
  const f = fixture();
  const result = await runCardmarketDiagnostic(f.page, job, f.service, f.options);
  assert.deepEqual(result, {
    outcome: 'completed',
    requests: 3,
    successful: 3,
    elapsedMs: 60_000,
    lastHttpStatus: 200,
    observedIntervalMs: 30_000,
  });
  assert.equal(f.requests(), 3);
  assert.equal(f.operations.at(-1)?.operation, 'releasePermit');
});

test('429 stops the sample immediately and publishes a shared cooldown', async () => {
  const f = fixture([200, 429, 200]);
  const result = await runCardmarketDiagnostic(f.page, job, f.service, f.options);
  assert.equal(result.outcome, 'rate_limited');
  assert.equal(result.requests, 2);
  assert.equal(result.successful, 1);
  assert.equal(result.retryAt, 630_000);
  assert.equal(f.operations.filter((row) => row.operation === 'cooldown').length, 1);
});

test('authenticated measurement cannot count an anonymous page as success', async () => {
  const f = fixture();
  const result = await runCardmarketDiagnostic(
    f.page,
    { ...job, mode: 'authenticated' },
    f.service,
    f.options,
  );
  assert.equal(result.outcome, 'login_needed');
  assert.equal(result.requests, 1);
  assert.equal(result.successful, 0);
});

test('anonymous measurement rejects account cookies and challenges stop without retry', async () => {
  const f = fixture([200], true);
  assert.equal(
    (await runCardmarketDiagnostic(f.page, job, f.service, f.options)).outcome,
    'session_mismatch',
  );
  const g = fixture([403]);
  assert.equal(
    (await runCardmarketDiagnostic(g.page, job, g.service, g.options)).outcome,
    'challenge',
  );
  assert.equal(g.requests(), 1);
});

test('lost lease prevents a request, including loss between permit and navigation', async () => {
  const f = fixture();
  f.loseLease();
  assert.equal(
    (await runCardmarketDiagnostic(f.page, job, f.service, f.options)).outcome,
    'lease_lost',
  );
  assert.equal(f.requests(), 0);
  const g = fixture();
  const service: typeof g.service = async (operation, payload) => {
    const result = await g.service(operation, payload);
    if (operation === 'sessionPermit') g.loseLease();
    return result;
  };
  assert.equal(
    (await runCardmarketDiagnostic(g.page, job, service, g.options)).outcome,
    'lease_lost',
  );
  assert.equal(g.requests(), 0);
});

test('bounded deadline stops waiting for shared cooldown without traffic', async () => {
  const f = fixture();
  const service: typeof f.service = (operation, payload) =>
    operation === 'sessionPermit'
      ? Promise.resolve({ granted: false, retryAt: 900_000 })
      : f.service(operation, payload);
  const result = await runCardmarketDiagnostic(f.page, job, service, f.options);
  assert.equal(result.outcome, 'timeout');
  assert.equal(result.elapsedMs, 600_000);
  assert.equal(f.requests(), 0);
});
