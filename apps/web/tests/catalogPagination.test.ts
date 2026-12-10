import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { CatalogPage } from '../../../packages/domain/src/localCatalog';
import { appendCatalogPage } from '../src/features/card-catalog/catalogPagination';

const page = (ids: string[], nextCursor: string | null, version = 'v1'): CatalogPage => ({
  status: ids.length ? 'ok' : 'empty',
  version,
  items: ids.map((id) => ({ id, name: id, gameId: 'pokemon', language: 'ja' })),
  nextCursor,
});
test('scroll appends in server order and deduplicates overlapping/retried cards', () => {
  const first = page(['001', '002'], 'next');
  const next = page(['002', '010', '010', 'SV-P'], 'last');
  const merged = appendCatalogPage(first, next, 'next');
  assert.deepEqual(
    merged.items.map((item) => item.id),
    ['001', '002', '010', 'SV-P'],
  );
  assert.deepEqual(appendCatalogPage(merged, next, 'next').items, merged.items);
  assert.equal(merged.nextCursor, 'last');
  assert.equal(first.items.length, 2);
});
test('empty intermediate pages advance; final empty page preserves loaded cards', () => {
  const current = page(['ja/001'], 'a');
  const middle = appendCatalogPage(current, page([], 'b'), 'a');
  assert.equal(middle.nextCursor, 'b');
  assert.equal(appendCatalogPage(page([], 'a'), page(['ja/001'], null), 'a').status, 'ok');
  assert.deepEqual(appendCatalogPage(middle, page([], null), 'b').items, current.items);
});
test('broken cursor and changed publication cannot cause repeated loads or mixed catalogues', () => {
  assert.throws(() => appendCatalogPage(page(['1'], 'a'), page(['2'], 'a'), 'a'), /indisponible/);
  assert.throws(
    () => appendCatalogPage(page(['1'], 'a'), page(['2'], null, 'v2'), 'a'),
    /mis à jour/,
  );
});
