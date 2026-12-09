import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sourceDestination } from '../src/data/stockTraceability';
test('traceability opens supported source dossiers without guessing unsupported document types', () => {
  assert.deepEqual(sourceDestination({ type: 'purchases', id: 'purchase-1' }), {
    screen: 'PurchaseDetail',
    label: 'Ouvrir le rachat',
    id: 'purchase-1',
  });
  assert.equal(sourceDestination({ type: 'sales', id: 'sale-1' })?.screen, 'SaleDetail');
  assert.equal(
    sourceDestination({ type: 'consignments', id: 'deposit-1' })?.screen,
    'DepositDetail',
  );
  assert.equal(sourceDestination({ type: 'stockItems', id: 'item-1' })?.screen, 'StockDetail');
  for (const type of ['supplierReceipts', 'stockOperations', 'consignmentEvents', '__proto__'])
    assert.equal(sourceDestination({ type, id: 'unknown' }), null);
  assert.equal(sourceDestination({ type: 'purchases', id: '' }), null);
});
