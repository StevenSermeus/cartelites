import assert from 'node:assert/strict';
import { test } from 'node:test';
import { purchaseSnapshot, readPurchaseSnapshot, updateLocalPurchase, type LocalPurchaseDraft, type LocalPurchaseState } from '../src/data/localPurchaseDrafts';
const draft = (id: string, clientId = ''): LocalPurchaseDraft => ({ id, clientId, date: '2026-11-20', step: 0, updatedAt: 1, rows: [{ key: id, name: '', series: '', identifier: '', marketValue: '', discountPercent: '70', askingPrice: '', askingPriceTouched: false, photo: null, language: 'fr', condition: 'NM', catalogueImageUrl: '', cardSearch: '', cardResults: [], searching: false }] });
test('switching clients preserves independent cards, prices and progress', () => {
  let state: LocalPurchaseState = { activeId: 'a', drafts: [draft('a', 'alice'), draft('b', 'bob')] };
  state = updateLocalPurchase(state, 'rows', rows => rows.map(row => ({ ...row, name: 'Mew', marketValue: '100', included: true })));
  state = updateLocalPurchase(state, 'step', 2);
  state = { ...state, activeId: 'b' };
  state = updateLocalPurchase(state, 'rows', rows => rows.map(row => ({ ...row, name: 'Pikachu', marketValue: '25' })));
  assert.equal(state.drafts[0].rows[0].name, 'Mew');
  assert.equal(state.drafts[0].rows[0].marketValue, '100');
  assert.equal(state.drafts[0].step, 2);
  assert.equal(state.drafts[1].rows[0].name, 'Pikachu');
  assert.equal(state.drafts[1].step, 0);
});
test('restart round trip preserves multiple drafts and photo references, clears transient searches', () => {
  const a = draft('a', 'alice');
  a.rows[0].photo = { uri: 'file:///documents/photo', name: 'carte.jpg', mimeType: 'image/jpeg' };
  a.rows[0].searching = true;
  a.rows[0].catalogueCardId = 'xy6-60';
  a.rows[0].catalogueSetId = 'xy6';
  const original = { activeId: 'b', drafts: [a, draft('b', 'bob'), draft('empty')] };
  const saved = purchaseSnapshot(original);
  const restored = readPurchaseSnapshot(JSON.stringify({ version: 1, revision: 8, state: saved }));
  assert.equal(restored.revision, 8);
  assert.equal(restored.state.activeId, 'b');
  assert.equal(restored.state.drafts.length, 2);
  assert.equal(restored.state.drafts[0].rows[0].photo?.uri, 'file:///documents/photo');
  assert.equal(restored.state.drafts[0].rows[0].searching, false);
  assert.equal(restored.state.drafts[0].rows[0].catalogueCardId, 'xy6-60');
  assert.equal(restored.state.drafts[0].rows[0].catalogueSetId, 'xy6');
  assert.equal(a.rows[0].searching, true);
});
test('removing one draft from a persisted collection leaves the other intact', () => {
  const state = { activeId: 'b', drafts: [draft('a', 'alice'), draft('b', 'bob')] };
  const saved = purchaseSnapshot({ ...state, drafts: state.drafts.filter(d => d.id !== 'a') });
  assert.deepEqual(saved.drafts.map(d => d.clientId), ['bob']);
});
test('corrupt or unsupported snapshots are rejected rather than silently cleared', () => {
  assert.throws(() => readPurchaseSnapshot('{broken'));
  assert.throws(() => readPurchaseSnapshot(JSON.stringify({ version: 2, revision: 1, state: { drafts: [] } })));
  assert.throws(() => readPurchaseSnapshot(JSON.stringify({ version: 1, revision: 1, state: { drafts: [{ id: 'broken' }] } })));
});
test('payment choices survive restart independently for each purchase draft', () => {
  let state: LocalPurchaseState = { activeId: 'a', drafts: [draft('a', 'alice'), draft('b', 'bob')] };
  const payment = { mode: 'mixed' as const, cash: '23,40', day: '2026-12-12' };
  state = updateLocalPurchase(state, 'payment', payment);
  const restored = readPurchaseSnapshot(JSON.stringify({ version: 1, revision: 1, state: purchaseSnapshot(state) }));
  assert.deepEqual(restored.state.drafts[0].payment, payment);
  assert.equal(restored.state.drafts[1].payment, undefined);
});

test('starting another purchase, switching back and restarting preserve both complete drafts', async () => {
  const { startLocalPurchase, resumeLocalPurchase } = await import('../src/data/localPurchaseDrafts');
  const first = draft('first', 'alice');
  first.rows[0].name = 'Mew';
  first.rows[0].marketValue = '150';
  first.rows[0].catalogueImageUrl = 'https://example.test/mew.png';
  let state: LocalPurchaseState = { activeId: first.id, drafts: [first] };
  state = startLocalPurchase(state, draft('second', 'bob'));
  state = updateLocalPurchase(state, 'rows', (rows) => rows.map((row) => ({ ...row, name: 'Display', productType: 'sealed', marketValue: '120' })));
  state = resumeLocalPurchase(state, 'first');
  assert.equal(state.activeId, 'first');
  assert.equal(resumeLocalPurchase(state, 'missing'), state);
  const restored = readPurchaseSnapshot(JSON.stringify({ version: 1, revision: 10, state: purchaseSnapshot(state) })).state;
  assert.equal(restored.activeId, 'first');
  assert.equal(restored.drafts.length, 2);
  assert.deepEqual(restored.drafts[0].rows[0], { ...first.rows[0], searchHasMore: false });
  assert.equal(restored.drafts[1].rows[0].productType, 'sealed');
  assert.equal(restored.drafts[1].rows[0].marketValue, '120');
});
