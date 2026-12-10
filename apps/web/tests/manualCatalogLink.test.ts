import test from 'node:test';
import assert from 'node:assert/strict';
import {
  manualCatalogLinkError,
  searchManualCatalogPage,
  manualCatalogLinkPayload,
  manualCatalogUnlinkPayload,
  mappingLanguages,
} from '../src/features/stock/manualCatalogLinkPayload';
import type { CatalogPage, CatalogRecord } from '../../../packages/domain/src/localCatalog';
const item = {
  _id: 'stock',
  name: 'Manual title',
  tcg: 'pokemon',
  language: 'ja',
  revision: 3,
  productRevision: 4,
};
const card: CatalogRecord = {
  id: 'card',
  kind: 'card',
  name: 'ピカチュウ',
  gameId: 'pokemon',
  language: 'ja',
  setId: 'set',
};
const printing: CatalogRecord = {
  ...card,
  id: 'printing',
  kind: 'printing',
  cardId: 'card',
  variant: 'reverse-holo',
};
test('manual card selection submits only explicit linkage and concurrency fields, never inventory fields', () => {
  const payload = manualCatalogLinkPayload(item, card, 'v1');
  assert.deepEqual(payload, {
    action: 'link',
    itemId: 'stock',
    expectedRevision: 3,
    expectedProductRevision: 4,
    gameId: 'pokemon',
    language: 'ja',
    cardId: 'card',
    catalogueVersion: 'v1',
  });
  assert.equal('printingId' in payload, false);
  assert.equal(manualCatalogLinkPayload(item, card, 'v1', printing).printingId, 'printing');
});
test('variant association requires the same game, language, parent and set', () => {
  for (const change of [
    { cardId: 'other' },
    { language: 'fr' },
    { setId: 'other' },
    { gameId: 'riftbound' },
    { kind: 'card' },
  ])
    assert.throws(
      () => manualCatalogLinkPayload(item, card, 'v1', { ...printing, ...change }),
      /variante/,
    );
  assert.throws(() => manualCatalogLinkPayload(item, { ...card, language: 'fr' }, 'v1'), /langue/);
  assert.throws(
    () => manualCatalogLinkPayload(item, { ...card, gameId: 'riftbound' }, 'v1'),
    /jeu/,
  );
  assert.throws(() => manualCatalogLinkPayload(item, card, ''), /langue/);
});
test('unknown game/language and legacy Chinese script need explicit choices and never become a guessed variant', () => {
  assert.deepEqual(mappingLanguages('zh', ['fr', 'zh-Hans', 'zh-Hant']), ['zh-Hans', 'zh-Hant']);
  assert.deepEqual(mappingLanguages('ja', ['fr', 'ja']), ['ja']);
  assert.deepEqual(mappingLanguages(undefined, ['all', 'zh', 'fr', 'zh-Hant']), ['fr', 'zh-Hant']);
  const unknown = { _id: 'unknown', name: 'Manual' };
  assert.equal(
    manualCatalogLinkPayload(unknown, { ...card, gameId: 'riftbound' }, 'v1').gameId,
    'riftbound',
  );
  assert.throws(() => manualCatalogLinkPayload(unknown, { ...card, gameId: 'other' }, 'v1'));
  for (const language of ['zh-Hans', 'zh-Hant'])
    assert.equal(
      manualCatalogLinkPayload({ ...item, language: 'zh' }, { ...card, language }, 'v1').language,
      language,
    );
  assert.throws(() =>
    manualCatalogLinkPayload(
      { ...item, language: 'zh-Hans' },
      { ...card, language: 'zh-Hant' },
      'v1',
    ),
  );
});
test('unlink payload preserves revision checks and contains no selected reference or business data', () => {
  assert.deepEqual(manualCatalogUnlinkPayload(item), {
    action: 'unlink',
    itemId: 'stock',
    expectedRevision: 3,
    expectedProductRevision: 4,
  });
});

test('link failures explain the recovery without exposing server codes', () => {
  assert.match(manualCatalogLinkError({ code: 'REVISION_CONFLICT' }), /Actualisez/);
  assert.match(manualCatalogLinkError({ code: 'CATALOG_VERSION_NOT_PUBLISHED' }), /recherchez/);
  assert.match(manualCatalogLinkError({ code: 'CATALOG_PRINTING_MISMATCH' }), /variante/);
  assert.doesNotMatch(
    manualCatalogLinkError(new Error('INTERNAL_DATABASE_ERROR')),
    /INTERNAL_DATABASE_ERROR/,
  );
});

const emptyPage = (nextCursor: string | null, version = 'v1'): CatalogPage => ({
  status: 'ok',
  items: [],
  nextCursor,
  version,
});
test('manual search skips empty filtered pages until a match without selecting a card', async () => {
  const calls: (string | undefined)[] = [];
  const result = await searchManualCatalogPage(async (cursor) => {
    calls.push(cursor);
    return cursor === 'second' ? { ...emptyPage('third'), items: [card] } : emptyPage('second');
  });
  assert.deepEqual(calls, [undefined, 'second']);
  assert.deepEqual(result.items, [card]);
  assert.equal(result.nextCursor, 'third');
});
test('manual search stops at exhaustion and caps empty traversal with resumable cursor', async () => {
  let calls = 0;
  const exhausted = await searchManualCatalogPage(async () => {
    calls++;
    return emptyPage(null);
  });
  assert.equal(calls, 1);
  assert.equal(exhausted.nextCursor, null);
  calls = 0;
  const bounded = await searchManualCatalogPage(async () => emptyPage(String(++calls)));
  assert.equal(calls, 8);
  assert.equal(bounded.nextCursor, '8');
  assert.deepEqual(bounded.items, []);
});
test('manual search stops stale work after each await and rejects cursor loops/publication changes', async () => {
  let active = true;
  let calls = 0;
  await assert.rejects(
    searchManualCatalogPage(
      async () => {
        calls++;
        active = false;
        return emptyPage('next');
      },
      undefined,
      () => active,
    ),
    /SEARCH_CANCELLED/,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    searchManualCatalogPage(async () => emptyPage('same'), 'same'),
    /REPEATED_CURSOR/,
  );
  let second = false;
  await assert.rejects(
    searchManualCatalogPage(async () => {
      const result = emptyPage(second ? null : 'next', second ? 'v2' : 'v1');
      second = true;
      return result;
    }),
    /VERSION_CHANGED/,
  );
});
