import assert from 'node:assert/strict';
import test from 'node:test';
import { purchasePaymentPayload } from '../src/data/purchasePayment';
const base = { day: '2026-12-12', cash: '' };
test('purchase payment supports cash, bank, mixed and explicitly unknown payments', () => {
  assert.deepEqual(purchasePaymentPayload({ ...base, mode: 'cash' }, 72340), {
    day: base.day,
    cashCents: 72340,
    bankCents: 0,
  });
  assert.deepEqual(purchasePaymentPayload({ ...base, mode: 'bank' }, 72340), {
    day: base.day,
    cashCents: 0,
    bankCents: 72340,
  });
  assert.deepEqual(purchasePaymentPayload({ ...base, mode: 'mixed', cash: '23,40' }, 72340), {
    day: base.day,
    cashCents: 2340,
    bankCents: 70000,
  });
  assert.equal(purchasePaymentPayload({ ...base, mode: 'later' }, 72340), undefined);
});
test('purchase payment rejects absent choices, invalid dates and impossible splits', () => {
  assert.throws(() => purchasePaymentPayload({ ...base, mode: '' }, 1000));
  for (const cash of ['-1', '10.001', '10.01', ''])
    assert.throws(() => purchasePaymentPayload({ ...base, mode: 'mixed', cash }, 1000));
  assert.throws(() => purchasePaymentPayload({ ...base, mode: 'cash', day: '2026-02-30' }, 1000));
  assert.throws(() => purchasePaymentPayload({ ...base, mode: 'cash' }, null));
});
