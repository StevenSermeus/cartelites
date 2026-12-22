import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRequestBudget,
  inspectListingResponse,
  retryAfterTime,
} from '../src/marketPrices/cardmarketWorkerRuntime.js';

test('every page gets a permit, waits for shared backoff and stops at bounded cost', async () => {
  let now = 0,
    grants = 0;
  const operations: string[] = [];
  const budget = createRequestBudget(
    async (operation) => {
      operations.push(operation);
      if (operation === 'heartbeat') return { ok: true };
      if (now < grants * 30_000) return { granted: false, retryAt: grants * 30_000 };
      grants++;
      return { granted: true };
    },
    { _id: 'job', token: 'token' },
    'worker',
    {
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      maxRequests: 3,
    },
  );
  await budget.acquire();
  await budget.acquire();
  await budget.acquire();
  assert.equal(grants, 3);
  assert.equal(now, 60_000);
  assert.equal(budget.requests, 3);
  await assert.rejects(() => budget.acquire(), /request_budget_exhausted/);
  assert.equal(grants, 3);
  assert.ok(operations.filter((operation) => operation === 'heartbeat').length >= 3);
});

test('lost lease and database failure prevent subsequent upstream requests', async () => {
  let permits = 0,
    healthy = true;
  const budget = createRequestBudget(
    async (operation) => {
      if (operation === 'heartbeat') return { ok: healthy };
      permits++;
      return { granted: true };
    },
    { _id: 'job', token: 'old-token' },
    'worker',
  );
  await budget.acquire();
  healthy = false;
  await assert.rejects(() => budget.acquire(), /lease_lost/);
  assert.equal(permits, 1);
  assert.throws(() => budget.assertLive(), /lease_lost/);
  const disconnected = createRequestBudget(
    async () => {
      throw new Error('offline');
    },
    { _id: 'job', token: 'token' },
    'worker',
  );
  await assert.rejects(() => disconnected.acquire(), /lease_lost/);
});

test('session block ends waiting without a request', async () => {
  const budget = createRequestBudget(
    async (operation) =>
      operation === 'heartbeat' ? { ok: true } : { granted: false, sessionState: 'login_needed' },
    { _id: 'job', token: 'token' },
    'worker',
  );
  await assert.rejects(() => budget.acquire(), /login_needed/);
  assert.equal(budget.requests, 0);
});

test('429 publishes shared cooldown before reporting the failure', async () => {
  let cooldown = 0;
  const now = Date.now();
  await assert.rejects(
    () =>
      inspectListingResponse(
        { status: () => 429, headers: () => ({ 'retry-after': '600' }) },
        async (operation, payload) => {
          assert.equal(operation, 'cooldown');
          cooldown = Number(payload?.until);
        },
      ),
    /rate_limited/,
  );
  assert.ok(cooldown >= now + 600_000);
  assert.equal(retryAfterTime('120', 1000), 121000);
  assert.equal(retryAfterTime('Thu, 01 Jan 1970 00:10:00 GMT', 0), 600000);
  assert.equal(retryAfterTime('invalid', 0), 900000);
});

test('challenge and login statuses cannot be parsed as empty offers', async () => {
  const service = async () => undefined;
  await assert.rejects(
    () => inspectListingResponse({ status: () => 403, headers: () => ({}) }, service),
    /challenge/,
  );
  await assert.rejects(
    () => inspectListingResponse({ status: () => 401, headers: () => ({}) }, service),
    /login_needed/,
  );
  await assert.rejects(
    () => inspectListingResponse({ status: () => 503, headers: () => ({}) }, service),
    /transient/,
  );
});
