import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { expandPurchaseQuantity, purchaseQuantity } from '../src/purchaseQuantity';
import {
  purchaseEntriesTotal,
  purchaseEntryPayload,
  type PurchaseEntry,
} from '../src/purchaseEntry';

test('four identical cards become four independent purchase items with unit prices', () => {
  const card: PurchaseEntry = {
    key: 'original',
    name: 'Pikachu',
    tcg: 'pokemon',
    series: 'Base',
    identifier: '58',
    language: 'fr',
    condition: 'NM',
    marketValue: '10',
    discountPercent: '70',
    askingPrice: '12',
    localPhoto: {
      dataUrl: 'data:image/png;base64,abc',
      filename: 'card.png',
      operationId: 'photo-original',
    },
  };
  let id = 0;
  const rows = expandPurchaseQuantity([card], card.key, '4', () => `new-${++id}`);
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map((row) => row.key)).size, 4);
  assert.equal(new Set(rows.map((row) => row.localPhoto?.operationId)).size, 4);
  assert.equal(purchaseEntriesTotal(rows), 2800);
  assert.deepEqual(
    rows.map(purchaseEntryPayload),
    Array.from({ length: 4 }, () => purchaseEntryPayload(card)),
  );
  rows[1].marketValue = '20';
  rows[1].localPhoto!.filename = 'other.png';
  assert.equal(card.marketValue, '10');
  assert.equal(rows[2].marketValue, '10');
  assert.equal(card.localPhoto!.filename, 'card.png');
  assert.equal(rows.filter((row) => row.key !== rows[1].key).length, 3);
});

test('quantity includes the existing card and rejects invalid quantities and oversized drafts', () => {
  for (const text of ['', '0', '-1', '1.5', '2,5', 'abc', 'Infinity', '501']) {
    assert.equal(purchaseQuantity(text, 1), null, text);
    assert.throws(() => expandPurchaseQuantity([{ key: 'a' }], 'a', text, () => 'copy'));
  }
  assert.equal(purchaseQuantity('4', 497), 4);
  assert.equal(purchaseQuantity('4', 498), null);
  const rows = [{ key: 'a' }, { key: 'b' }];
  assert.deepEqual(
    expandPurchaseQuantity(rows, 'a', '1', () => 'unused'),
    rows,
  );
  assert.deepEqual(
    expandPurchaseQuantity(rows, 'a', '2', () => 'copy').map((row) => row.key),
    ['a', 'copy', 'b'],
  );
  assert.throws(() => expandPurchaseQuantity(rows, 'missing', '2', () => 'copy'));
});

test('sealed purchase quantities preserve product type and unit valuation through submission', () => {
  const sealed: PurchaseEntry = {
    key: 'display',
    productType: 'sealed',
    name: 'Display Pokémon',
    tcg: 'pokemon',
    series: 'Écarlate et Violet',
    identifier: 'DISPLAY-36',
    language: 'fr',
    condition: 'M',
    marketValue: '120',
    discountPercent: '75',
    askingPrice: '125',
  };
  let id = 0;
  const rows = expandPurchaseQuantity([sealed], sealed.key, '3', () => `sealed-${++id}`);
  assert.equal(purchaseEntriesTotal(rows), 27000);
  for (const row of rows) {
    const payload = purchaseEntryPayload(row);
    assert.equal(payload.productType, 'sealed');
    assert.equal(payload.purchasePriceCents, 9000);
    assert.equal(payload.askingPriceCents, 12500);
  }
  assert.equal(purchaseEntryPayload({ ...sealed, productType: undefined }).productType, 'card');
});
