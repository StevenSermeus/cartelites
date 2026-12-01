import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PORT ??= '3001';
process.env.CONVEX_URL ??= 'http://127.0.0.1:3210';
process.env.CONVEX_AUTH_SECRET ??= 'x'.repeat(32);
process.env.R2_ENDPOINT ??= 'https://account-id.r2.cloudflarestorage.com';
process.env.R2_BUCKET ??= 'private bucket';
process.env.R2_ACCESS_KEY_ID ??= 'r2-access';
process.env.R2_SECRET_ACCESS_KEY ??= 'r2-secret';
process.env.JWT_ISSUER ??= 'http://127.0.0.1:3001';
process.env.JWT_AUDIENCE ??= 'test';
process.env.JWT_PRIVATE_KEY_PEM ??= 'test';
process.env.JWT_PUBLIC_KEY_PEM ??= 'test';
process.env.WEB_ORIGIN ??= 'http://localhost:5174';
process.env.PUBLIC_SITE_URL = 'https://cartelites.example';

const { publicCardRoutes } = await import('../src/routes/publicCard.js');
type Card = import('../src/routes/publicCard.js').PublicCard;

const base = {
  publicId: 'abcd2345', name: 'Pikachu <script>', productType: 'card' as const, series: 'Base', identifier: '58/102',
  language: 'fr', condition: 'NM', priceCents: 1250, quantity: 1, availability: 'available' as const, hasPhoto: true,
};

test('public card page renders live data, share URL and no internal fields', async () => {
  let card: Card | null = base;
  const requested: string[] = [];
  const app = publicCardRoutes(async id => { requested.push(id); return card; });
  const response = await app.request('/c/ABCD2345');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const html = await response.text();
  assert.deepEqual(requested, ['abcd2345']);
  assert.match(html, /12,50/);
  assert.match(html, /Near Mint \(NM\)/);
  assert.match(html, />Disponible</);
  assert.match(html, /value="https:\/\/cartelites\.example\/c\/abcd2345"/);
  assert.match(html, /Copier le lien/);
  assert.match(html, /src="\/c\/abcd2345\/photo"/);
  assert.doesNotMatch(html, /Pikachu <script>/);
  assert.match(html, /Pikachu &lt;script&gt;/);
  const nonce = response.headers.get('content-security-policy')?.match(/nonce-([^']+)/)?.[1];
  assert.ok(nonce && html.includes(`<script nonce="${nonce}">`));

  card = { ...base, priceCents: 1999, availability: 'sold' };
  const sold = await (await app.request('/c/abcd2345/')).text();
  assert.match(sold, /19,99/);
  assert.match(sold, />Vendue</);
});

test('unknown or malformed identifiers return a 404 « Carte introuvable » page', async () => {
  const app = publicCardRoutes(async () => null);
  for (const path of ['/c/zzzzzzzz', '/c/not-an-id', '/c/abcd2345/extra/path']) {
    const response = await app.request(path);
    assert.equal(response.status, 404, path);
    assert.match(await response.text(), /Carte introuvable/);
  }
});

test('a backend outage is not reported as a missing card', async () => {
  const app = publicCardRoutes(async () => { throw new Error('offline'); });
  const response = await app.request('/c/abcd2345');
  assert.equal(response.status, 503);
});
