import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCardIds, loadDemoCatalogue } from '../scripts/demo-catalogue';

const transport = (overrides = {}) => (async (input: string | URL | Request) => {
  const id = String(input).split('/').at(-1)!;
  const split = id.lastIndexOf('-');
  const setId = id.slice(0, split), localId = id.slice(split + 1);
  return new Response(JSON.stringify({ id, name: `Carte ${id}`, localId,
    set: { id: setId, name: `Série ${setId}`, cardCount: { official: 165 } },
    image: `https://assets.tcgdex.net/fr/sv/${setId}/${localId}`, ...overrides,
  }));
}) as typeof fetch;

test('demo metadata and image are read together by exact catalogue id', async () => {
  const cards = await loadDemoCatalogue(transport());
  assert.deepEqual(cards.map((card) => card.catalogueCardId), [...demoCardIds]);
  assert.equal(cards[0].name, `Carte ${demoCardIds[0]}`);
  assert.equal(cards[0].identifier, '238/165');
  assert.equal(cards[2].identifier, '006/165');
  assert.equal(cards[0].language, 'fr');
  assert.equal(cards[0].catalogueImageUrl, 'https://assets.tcgdex.net/fr/sv/sv08/238/high.webp');
  assert.equal(cards[2].catalogueImageUrl, 'https://assets.tcgdex.net/fr/sv/sv03.5/006/high.webp');
});

test('demo refuses mismatched ids and leaves absent artwork empty', async () => {
  await assert.rejects(loadDemoCatalogue(transport({ id: 'different-edition' })), /Métadonnées/);
  const cards = await loadDemoCatalogue(transport({ image: undefined }));
  assert.equal(cards[0].catalogueImageUrl, undefined);
});
