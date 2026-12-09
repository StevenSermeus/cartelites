import test from 'node:test';
import assert from 'node:assert/strict';
import { EmptyPageScan } from '../src/emptyPageScan';
test('empty scans skip sparse pages but preserve nonempty and terminal pages', () => {
  const scan = new EmptyPageScan();
  assert.equal(scan.next({ items: [], nextCursor: 'b', isDone: false }, 'a'), 'b');
  assert.equal(scan.next({ items: [1], nextCursor: 'c', isDone: false }, 'b'), undefined);
  assert.equal(scan.next({ items: [], nextCursor: null, isDone: true }), undefined);
});
test('empty scans bound work and reject repeated cursors', () => {
  const scan = new EmptyPageScan(2);
  assert.equal(scan.next({ items: [], nextCursor: 'b', isDone: false }, 'a'), 'b');
  assert.equal(scan.next({ items: [], nextCursor: 'c', isDone: false }, 'b'), 'c');
  assert.equal(scan.next({ items: [], nextCursor: 'd', isDone: false }, 'c'), undefined);
  assert.throws(() => scan.next({ items: [], nextCursor: 'b', isDone: false }, 'c'), /Actualisez/);
});
