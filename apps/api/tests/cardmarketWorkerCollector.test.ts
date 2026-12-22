import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import {
  parseCardmarketPage,
  type WorkerTarget,
} from '../src/marketPrices/cardmarketWorkerCollector.js';

// Listing-only excerpt from the observed product DOM; no scripts, cookies or form tokens.
const html = readFileSync(new URL('./fixtures/cardmarket-psyduck.html', import.meta.url), 'utf8');
const url =
  'https://www.cardmarket.com/en/Pokemon/Products/Singles/Ascended-Heroes/Psyduck-V2-ASC226';
const target: WorkerTarget = {
  productUrl: 'https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837',
  cardName: 'Psyduck',
  language: 'fr',
  finish: 'regular',
  flags: [],
  condition: 'NM',
  countryPolicy: 'be_fr',
};
const parse = (source = html, patch: Partial<WorkerTarget> = {}) =>
  parseCardmarketPage(source, { ...target, ...patch }, url, 1700000000000, {
    priceOrderVerified: true,
    ...((patch.finish ?? target.finish) === 'regular' ? { finishFilter: 'regular' as const } : {}),
  });

test('real DOM resolves numeric product identity and reads exact seller counts, location and comments', () => {
  const result = parse();
  assert.equal(result.offers[0].sellerName, 'Linobuzy');
  assert.equal(result.offers[0].priceMinor, 4100);
  assert.equal(result.offers[0].sellerSalesCount, 143);
  assert.equal(result.offers[0].sellerCountry, 'FR');
  assert.equal(result.offers[0].comment, 'envoi soigné et rapide');
  assert.ok(result.offers.some((offer) => offer.sellerCountry === 'BE'));
  assert.equal(result.coverage, 'partial');
  assert.equal(result.firstPriceVerified, true);
  assert.equal(result.hasMore, true);
  const excellent = parse(html, { condition: 'EX' });
  assert.equal(
    excellent.offers.find((offer) => offer.sellerName === 'LeBordelMagique')?.sellerSalesCount,
    2466,
  );
  assert.equal(excellent.offers[0].sellerSalesDisplay, null);
});

test('country filtering precedes top twenty; non-French cards retain other and unknown countries', () => {
  const $ = load(html),
    base = $('#table .article-row').first().clone();
  $('#table .table-body').empty();
  for (let i = 0; i < 45; i++) {
    const row = base.clone().attr('id', `articleRow${i + 1}`);
    row.find('.article-condition .badge').text('NM');
    row.find('.color-primary').text(`${i + 1},00 €`);
    row
      .find('[aria-label^="Item location:"]')
      .attr('aria-label', `Item location: ${i < 25 ? 'Germany' : 'Belgium'}`)
      .removeAttr('data-bs-original-title');
    $('#table .table-body').append(row);
  }
  const french = parse($.html());
  assert.equal(french.offers.length, 20);
  assert.equal(french.offers[0].priceMinor, 2600);
  assert.ok(french.offers.every((offer) => offer.sellerCountry === 'BE'));
  assert.equal(french.coverage, 'top_k_verified');
  $('.product-attributes [aria-label="French"]')
    .attr('aria-label', 'English')
    .attr('data-bs-original-title', 'English');
  const english = parse($.html(), { language: 'en', countryPolicy: 'all' });
  assert.equal(english.offers[0].priceMinor, 100);
  assert.equal(english.offers[0].sellerCountry, 'DE');
  $('[aria-label^="Item location:"]').removeAttr('aria-label');
  assert.equal(
    parse($.html(), { language: 'en', countryPolicy: 'all' }).offers[0].sellerCountry,
    null,
  );
  assert.equal(parse($.html(), { language: 'en', countryPolicy: 'all' }).firstPriceVerified, true);
});

test('unknown French location or a malformed earlier price prevents verified minimum', () => {
  const $ = load(html);
  $('[aria-label^="Item location:"]').removeAttr('aria-label').removeAttr('data-bs-original-title');
  const unknown = parse($.html());
  assert.equal(unknown.offers.length, 0);
  assert.equal(unknown.coverage, 'partial');
  assert.equal(unknown.firstPriceVerified, false);
  const malformed = load(html);
  malformed('.article-row').first().find('.color-primary').text('unreadable');
  assert.equal(parse(malformed.html()).firstPriceVerified, false);
});

test('empty supply, login-gated pagination and missing DOM remain different states', () => {
  const $ = load(html);
  $('#loadMoreButton').text('Log in to see more offers');
  const gated = parse($.html());
  assert.equal(gated.needsLogin, true);
  assert.equal(gated.coverage, 'partial');
  assert.ok(gated.offers.length);
  $('.table-body').empty().append('<div class="alert">No articles available</div>');
  $('#loadMoreButton').remove();
  const empty = parse($.html());
  assert.equal(empty.coverage, 'exhausted');
  assert.equal(empty.offers.length, 0);
  $('.alert').remove();
  assert.throws(() => parse($.html()), /unknown_dom/);
  assert.throws(() => parse('<title>Just a moment</title>'), /challenge/);
});

test('identity mismatch, wrong condition and unproven foil cannot populate another target', () => {
  assert.throws(() => parse(html.replace('value="869837"', 'value="123"')), /identity_mismatch/);
  assert.throws(
    () => parseCardmarketPage(html, target, 'https://attacker.example' + new URL(url).pathname),
    /identity_mismatch/,
  );
  assert.equal(parse(html, { condition: 'PO' }).offers.length, 0);
  const foil = parse(html, { finish: 'holo' });
  assert.equal(foil.coverage, 'partial');
  assert.equal(foil.offers.length, 0);
  const $ = load(html);
  $('.product-attributes').append('<span title="Reverse Holo"></span>');
  assert.equal(parse($.html(), { finish: 'regular' }).offers.length, 0);
  assert.ok(parse($.html(), { finish: 'reverse' }).offers.length);
});

test('comments are bounded by UTF-8 bytes and abbreviated sales do not become exact counts', () => {
  const $ = load(html);
  $('.sell-count').removeAttr('data-bs-original-title').removeAttr('title').text('2K');
  $('.product-comments').text('é'.repeat(2000));
  const listing = parse($.html()).offers[0];
  assert.equal(listing.sellerSalesCount, null);
  assert.equal(listing.sellerSalesDisplay, '2K');
  assert.equal(Buffer.byteLength(listing.comment!), 2048);
  assert.equal(listing.commentTruncated, true);
});

test('missing finish evidence cannot yield verified regular or empty reverse markets', () => {
  const $ = load(html);
  $('#loadMoreButton').remove();
  for (const finish of ['regular', 'reverse', 'holo']) {
    const result = parseCardmarketPage($.html(), { ...target, finish }, url);
    assert.equal(result.coverage, 'partial');
    assert.equal(result.firstPriceVerified, false);
    assert.equal(result.offers.length, 0);
  }
});

test('a verified filter for another finish cannot prove this target empty', () => {
  assert.throws(
    () =>
      parseCardmarketPage(html, { ...target, finish: 'reverse' }, url, Date.now(), {
        finishFilter: 'regular',
      }),
    /filter_mismatch/,
  );
});

test('ascending sampled prices cannot establish an unseen market minimum without sort evidence', () => {
  const sample = parseCardmarketPage(html, target, url, Date.now(), { finishFilter: 'regular' });
  assert.ok(sample.offers.length > 0);
  assert.equal(sample.coverage, 'partial');
  assert.equal(sample.firstPriceVerified, false);
  const $ = load(html);
  $('#loadMoreButton').remove();
  const rows = $('#table .article-row').toArray().reverse();
  $('#table .table-body').empty().append(rows);
  const complete = parseCardmarketPage($.html(), target, url, Date.now(), {
    finishFilter: 'regular',
    exhausted: true,
  });
  assert.equal(complete.coverage, 'exhausted');
  assert.equal(complete.firstPriceVerified, true);
  assert.equal(complete.offers[0].priceMinor, 4100);
});
