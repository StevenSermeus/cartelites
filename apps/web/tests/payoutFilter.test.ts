import assert from 'node:assert/strict';
import test from 'node:test';
import { filterPayoutBalances } from '../src/features/consignments/payoutFilter';

const balances = [
  { sellerId: 'due', sellerName: 'Élodie Martin', balanceCents: 1200, paidCents: 0 },
  { sellerId: 'paid', sellerName: 'Élodie Martin', balanceCents: 0, paidCents: 1200 },
  { sellerId: 'unused', sellerName: 'Paul', balanceCents: 0, paidCents: 0 },
  { sellerId: 'recover', sellerName: 'Paul', balanceCents: -400, paidCents: 1000 },
];
test('payout search combines with financial status without confusing zero and recovery balances', () => {
  assert.deepEqual(filterPayoutBalances(balances, 'due', ' ELODIE  Martin '), [balances[0]]);
  assert.deepEqual(filterPayoutBalances(balances, 'settled', ''), [balances[1]]);
  assert.deepEqual(filterPayoutBalances(balances, 'regularization', 'paul'), [balances[3]]);
  assert.deepEqual(filterPayoutBalances(balances, 'all', 'absent'), []);
  assert.deepEqual(filterPayoutBalances(balances, 'all', ''), balances);
  assert.equal(balances[3].balanceCents, -400);
});
