import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { load } from 'cheerio';
import type { ConvexAccountRepository } from '../src/db/accountRepository.js';
const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
Object.assign(process.env, {
  CONVEX_URL: 'https://example.convex.cloud',
  CONVEX_AUTH_SECRET: 'x'.repeat(32),
  R2_ENDPOINT: 'https://storage.example.test',
  R2_BUCKET: 'test',
  R2_ACCESS_KEY_ID: 'test',
  R2_SECRET_ACCESS_KEY: 'test',
  JWT_ISSUER: 'https://api.example.test',
  JWT_AUDIENCE: 'test',
  JWT_PRIVATE_KEY_PEM: keys.privateKey,
  JWT_PUBLIC_KEY_PEM: keys.publicKey,
  WEB_ORIGIN: 'https://example.test',
});
const { marketCaptureRoutes } = await import('../src/routes/marketCapture.js');
const { issueToken } = await import('../src/auth/tokens.js');
const session = await issueToken('employee');
const capture = {
  requestId: 'one',
  productUrl: 'https://www.cardmarket.com/en/Pokemon/Products/Singles/Base-Set/Pikachu',
  productName: 'Pikachu',
  externalProductId: null,
  observedAt: Date.now(),
  parserVersion: 'cardmarket-dom/1.0.0',
  page: 1,
  hasNextPage: null,
  coverage: 'visible-page',
  filters: [],
  rowsSeen: 1,
  rowsSkipped: 0,
  offers: [
    {
      listingId: '123',
      priceMinor: 100,
      currency: 'EUR',
      quantity: null,
      condition: 'NM',
      language: 'zh-Hant',
      shippingMinor: null,
      seller: null,
    },
  ],
};
const headers = {
  'Content-Type': 'application/json',
  Authorization: `Bearer mcap_${'a'.repeat(43)}`,
};
test('capture endpoint bounds payload, validates metadata, hashes credentials and reports unavailable separately', async () => {
  let calls = 0,
    error = '';
  const app = marketCaptureRoutes({} as ConvexAccountRepository, async (operation, payload) => {
    calls++;
    assert.equal(operation, 'ingest');
    assert.match(payload.tokenHash as string, /^[a-f0-9]{64}$/);
    assert.equal('token' in payload, false);
    if (error) throw new Error(error);
    return { captureId: 'id', observations: 1, replayed: false };
  });
  const send = (data: unknown, h: Record<string, string> = headers) =>
    app.request('/market-capture/observations', {
      method: 'POST',
      headers: h,
      body: JSON.stringify(data),
    });
  assert.equal((await send(capture, {})).status, 401);
  assert.equal((await send({ ...capture, cookies: 'secret' })).status, 400);
  assert.equal((await send({ ...capture, productUrl: 'not a URL' })).status, 400);
  assert.equal(
    (await send({ ...capture, offers: Array(101).fill(capture.offers[0]) })).status,
    400,
  );
  assert.equal((await send({ ...capture, productName: 'x'.repeat(140000) })).status, 413);
  assert.equal(calls, 0);
  const response = await send(capture);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  for (const [code, status] of [
    ['INVALID_MARKET_CREDENTIAL', 401],
    ['MARKET_RETRY_CONFLICT', 409],
    ['MARKET_RATE_LIMIT', 429],
    ['network unavailable', 503],
  ] as const) {
    error = code;
    assert.equal((await send(capture)).status, status);
  }
});
test('credential issuance and revoke require live session and cookie CSRF protection', async () => {
  let calls = 0;
  const app = marketCaptureRoutes(
    { isSessionValid: async () => true } as unknown as ConvexAccountRepository,
    async (operation, payload) => {
      calls++;
      assert.equal(payload.actor, 'employee');
      if (operation === 'issue') {
        assert.match(payload.tokenHash as string, /^[a-f0-9]{64}$/);
        return 'credential-id';
      }
      return { revoked: true };
    },
  );
  const body = JSON.stringify({ label: 'Browser', days: 30 });
  assert.equal(
    (
      await app.request('/market-capture/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await app.request('/market-capture/credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `session=${session}`,
          Origin: 'https://evil.test',
        },
        body,
      })
    ).status,
    403,
  );
  assert.equal(calls, 0);
  const response = await app.request('/market-capture/credentials', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
    body,
  });
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.match(result.token, /^mcap_[A-Za-z0-9_-]{43}$/);
  assert.equal(result.scope, 'market:capture');
  assert.equal(
    (
      await app.request('/market-capture/credentials/credential-id/revoke', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session}` },
      })
    ).status,
    200,
  );
});
function parseFixture(html: string) {
  const $ = load(html);
  function wrap(e: any): any {
    return e
      ? {
          id: $(e).attr('id') ?? '',
          textContent: $(e).text(),
          getAttribute: (name: string) => $(e).attr(name) ?? null,
          querySelector: (selector: string) => wrap($(e).find(selector).get(0)),
          querySelectorAll: (selector: string) => $(e).find(selector).toArray().map(wrap),
        }
      : null;
  }
  const doc = {
    title: $('title').text(),
    querySelector: (selector: string) => wrap($(selector).get(0)),
    querySelectorAll: (selector: string) => $(selector).toArray().map(wrap),
  };
  const sandbox = { module: { exports: {} as any }, URL };
  vm.runInNewContext(
    readFileSync(new URL('../../cardmarket-extension/parser.js', import.meta.url), 'utf8'),
    sandbox,
  );
  return sandbox.module.exports.parseVisitedCardmarket(
    doc,
    capture.productUrl + '?site=2&language=9',
    Date.now(),
    'test',
  );
}
test('extension DOM fixture captures offers only, distinguishes Chinese scripts and preserves partial coverage', () => {
  const html =
    '<title>Pikachu</title><h1>Pikachu</h1><div class="price-trend">0,01 €</div><div id="table"><div class="table-body"><div class="article-row" id="articleRow123"><div class="col-offer"><div class="price-container"><span class="color-primary">1.234,56 €</span></div><div class="amount-container">2</div></div><div class="article-condition"><span class="badge">NM</span></div><div class="product-attributes"><span class="icon" title="Traditional Chinese"></span></div></div><div class="article-row" id="articleRow124"><span>unknown price</span></div></div></div>';
  const result = parseFixture(html);
  assert.equal(result.offers.length, 1);
  assert.equal(result.offers[0].priceMinor, 123456);
  assert.equal(result.offers[0].language, 'zh-Hant');
  assert.equal(result.offers[0].quantity, 2);
  assert.equal(result.offers[0].shippingMinor, null);
  assert.equal(result.coverage, 'partial-page');
  assert.equal(result.rowsSkipped, 1);
  assert.equal(result.page, 2);
  assert.equal(result.productUrl, capture.productUrl);
  assert.equal(result.filters.length, 2);
  assert.equal(
    parseFixture(html.replace('Traditional Chinese', 'Simplified Chinese')).offers[0].language,
    'zh-Hans',
  );
  assert.equal(
    parseFixture(html.replace('Traditional Chinese', 'Chinese')).offers[0].language,
    'zh',
  );
  for (const [label, code] of [
    ['Polish', 'pl'],
    ['Indonesian', 'id'],
    ['Thai', 'th'],
    ['Latin American Spanish', 'es-419'],
    ['Chinois simplifié', 'zh-Hans'],
  ])
    assert.equal(parseFixture(html.replace('Traditional Chinese', label)).offers[0].language, code);
  assert.throws(
    () => parseFixture('<h1>Minimum 1 €</h1><div class="price-trend">1 €</div>'),
    /Offer table unavailable/,
  );
});
test('parser keeps visible shipping/currency, ignores hidden offers and keeps unknown page coverage', () => {
  const row = (price: string, extra = '') =>
    `<h1>Card</h1><div id="table"><div class="table-body"><div class="article-row" id="articleRow42" ${extra}><div class="col-offer"><div class="price-container"><span class="color-primary">${price}</span></div></div><div class="shipping-cost">£2.50</div><div class="product-attributes"><span class="icon" title="english"></span></div></div></div></div><div class="pagination"><a aria-label="Weiter" href="?site=3">Next</a></div>`;
  const p = parseFixture(row('£10.25'));
  assert.equal(p.offers[0].currency, 'GBP');
  assert.equal(p.offers[0].shippingMinor, 250);
  assert.equal(p.offers[0].language, 'en');
  assert.equal(p.hasNextPage, null);
  assert.equal(parseFixture(row('£10.25', 'hidden')).offers.length, 0);
  assert.equal(parseFixture(row('$10.25')).offers.length, 0);
});

test('lifetime creation and credential management require authentication and use scoped actor', async () => {
  const calls: Array<{ operation: string; payload: Record<string, unknown> }> = [];
  const app = marketCaptureRoutes(
    { isSessionValid: async () => true } as unknown as ConvexAccountRepository,
    async (operation, payload) => {
      calls.push({ operation, payload });
      if (operation === 'issue') return 'lifetime-id';
      if (operation === 'list') return { items: [], nextCursor: null };
      return { deleted: true };
    },
  );
  const auth = { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' };
  const created = await app.request('/market-capture/credentials', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ label: 'Lifetime', days: null }),
  });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).expiresAt, null);
  assert.equal(calls[0].payload.expiresAt, null);
  assert.equal((await app.request('/market-capture/credentials')).status, 401);
  assert.equal(
    (await app.request('/market-capture/credentials/lifetime-id', { method: 'DELETE' })).status,
    401,
  );
  assert.equal(
    (await app.request('/market-capture/credentials/lifetime-id', {
      method: 'DELETE', headers: { Cookie: `session=${session}`, Origin: 'https://evil.test' },
    })).status,
    403,
  );
  assert.equal(
    (await app.request('/market-capture/credentials?limit=51', { headers: auth })).status,
    400,
  );
  assert.equal(
    (await app.request('/market-capture/credentials?limit=1&cursor=next', { headers: auth }))
      .status,
    200,
  );
  assert.deepEqual(calls.at(-1), {
    operation: 'list',
    payload: { actor: 'employee', limit: 1, cursor: 'next' },
  });
  assert.equal(
    (
      await app.request('/market-capture/credentials/lifetime-id', {
        method: 'DELETE',
        headers: auth,
      })
    ).status,
    200,
  );
  assert.deepEqual(calls.at(-1), {
    operation: 'remove',
    payload: { actor: 'employee', credentialId: 'lifetime-id' },
  });
});
