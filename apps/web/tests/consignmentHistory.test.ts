import assert from 'node:assert/strict';
import test from 'node:test';
import {
  consignmentHistoryPath,
  filterConsignmentHistory,
} from '../src/features/consignments/historyFilter';

const deposits = [
  {
    id: 'alice-open',
    sellerId: 'alice',
    sellerName: 'Alex Martin',
    reference: 'DEP-1',
    flowVersion: 2,
    contractStatus: 'awaiting_signature',
    items: [{ name: 'Pikachu', status: 'available' }],
  },
  {
    id: 'alice-sold',
    sellerId: 'alice',
    sellerName: 'Alex Martin',
    reference: 'DEP-2',
    flowVersion: 2,
    contractStatus: 'signed',
    items: [{ name: 'Pikachu', status: 'sold' }],
  },
  {
    id: 'alex-open',
    sellerId: 'alex',
    sellerName: 'Alex Martin',
    reference: 'DEP-3',
    flowVersion: 2,
    contractStatus: 'awaiting_signature',
    items: [{ name: 'Pikachu', status: 'available' }],
  },
  {
    id: 'bob-returned',
    sellerId: 'bob',
    sellerName: 'Bob',
    reference: 'DEP-4',
    items: [{ name: 'Dracaufeu', status: 'returned' }],
  },
];
const ids = (rows: typeof deposits) => rows.map((row) => row.id);

test('contact scope uses exact seller ID even when contacts have identical names', () => {
  assert.deepEqual(ids(filterConsignmentHistory(deposits, { sellerId: 'alice' })), [
    'alice-open',
    'alice-sold',
  ]);
  assert.deepEqual(ids(filterConsignmentHistory(deposits, { sellerId: 'ali' })), []);
  assert.deepEqual(ids(filterConsignmentHistory(deposits, { sellerId: 'missing' })), []);
});

test('contact scope combines with reference, item, name and status filters', () => {
  assert.deepEqual(
    ids(
      filterConsignmentHistory(deposits, {
        sellerId: 'alice',
        search: 'PIKACHU',
        status: 'available',
      }),
    ),
    ['alice-open'],
  );
  assert.deepEqual(
    ids(filterConsignmentHistory(deposits, { sellerId: 'alice', search: 'DEP-2', status: 'sold' })),
    ['alice-sold'],
  );
  assert.deepEqual(
    ids(
      filterConsignmentHistory(deposits, {
        sellerId: 'alice',
        search: 'Alex Martin',
        status: 'signature',
      }),
    ),
    ['alice-open'],
  );
  assert.deepEqual(
    ids(filterConsignmentHistory(deposits, { sellerId: 'alice', search: 'DEP-3' })),
    [],
  );
  assert.deepEqual(
    ids(filterConsignmentHistory(deposits, { sellerId: 'alice', status: 'returned' })),
    [],
  );
});

test('removing seller scope restores other contacts while retaining other filters', () => {
  const filters = { sellerId: 'alice', search: 'Pikachu', status: 'available' };
  assert.deepEqual(ids(filterConsignmentHistory(deposits, { ...filters, sellerId: '' })), [
    'alice-open',
    'alex-open',
  ]);
  assert.deepEqual(filterConsignmentHistory(deposits, {}), deposits);
  assert.deepEqual(ids(filterConsignmentHistory(deposits, { status: 'returned' })), [
    'bob-returned',
  ]);
});

test('opening and closing a deposit retain seller scope and other URL parameters', () => {
  const params = new URLSearchParams({ sellerId: 'alice/+é', extra: 'keep' });
  const detail = consignmentHistoryPath('deposit/1', params);
  assert.equal(detail, '/admin/consignments/deposit%2F1?sellerId=alice%2F%2B%C3%A9&extra=keep');
  assert.equal(
    consignmentHistoryPath(null, params),
    '/admin/consignments?sellerId=alice%2F%2B%C3%A9&extra=keep',
  );
  const cleared = new URLSearchParams(params);
  cleared.delete('sellerId');
  assert.equal(consignmentHistoryPath(null, cleared), '/admin/consignments?extra=keep');
  assert.equal(consignmentHistoryPath(null, new URLSearchParams()), '/admin/consignments');
  assert.equal(params.get('sellerId'), 'alice/+é');
});
