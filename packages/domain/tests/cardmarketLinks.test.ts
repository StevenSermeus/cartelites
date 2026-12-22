import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cardmarketMappedProduct,
  cardmarketMappedFinish,
  cardmarketMappedVariantFlags,
  canonicalCardmarketFinish,
  cardmarketMappingQuery,
  hasCardmarketLink,
  stockCardmarketUrl,
} from '../src/cardmarketLinks';
import { cardmarketProfileKey } from '../src/cardmarketProfileKey';

const reference = {
  provider: 'cardcorpus' as const,
  setId: 'sv3pt5',
  cardId: '199',
  printedLanguage: 'fr',
  catalogueVersion: '1',
};

test('a mapped stock card opens its exact product filtered on the card language', () => {
  const url = new URL(stockCardmarketUrl({ name: 'Dracaufeu ex', language: 'fr' }, 735297));
  assert.equal(url.searchParams.get('idProduct'), '735297');
  assert.equal(url.searchParams.get('language'), '2');
});

test('unmapped cards search by name and number, sealed products by name only', () => {
  const card = new URL(stockCardmarketUrl({ name: 'Pikachu', identifier: '025/165' }, null));
  assert.equal(card.searchParams.get('searchString'), 'Pikachu 025');
  assert.equal(card.searchParams.get('language'), null);
  const sealed = new URL(
    stockCardmarketUrl({ name: 'Display 151', identifier: 'X', productType: 'sealed' }, 12),
  );
  assert.equal(sealed.searchParams.get('searchString'), 'Display 151');
  assert.equal(sealed.searchParams.get('idProduct'), null);
});

test('only Pokémon stock gets a Cardmarket link', () => {
  assert.equal(hasCardmarketLink({ name: 'Carte' }), true);
  assert.equal(hasCardmarketLink({ name: 'Carte', tcg: 'riftbound' }), false);
  assert.equal(hasCardmarketLink({ name: 'Classeur', productType: 'other' }), false);
  assert.equal(hasCardmarketLink({ name: 'Display', productType: 'sealed', tcg: 'pokemon' }), true);
});

test('mapping lookup keeps variants exact and ignores ambiguous answers', () => {
  assert.equal(
    cardmarketMappingQuery({ provider: 'tcgdex', cardId: 'x', printedLanguage: 'fr' }),
    null,
  );
  assert.equal(cardmarketMappingQuery(reference)?.get('cardId'), '199');
  const one = { status: 'ok', items: [{ product: 5, scope: 'card' }] };
  assert.equal(cardmarketMappedProduct(reference, one)?.product, 5);
  assert.equal(cardmarketMappedProduct({ ...reference, variantId: 'rh' }, one), null);
  assert.equal(
    cardmarketMappedProduct(reference, { status: 'ok', items: [one.items[0], one.items[0]] }),
    null,
  );
});

test('mapped finish selects the same trusted worker profile as stock enrollment', () => {
  const mapped = cardmarketMappedProduct(reference, {
    status: 'ok',
    items: [{ product: 735297, scope: 'variant', finish: 'Holo' }],
  });
  assert.equal(cardmarketMappedFinish(mapped), 'holo');
  assert.equal(
    cardmarketProfileKey({
      url: 'https://www.cardmarket.com/en/Pokemon/Products?idProduct=735297',
      language: 'fr',
      finish: cardmarketMappedFinish(mapped)!,
    }),
    cardmarketProfileKey({
      url: 'https://www.cardmarket.com/en/Pokemon/Products?idProduct=735297',
      language: 'fr',
      finish: 'holo',
    }),
  );
  assert.equal(
    cardmarketMappedFinish(
      cardmarketMappedProduct(reference, {
        status: 'ok',
        items: [{ product: 735297, scope: 'variant', finish: 'Reverse', reverseHolo: true }],
      }),
    ),
    'reverse',
  );
});

test('first-edition metadata produces the stock profile flag; unknown editions and variants fail closed', () => {
  const mapped = cardmarketMappedProduct(reference, {
    status: 'ok',
    items: [{ product: 735297, scope: 'variant', finish: 'Holo', edition: '1st Edition', variant: 'standard' }],
  });
  const flags = cardmarketMappedVariantFlags(mapped);
  assert.deepEqual(flags, ['firstEdition']);
  assert.equal(
    cardmarketProfileKey({
      url: 'https://www.cardmarket.com/en/Pokemon/Products?idProduct=735297',
      language: 'fr',
      finish: 'holo',
      flags: flags ?? [],
    }),
    cardmarketProfileKey({
      url: 'https://www.cardmarket.com/en/Pokemon/Products?idProduct=735297',
      language: 'fr',
      finish: 'holo',
      flags: ['firstEdition'],
    }),
  );
  assert.equal(
    cardmarketMappedVariantFlags({ edition: 'special anniversary', variant: 'standard' }),
    null,
  );
  assert.equal(
    cardmarketMappedVariantFlags({ edition: 'normal', variant: 'alt-art' }),
    null,
  );
  assert.deepEqual(cardmarketMappedVariantFlags({ edition: null, variant: null }), []);
});

test('finish mapping uses explicit labels and leaves unknown finishes unsupported', () => {
  assert.equal(canonicalCardmarketFinish('non-holo'), 'regular');
  assert.equal(canonicalCardmarketFinish('Non-Holofoil'), 'regular');
  assert.equal(canonicalCardmarketFinish('Holofoil'), 'holo');
  assert.equal(canonicalCardmarketFinish('Normal'), 'regular');
  assert.equal(canonicalCardmarketFinish('holofoil'), 'holo');
  assert.equal(canonicalCardmarketFinish('not-holo'), null);
  assert.equal(cardmarketMappedFinish({ finish: 'unknown' }), null);
  assert.equal(cardmarketMappedFinish({ finish: 'unknown' }, 'Reverse Holo'), 'reverse');
});
