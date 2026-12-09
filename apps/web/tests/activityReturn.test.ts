import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type ActivityResult,
  ActivityReturnStore,
  activityReturns,
  activityReturnTarget,
  restoredActivity,
} from '../src/lib/activityReturn';

const result: ActivityResult = {
  key: 'filters',
  rows: [],
  pages: { sales: { items: [], nextCursor: 'page-3', isDone: false, order: 'recorded-desc' } },
};
const snapshot = () => ({
  href: '/admin/activity?q=test',
  result,
  scrollY: 1234,
  savedAt: Date.now(),
  error: 'Partial source error',
});

test('retains loaded pagination and scroll only within the originating request scope', () => {
  const store = new ActivityReturnStore(),
    sessionA = {},
    sessionB = {},
    renewedA = {};
  store.save(sessionA, 'entry', snapshot());
  assert.equal(store.get(sessionA, 'entry')?.result.pages.sales?.nextCursor, 'page-3');
  assert.equal(store.get(sessionA, 'entry')?.scrollY, 1234);
  assert.equal(store.get(sessionB, 'entry'), undefined);
  assert.equal(store.get(renewedA, 'entry'), undefined);
});
test('bounds retained entries, age and row count', () => {
  const store = new ActivityReturnStore(),
    scope = {};
  for (let i = 0; i < 6; i++) store.save(scope, String(i), snapshot());
  assert.equal(store.get(scope, '0'), undefined);
  assert.ok(store.get(scope, '1'));
  assert.equal(store.get(scope, '1', Date.now() + 31 * 60 * 1000), undefined);
  store.save(scope, '5', { ...snapshot(), result: { ...result, rows: Array(3001).fill({}) } });
  assert.equal(store.get(scope, '5'), undefined);
});
test('return state is limited to the direct destination and exact Activity query', () => {
  const scope = {};
  activityReturns.save(scope, 'origin', snapshot());
  const detail = {
    key: 'detail',
    pathname: '/admin/sales/history/sale-1',
    search: '',
    state: { activityOriginKey: 'origin', activityDestination: '/admin/sales/history/sale-1' },
  };
  const target = activityReturnTarget(scope, detail);
  assert.equal(target?.pathname, '/admin/activity?q=test');
  assert.equal(activityReturnTarget({}, detail), undefined);
  assert.equal(
    activityReturnTarget(scope, { ...detail, pathname: '/admin/stock/other' }),
    undefined,
  );
  const returned = {
    key: 'new-entry',
    pathname: '/admin/activity',
    search: '?q=test',
    state: target?.state,
  };
  assert.equal(restoredActivity(scope, returned)?.scrollY, 1234);
  assert.equal(restoredActivity(scope, { ...returned, search: '?q=other' }), undefined);
  assert.equal(restoredActivity(scope, { ...returned, pathname: '/admin/stock' }), undefined);
  assert.equal(
    restoredActivity(scope, { ...returned, key: 'origin', state: null })?.result,
    result,
  );
});
