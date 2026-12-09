import test from 'node:test';
import assert from 'node:assert/strict';
import {
  purchaseEntryPayload,
  purchaseEntriesTotal,
  moneyInput,
  type PurchaseEntry,
} from '../src/purchaseEntry';
import { saleEntriesTotal, saleEntryPayload, type SaleEntry } from '../src/saleEntry';
const card: PurchaseEntry = {
  key: 'one',
  name: ' Carte ',
  tcg: 'pokemon',
  series: '',
  identifier: '',
  language: 'fr',
  condition: 'NM',
  marketValue: '10,01',
  discountPercent: '70',
  askingPrice: '',
};
test('purchase uses cents, rounds once and falls back to market resale price', () => {
  const payload = purchaseEntryPayload(card);
  assert.equal(payload.purchasePriceCents, 701);
  assert.equal(payload.askingPriceCents, 1001);
  assert.equal(payload.name, 'Carte');
  assert.equal(purchaseEntriesTotal([card, card]), 1402);
});
test('purchase rejects incomplete or unsafe prices and missing grades', () => {
  for (const value of ['-1', '1.001', '1e2', 'Infinity', '9007199254740991', ''])
    assert.equal(moneyInput(value), null);
  assert.equal(purchaseEntriesTotal([{ ...card, discountPercent: '100.01' }]), null);
  assert.throws(() => purchaseEntryPayload({ ...card, name: '' }));
  assert.throws(() => purchaseEntryPayload({ ...card, gradingCompany: 'PSA' }));
});
const row: SaleEntry = {
  itemId: 'item',
  name: 'Booster',
  unitPrice: '4,50',
  quantity: '3',
  maximum: 12,
};
test('sale sends the total line amount to the API for multiple units', () => {
  assert.deepEqual(saleEntryPayload(row), { itemId: 'item', quantity: 3, salePriceCents: 1350 });
  assert.equal(saleEntriesTotal([row, { ...row, itemId: 'other', quantity: '2' }]), 2250);
});
test('sale blocks unavailable quantities, fractions and monetary overflow', () => {
  for (const quantity of ['0', '-1', '13', '1.5', 'NaN', ''])
    assert.throws(() => saleEntryPayload({ ...row, quantity }));
  assert.equal(saleEntriesTotal([{ ...row, unitPrice: '' }]), null);
  assert.equal(saleEntriesTotal([{ ...row, unitPrice: '90071992547409.90' }]), null);
});

test('purchase photo draft is retained locally and excluded from financial creation payload',()=>{
 const payload=purchaseEntryPayload({...card,localPhoto:{dataUrl:'data:image/jpeg;base64,abc',filename:'card.jpg',operationId:'photo-operation'}});
 assert.equal('localPhoto' in payload,false);
 assert.equal(payload.purchasePriceCents,701);
});

test('sale display snapshot never changes financial payload',()=>{
 assert.deepEqual(saleEntryPayload({...row,details:{publicId:'STOCK-42',series:'Set',identifier:'001',purchaseReference:'LOT-1',catalogueImageUrl:'https://assets.tcgdex.net/fr/base/base1/58'}}),saleEntryPayload(row));
});
