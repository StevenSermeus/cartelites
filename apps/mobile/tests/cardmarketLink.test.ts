import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardmarketOfferFilters,
  cardmarketSearchUrl,
  cardmarketProduct,
  cardmarketProductUrl,
  resolveCardmarketProduct,
} from '../src/features/scanner/cardmarketLink';
const card = {
  name: 'Giratina Lv.48',
  setName: 'Extension inconnue',
  printedNumber: '009/127',
  reference: {
    provider: 'cardcorpus' as const,
    setId: 's',
    cardId: '9',
    printedLanguage: 'fr',
    catalogueVersion: '1',
  },
};
test('search uses name and collector number, not numerical level or unmapped expansion', () => {
  const url = new URL(cardmarketSearchUrl(card));
  assert.equal(url.origin, 'https://www.cardmarket.com');
  assert.equal(url.searchParams.get('searchString'), 'Giratina 009');
  assert.equal(
    new URL(cardmarketSearchUrl(card, true)).searchParams.get('searchString'),
    'Giratina',
  );
});
test('retains LV.X and safely encodes names', () => {
  assert.equal(
    new URL(cardmarketSearchUrl({ ...card, name: 'Giratina LV.X' })).searchParams.get(
      'searchString',
    ),
    'Giratina LV.X 009',
  );
  const url = new URL(
    cardmarketSearchUrl({ ...card, name: 'Évoli & Pikachu #1', printedNumber: '' }),
  );
  assert.equal(url.searchParams.get('searchString'), 'Évoli & Pikachu #1');
  assert.equal(url.hash, '');
});

test('exact variant wins over card products and preserves reverse holo metadata', () => {
  const selected = {
    ...card,
    reference: { ...card.reference, setId: 'english/base-set', variantId: 'reverse' },
  };
  const data = {
    set: selected.reference.setId,
    cards: {
      '9': {
        cardmarket: [123, 456],
        variants: { reverse: { cardmarket: { product: 456, reverseHolo: true } } },
      },
    },
  };
  assert.deepEqual(cardmarketProduct(selected, data), {
    product: 456,
    reverseHolo: true,
    scope: 'variant',
  });
  assert.equal(
    cardmarketProduct(
      { ...selected, reference: { ...selected.reference, variantId: 'missing' } },
      data,
    ),
    null,
  );
  assert.equal(cardmarketProduct(selected, { ...data, set: 'other' }), null);
  assert.equal(
    cardmarketProduct(card, { set: 's', cards: { '9': { cardmarket: [123, 456] } } }),
    null,
  );
  assert.deepEqual(cardmarketProduct(card, { set: 's', cards: { '9': { cardmarket: [123] } } }), {
    product: 123,
    scope: 'card',
  });
});
test('malformed marketplace entries cannot create a direct URL', () => {
  for (const id of [-1, 0, 1.5, '123', NaN]) {
    assert.equal(cardmarketProduct(card, { set: 's', cards: { '9': { cardmarket: [id] } } }), null);
  }
  assert.equal(cardmarketProduct(card, null), null);
  assert.equal(
    cardmarketProductUrl(123),
    'https://www.cardmarket.com/en/Pokemon/Products?idProduct=123',
  );
  assert.throws(() => cardmarketProductUrl(-1));
});
test('resolver requests exact set and propagates network failure for search fallback', async () => {
  const selected = { ...card, reference: { ...card.reference, setId: 'french/platine' } };
  const signal = new AbortController().signal;
  const transport = (async (url, options) => {
    assert.equal(url, 'https://pokemon.cardcorpus.com/v1/marketplaces/french/platine.json');
    assert.equal(options?.signal, signal);
    return new Response(
      JSON.stringify({ set: 'french/platine', cards: { '9': { cardmarket: [456] } } }),
    );
  }) as typeof fetch;
  assert.deepEqual(await resolveCardmarketProduct(selected, signal, transport), {
    product: 456,
    scope: 'card',
  });
  await assert.rejects(
    resolveCardmarketProduct(
      selected,
      signal,
      (async () => new Response('', { status: 503 })) as typeof fetch,
    ),
  );
});

test('offer links preserve product/search identity and select printed language plus NM or better', () => {
  for (const [language, id] of [
    ['fr', '2'],
    ['en', '1'],
    ['ja', '7'],
    ['zh-Hans', '6'],
    ['zh-Hant', '11'],
  ]) {
    const url = new URL(cardmarketOfferFilters(cardmarketProductUrl(123), language));
    assert.equal(url.searchParams.get('idProduct'), '123');
    assert.equal(url.searchParams.get('language'), id);
    assert.equal(url.searchParams.get('minCondition'), '2');
  }
  const url = new URL(cardmarketOfferFilters(cardmarketSearchUrl(card), 'fr'));
  assert.equal(url.searchParams.get('searchString'), 'Giratina 009');
});

test('French Celebrations Charizard resolves exact holo product through explicit counterpart', async () => {
  const fixtures = JSON.parse(
    readFileSync(new URL('./fixtures/celebrations-marketplace.json', import.meta.url), 'utf8'),
  );
  const source = {
    ...card,
    reference: { ...card.reference, setId: 'french/celebrations', cardId: '4', variantId: 'holo' },
  };
  const transport = (async (url: string) => {
    const path = url.replace('https://pokemon.cardcorpus.com/v1/', '').replace(/\.json$/, '');
    return fixtures[path]
      ? new Response(JSON.stringify(fixtures[path]))
      : new Response('', { status: 404 });
  }) as typeof fetch;
  const product = await resolveCardmarketProduct(source, new AbortController().signal, transport);
  assert.deepEqual(product, { product: 576772, scope: 'variant' });
  const url = new URL(cardmarketOfferFilters(cardmarketProductUrl(product!.product), 'fr'));
  assert.equal(url.searchParams.get('idProduct'), '576772');
  assert.equal(url.searchParams.get('language'), '2');
  assert.equal(url.searchParams.get('minCondition'), '2');
  assert.equal(url.searchParams.has('searchString'), false);
  fixtures['paintings/charizard-2dke'].prints['french/celebrations'][
    '4'
  ].links.counterparts.english.via = 'original';
  assert.equal(
    await resolveCardmarketProduct(source, new AbortController().signal, transport),
    null,
  );
  delete fixtures['paintings/charizard-2dke'].prints['french/celebrations']['4'].links.counterparts
    .english.via;
  fixtures['sets/english/celebrations'].cards[0].variants[0].material = 'metal';
  assert.equal(
    await resolveCardmarketProduct(source, new AbortController().signal, transport),
    null,
  );
});
