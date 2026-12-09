import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PageNavigationStore } from '../src/lib/pageNavigation';
test('stock return cursors are separated by account and filter, copied, bounded and expired', () => {
  const store = new PageNavigationStore(),
    first = {},
    other = {};
  const cursors = [undefined, 'page-2'];
  store.save(first, 'stock:Noctali', cursors, 100);
  cursors.push('external-mutation');
  assert.deepEqual(store.get(first, 'stock:Noctali', 101), [undefined, 'page-2']);
  assert.equal(store.get(other, 'stock:Noctali', 101), undefined);
  assert.equal(store.get(first, 'stock:Pikachu', 101), undefined);
  store.get(first, 'stock:Noctali', 101)!.push('changed-copy');
  assert.equal(store.get(first, 'stock:Noctali', 101)!.length, 2);
  assert.equal(store.get(first, 'stock:Noctali', 1800101), undefined);
  for (let i = 0; i < 11; i++) store.save(first, String(i), [undefined, String(i)], 200);
  assert.equal(store.get(first, '0', 201), undefined);
  assert.deepEqual(store.get(first, '10', 201), [undefined, '10']);
});
