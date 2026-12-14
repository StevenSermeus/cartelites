import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogueRecommendationScore as score } from '../src/catalogueRanking';

const day = 86_400_000;
const now = 200 * day;
const card = { name: 'Pikachu', productType: 'card', stockedAt: now, salePriceCents: 2_000 };

test('affordable illustration rares lead; expensive SAR does not beat affordable AR', () => {
  const ar = { ...card, publicAttributes: { 'Rareté': 'AR' } };
  assert.ok(score(ar, now) > score(card, now));
  assert.ok(score(ar, now) > score({ ...card, variant: 'SAR', salePriceCents: 20_000 }, now));
  assert.ok(score(ar, now) > score({ ...card, variant: 'SAR' }, now));
  assert.equal(score({ ...card, variant: 'Special Illustration Rare' }, now), score({ ...card, name: 'Pikachu SAR' }, now));
  assert.equal(score({ ...card, name: 'Charizard' }, now), score({ ...card, name: 'Dracaufeu' }, now));
  assert.equal(score({ ...card, productType: 'sealed', variant: 'SAR' }, now), score({ ...card, productType: 'sealed' }, now));
});

test('old stock progressively overtakes new cards, with bounded and stable scores', () => {
  assert.ok(score({ ...card, stockedAt: now - 60 * day }, now) > score({ ...card, stockedAt: now - 30 * day }, now));
  assert.ok(score({ ...card, stockedAt: now - 150 * day }, now) > score({ ...card, variant: 'SAR' }, now));
  assert.equal(score({ ...card, stockedAt: now - 180 * day }, now), score({ ...card, stockedAt: now - 500 * day }, now));
  assert.equal(score(card, now), score(card, now + 1000));
  assert.equal(score(card, now), score({ ...card, stockedAt: now + day }, now));
});

test('unknown prices receive no affordability bonus', () => {
  assert.ok(score(card, now) > score({ ...card, salePriceCents: undefined }, now));
  assert.equal(score({ ...card, salePriceCents: undefined }, now), score({ ...card, salePriceCents: 10_000 }, now));
});
