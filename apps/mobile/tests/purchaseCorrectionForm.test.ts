import assert from 'node:assert/strict';
import test from 'node:test';
import { correctionDraft, correctionPlan, correctionPricePatch, type CorrectionItem, type CorrectionSnapshot } from '../../../packages/domain/src/purchaseCorrection';
import { correctionFormRow, correctionFormChanges, correctionFormCost } from '../src/data/purchaseCorrectionForm';

const item: CorrectionItem = {
  _id: 'card', name: 'Mew', productType: 'card', status: 'available',
  marketValueCents: 1001, discountPercent: 70, purchasePriceCents: 700,
  catalogueImageUrl: 'https://example.test/mew.png',
};
const snapshot: CorrectionSnapshot = { purchase: { _id: 'purchase', reference: 'R', status: 'active' }, items: [item], lockedIds: [], expectedDigest: 'digest' };

test('shared editor displays catalogue image and keeps legacy metadata and cost on name-only edits', () => {
  const row = correctionDraft(item, () => 'operation');
  const form = correctionFormRow(row);
  assert.equal(form.catalogueImageUrl, item.catalogueImageUrl);
  assert.deepEqual(correctionFormChanges(row, form), {});
  const changes = correctionFormChanges(row, { ...form, name: 'Mew corrigé' });
  assert.deepEqual(changes, { name: 'Mew corrigé' });
  const next = { ...row, ...correctionPricePatch(row, changes) };
  assert.equal(correctionFormCost(next, item), 700);
  assert.equal(correctionPlan(snapshot, [next]).afterCents, 700);
  assert.equal(next.language, undefined);
  assert.equal(next.condition, undefined);
});

test('explicit corrected price survives metadata edits and changing the share resets it', () => {
  let row = { ...correctionDraft(item, () => 'operation'), purchaseInput: '6.50' };
  const name = correctionFormChanges(row, { ...correctionFormRow(row), name: 'Autre nom' });
  row = { ...row, ...correctionPricePatch(row, name) };
  assert.equal(correctionFormCost(row, item), 650);
  const share = correctionFormChanges(row, { ...correctionFormRow(row), discountPercent: '80' });
  row = { ...row, ...correctionPricePatch(row, share) };
  assert.equal(row.purchaseInput, '');
  assert.equal(correctionFormCost(row, item), 801);
});

test('sealed corrections preserve kind and catalogue references without marking untouched rows changed', () => {
  const sealed = { ...item, productType: 'sealed' as const };
  const row = correctionDraft(sealed, () => 'operation');
  assert.equal(correctionFormRow(row).productType, 'sealed');
  assert.deepEqual(correctionPlan({ ...snapshot, items: [sealed] }, [row]).items, []);
  assert.equal(correctionFormCost({ ...row, marketInput: 'invalid' }, sealed), null);
});
