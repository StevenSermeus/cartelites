import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { type GroupedPage, subscribeGroupedPage } from '../src/groupedPageSubscription';

type Item = { _id: string; price?: number };
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
function harness(options: { target?: number; maxPages?: number; cursor?: string } = {}) {
  const listeners: {
    cursor?: string;
    active: boolean;
    update: (page: GroupedPage<Item>) => void;
    fail: (e: Error) => void;
  }[] = [];
  const results: GroupedPage<Item>[] = [],
    errors: string[] = [];
  const stop = subscribeGroupedPage<Item>({
    ...options,
    subscribe(cursor, update, fail) {
      const node = { cursor, active: true, update, fail };
      listeners.push(node);
      return () => {
        node.active = false;
      };
    },
    update: (page) => results.push(page),
    fail: (e) => errors.push(e.message),
    loading: () => {},
  });
  const node = (cursor?: string) => listeners.findLast((n) => n.active && n.cursor === cursor)!;
  const emit = async (cursor: string | undefined, ids: string[], nextCursor: string | null) => {
    node(cursor).update({
      items: ids.map((_id) => ({ _id })),
      nextCursor,
      isDone: nextCursor === null,
    });
    await flush();
  };
  return { listeners, results, errors, stop, node, emit };
}
test('sparse and empty raw batches become one visible page and retain live earlier batches', async () => {
  const h = harness();
  await h.emit(undefined, ['a', 'b'], 'second');
  assert.equal(h.results.length, 0);
  await h.emit('second', [], 'third');
  await h.emit('third', ['c'], null);
  assert.deepEqual(h.results.at(-1), {
    items: [{ _id: 'a' }, { _id: 'b' }, { _id: 'c' }],
    nextCursor: null,
    isDone: true,
  });
  h.node().update({
    items: [{ _id: 'a', price: 99 }, { _id: 'b' }],
    nextCursor: 'second',
    isDone: false,
  });
  await flush();
  assert.equal(h.results.at(-1)!.items[0].price, 99);
  h.stop();
  assert.ok(h.listeners.every((n) => !n.active));
});
test('whole final batch is retained, no result is lost at the continuation boundary', async () => {
  const h = harness({ target: 3 });
  await h.emit(undefined, ['a', 'b'], 'two');
  await h.emit('two', ['c', 'd', 'e'], 'three');
  assert.deepEqual(
    h.results.at(-1)!.items.map((i) => i._id),
    ['a', 'b', 'c', 'd', 'e'],
  );
  assert.equal(h.results.at(-1)!.nextCursor, 'three');
  assert.equal(h.results.at(-1)!.isDone, false);
  assert.equal(h.listeners.length, 2);
  h.stop();
});
test('changed continuation drops obsolete descendants and ignores late callbacks', async () => {
  const h = harness();
  await h.emit(undefined, ['a'], 'old');
  const old = h.node('old');
  await h.emit('old', ['b'], null);
  await h.emit(undefined, ['new-a'], 'new');
  assert.equal(old.active, false);
  old.update({ items: [{ _id: 'stale' }], nextCursor: null, isDone: true });
  await flush();
  await h.emit('new', ['new-b'], null);
  assert.deepEqual(
    h.results.at(-1)!.items.map((i) => i._id),
    ['new-a', 'new-b'],
  );
  h.stop();
  const count = h.results.length;
  h.listeners[0].update({ items: [], nextCursor: null, isDone: true });
  await flush();
  assert.equal(h.results.length, count);
});
test('bounded scanning keeps a truthful continuation and rejects cursor cycles', async () => {
  const h = harness({ maxPages: 2 });
  await h.emit(undefined, [], 'two');
  await h.emit('two', ['a'], 'three');
  assert.equal(h.results.at(-1)!.nextCursor, 'three');
  assert.equal(h.results.at(-1)!.isDone, false);
  h.stop();
  const cyclic = harness();
  await cyclic.emit(undefined, [], 'two');
  await cyclic.emit('two', [], 'two');
  assert.equal(cyclic.errors.length, 1);
  assert.equal(cyclic.results.length, 0);
  cyclic.stop();
});
test('failed earlier batch cannot be republished by another live batch; recovery replaces it', async () => {
  const h = harness();
  await h.emit(undefined, ['a'], 'two');
  await h.emit('two', ['b'], null);
  h.node().fail(new Error('offline'));
  const count = h.results.length;
  await h.emit('two', ['changed-b'], null);
  assert.equal(h.results.length, count);
  await h.emit(undefined, ['recovered-a'], 'two');
  assert.deepEqual(
    h.results.at(-1)!.items.map((i) => i._id),
    ['recovered-a', 'changed-b'],
  );
  h.stop();
});
test('overlapping reactive rows are not duplicated', async () => {
  const h = harness();
  await h.emit(undefined, ['a', 'b'], 'two');
  await h.emit('two', ['b', 'c'], null);
  assert.deepEqual(
    h.results.at(-1)!.items.map((i) => i._id),
    ['a', 'b', 'c'],
  );
  h.stop();
});

test('malformed batches and synchronous subscription failures surface as errors', async () => {
  const h = harness();
  h.node().update({ items: null, nextCursor: null, isDone: true } as unknown as GroupedPage<Item>);
  await flush();
  assert.match(h.errors[0], /invalide/);
  assert.equal(h.results.length, 0);
  h.stop();
  const errors: string[] = [];
  const stop = subscribeGroupedPage({
    subscribe() {
      throw new Error('subscription failed');
    },
    update() {
      assert.fail('no page expected');
    },
    fail: (e) => errors.push(e.message),
    loading() {},
  });
  assert.deepEqual(errors, ['subscription failed']);
  stop();
});

test('next logical page starts after the last complete raw batch without losing overflow rows', async () => {
  const first = harness({ target: 3 });
  await first.emit(undefined, ['a', 'b'], 'two');
  await first.emit('two', ['c', 'd', 'e'], 'three');
  const second = harness({ target: 3, cursor: first.results.at(-1)!.nextCursor! });
  await second.emit('three', ['f'], 'four');
  await second.emit('four', ['g'], null);
  assert.deepEqual(
    [...first.results.at(-1)!.items, ...second.results.at(-1)!.items].map((i) => i._id),
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  );
  assert.equal(second.results.at(-1)!.isDone, true);
  first.stop();
  second.stop();
});

test('finds older stock beyond 200 non-matching items without an empty result or unbounded listeners', async () => {
  const h = harness();
  const stale = h.node();
  for (let page = 0; page < 24; page++) {
    await h.emit(page === 0 ? undefined : `page-${page}`, [], `page-${page + 1}`);
    assert.equal(h.results.length, 0, 'must keep searching instead of showing an empty page');
    assert.ok(h.listeners.filter((n) => n.active).length <= 8);
  }
  stale.update({ items: [{ _id: 'obsolete' }], nextCursor: null, isDone: true });
  await flush();
  assert.equal(h.results.length, 0);
  await h.emit('page-24', ['deoxys-1', 'deoxys-2'], null);
  assert.deepEqual(h.results.at(-1), {
    items: [{ _id: 'deoxys-1' }, { _id: 'deoxys-2' }],
    nextCursor: null,
    isDone: true,
  });
  h.stop();
  assert.ok(h.listeners.every((n) => !n.active));
});

test('only reports no matches after exhausting all sparse windows', async () => {
  const h = harness({ maxPages: 2 });
  await h.emit(undefined, [], 'two');
  await h.emit('two', [], 'three');
  assert.equal(h.results.length, 0);
  await h.emit('three', [], null);
  assert.deepEqual(h.results.at(-1), { items: [], nextCursor: null, isDone: true });
  h.stop();
});

test('detects cycles back into a released empty window and cancels an ongoing scan', async () => {
  const h = harness({ maxPages: 2 });
  await h.emit(undefined, [], 'two');
  await h.emit('two', [], 'three');
  await h.emit('three', [], 'two');
  assert.equal(h.errors.length, 1);
  assert.equal(h.results.length, 0);
  h.stop();
  const cancelled = harness({ maxPages: 1 });
  await cancelled.emit(undefined, [], 'two');
  const pending = cancelled.node('two');
  cancelled.stop();
  pending.update({ items: [], nextCursor: 'three', isDone: false });
  await flush();
  assert.equal(cancelled.listeners.length, 2);
  assert.ok(cancelled.listeners.every((n) => !n.active));
});
