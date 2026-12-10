import test from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env, {
  CONVEX_URL: 'http://localhost:3210',
  CONVEX_AUTH_SECRET: 'x'.repeat(32),
  R2_ENDPOINT: 'http://localhost:9000',
  R2_BUCKET: 'test',
  R2_ACCESS_KEY_ID: 'test',
  R2_SECRET_ACCESS_KEY: 'test',
  JWT_ISSUER: 'http://localhost',
  JWT_AUDIENCE: 'test',
  JWT_PRIVATE_KEY_PEM: 'test',
  JWT_PUBLIC_KEY_PEM: 'test',
  WEB_ORIGIN: 'http://localhost:5174',
});
test('catalog HTTP routes bound input and preserve state without upstream fallback', async () => {
  const { cardCatalogRoutes } = await import('../src/routes/cardCatalog');
  let calls = 0;
  const metrics: any[] = [];
  const app = cardCatalogRoutes(
    async (name, args) => {
      calls++;
      assert.equal(name, 'catalog:search');
      assert.equal(args.language, 'zh-Hant');
      assert.equal(args.query, '皮卡丘 001');
      return { status: 'empty', items: [], nextCursor: null };
    },
    (e) => metrics.push(e),
  );
  const r = await app.request(
    '/api/v1/card-catalog/search?language=zh-Hant&query=' + encodeURIComponent('皮卡丘 001'),
  );
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 'empty');
  assert.equal((await app.request('/api/v1/card-catalog/search?size=999')).status, 400);
  assert.equal(calls, 1);
  assert.deepEqual(
    metrics.map((x) => x.status),
    ['empty', 'invalid'],
  );
  const unavailable = cardCatalogRoutes(async () => {
    throw Error('offline');
  });
  const down = await unavailable.request('/api/v1/card-catalog/games');
  assert.equal(down.status, 503);
  assert.equal((await down.json()).status, 'unavailable');
});

test('catalog HTTP routes preserve initialization state without turning it into an outage', async () => {
  const { cardCatalogRoutes } = await import('../src/routes/cardCatalog');
  const metrics: { status: string }[] = [];
  const app = cardCatalogRoutes(
    async () => ({ status: 'not_initialized', items: [] }),
    (event) => metrics.push(event),
  );
  const response = await app.request('/api/v1/card-catalog/games');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'not_initialized', items: [] });
  assert.equal(metrics[0].status, 'not_initialized');
});

test('species search supports all languages, preserves suggestions and rejects malformed selection', async () => {
  const { cardCatalogRoutes } = await import('../src/routes/cardCatalog');
  const response = {
    status: 'empty',
    items: [],
    nextCursor: null,
    suggestions: [{ id: 25, name: 'Pikachu' }],
  };
  const calls: any[] = [];
  const app = cardCatalogRoutes(async (name, args) => {
    calls.push({ name, args });
    return response;
  });
  const result = await app.request(
    '/api/v1/card-catalog/search?gameId=pokemon&language=all&query=pika%20203&speciesId=25',
  );
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), response);
  assert.equal(calls[0].args.speciesId, 25);
  assert.equal(calls[0].args.language, 'all');
  assert.equal(calls[0].args.query, 'pika 203');
  for (const speciesId of ['0', '-1', '1.5', 'abc', '100001'])
    assert.equal(
      (await app.request('/api/v1/card-catalog/search?speciesId=' + speciesId)).status,
      400,
    );
  assert.equal((await app.request('/api/v1/card-catalog/series?language=all')).status, 400);
  assert.equal(
    (await app.request('/api/v1/card-catalog/detail?language=all&kind=card&id=card1')).status,
    400,
  );
  assert.equal(calls.length, 1);
});
