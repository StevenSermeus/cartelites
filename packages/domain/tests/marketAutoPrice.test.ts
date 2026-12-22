import assert from 'node:assert/strict';
import test from 'node:test';
import {
  marketAutoPriceAmount,
  marketAutoPriceCanReplace,
  marketAutoPriceIdentity,
  marketAutoPriceRetryDelay,
  scanMarketReferenceCondition,
  shouldLoadScanMarketPrice,
} from '../src/marketAutoPrice';
import { purchaseEntryValue } from '../src/purchaseEntry';
import type { MarketPriceResult } from '../src/marketPrices';

const listing = (amountMinor: number, currency = 'EUR') => ({
  id: 'offer-1',
  source: 'cardmarket',
  provider: 'cardmarket_public',
  title: 'Card',
  url: 'https://www.cardmarket.com/fr/Pokemon/Products/Singles/test',
  imageUrl: null,
  state: 'active',
  format: 'fixed_price',
  price: { amountMinor, currency },
  priceRange: null,
  priceBasis: 'asking',
  shipping: null,
  buyerProtectionFee: null,
  totalBeforeShipping: null,
  soldAt: null,
  condition: 'NM',
  language: 'fr',
  gradingCompany: null,
  grade: null,
  collectorNumber: '1',
  setName: 'Set',
  match: { language: 'match', gradingCompany: 'unknown', grade: 'unknown', collectorNumber: 'match', setName: 'match' },
  matchConfidence: 'confirmed',
  matchReasons: [],
  warnings: [],
});

function result(overrides: Partial<MarketPriceResult> = {}): MarketPriceResult {
  return {
    source: 'cardmarket',
    provider: 'cardmarket_public',
    query: 'Card',
    mode: 'active',
    status: 'ready',
    listings: [listing(1234)] as MarketPriceResult['listings'],
    page: 1,
    nextPage: null,
    nextCursor: null,
    fetchedAt: '2026-12-22T00:00:00.000Z',
    cached: false,
    message: 'ready',
    limitations: [],
    condition: 'NM',
    firstPriceVerified: true,
    ...overrides,
  };
}

const request = (generation = 1, condition = 'NM', manualRevision = 0, identity = 'card-A') => ({
  generation,
  condition,
  manualRevision,
  identity,
});
const current = (generation = 1, condition = 'NM', manualRevision = 0, graded = false, identity = 'card-A') => ({
  generation,
  condition,
  manualRevision,
  graded,
  identity,
});

test('a newly scanned card starts with a Near Mint reference quote', () => {
  assert.equal(scanMarketReferenceCondition, 'NM');
  assert.equal(marketAutoPriceAmount(result(), request(), current()), 1234);
});

test('scan detail research mounts only for a visible card with a candidate', () => {
  const cards = [false, true, false, false].map((visible) =>
    shouldLoadScanMarketPrice(visible, true),
  );
  assert.deepEqual(cards, [false, true, false, false]);
  assert.equal(shouldLoadScanMarketPrice(true, false), false);
});

test('pending auto-price polling honors retry-after with a 10-second fallback and 5-second floor', () => {
  assert.equal(marketAutoPriceRetryDelay(undefined), 10_000);
  assert.equal(marketAutoPriceRetryDelay(2), 5_000);
  assert.equal(marketAutoPriceRetryDelay(5), 5_000);
  assert.equal(marketAutoPriceRetryDelay(45), 45_000);
});

test('a changed condition accepts only the new condition target and generation', () => {
  const changedRequest = request(2, 'EX');
  assert.equal(
    marketAutoPriceAmount(result({ condition: 'EX' }), changedRequest, current(2, 'EX')),
    1234,
  );
  assert.equal(marketAutoPriceAmount(result(), request(), current(2, 'EX')), null);
});

test('outdated responses and manual edits after request start cannot change the quote', () => {
  assert.equal(marketAutoPriceAmount(result(), request(4), current(5)), null);
  assert.equal(marketAutoPriceAmount(result(), request(4, 'NM', 7), current(4, 'NM', 8)), null);
});

test('a late response for card A cannot price card B, while its owned quote refreshes for B', () => {
  const identityA = marketAutoPriceIdentity({ name: 'Card A', identifier: '1', language: 'fr' });
  const identityB = marketAutoPriceIdentity({ name: 'Card B', identifier: '2', language: 'fr' });
  assert.notEqual(identityA, identityB);
  assert.equal(
    marketAutoPriceAmount(
      result(),
      request(1, 'NM', 0, identityA),
      current(2, 'NM', 0, false, identityB),
    ),
    null,
  );
  assert.equal(
    marketAutoPriceCanReplace({
      value: '12.34',
      manual: false,
      conditionChanged: false,
      identity: identityB,
      autoOwned: { amount: '12.34', identity: identityA },
    }),
    true,
  );
  assert.equal(
    marketAutoPriceCanReplace({
      value: '12.34',
      manual: true,
      conditionChanged: false,
      identity: identityB,
      autoOwned: { amount: '12.34', identity: identityA },
    }),
    false,
  );
  const normalProfile = marketAutoPriceIdentity({ name: 'Card A', identifier: '1', language: 'fr' });
  const firstEditionProfile = marketAutoPriceIdentity({
    name: 'Card A',
    identifier: '1',
    language: 'fr',
    variantFlags: ['firstEdition'],
  });
  assert.notEqual(normalProfile, firstEditionProfile);
  assert.equal(
    marketAutoPriceAmount(
      result(),
      request(3, 'NM', 0, normalProfile),
      current(3, 'NM', 0, false, firstEditionProfile),
    ),
    null,
  );
});

test('stale, unverified, non-EUR, zero, pending, and graded quotes never autofill', () => {
  const cases: MarketPriceResult[] = [
    result({ stale: true }),
    result({ firstPriceVerified: false }),
    result({ listings: [listing(1234, 'USD')] as MarketPriceResult['listings'] }),
    result({ listings: [listing(0)] as MarketPriceResult['listings'] }),
    result({ status: 'pending' }),
  ];
  for (const quote of cases) assert.equal(marketAutoPriceAmount(quote, request(), current()), null);
  assert.equal(marketAutoPriceAmount(result(), request(), current(1, 'NM', 0, true)), null);
});

test('autofilled market reference still uses the existing rachat discount calculation', () => {
  const referenceCents = marketAutoPriceAmount(result(), request(), current());
  assert.equal(
    purchaseEntryValue({ marketValue: (referenceCents! / 100).toFixed(2), discountPercent: '70' })
      ?.purchaseCents,
    864,
  );
});
