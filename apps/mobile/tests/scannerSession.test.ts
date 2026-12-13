import test from 'node:test';
import assert from 'node:assert/strict';
import { createScannerSessions } from '../src/data/scannerSession';
const photo = {
  recognition: {
    language: 'fr' as const,
    card: {
      name: 'Carte',
      reference: {
        provider: 'cardcorpus' as const,
        cardId: '1',
        setId: 'set',
        printedLanguage: 'fr',
        catalogueVersion: '2026',
      },
    },
  },
};
test('scanner delivers only once to the originating draft', () => {
  const sessions = createScannerSessions();
  const rows: unknown[] = [];
  sessions.begin('capture', 'purchase-a', (value) => {
    rows.push(value);
    return true;
  });
  assert.equal(sessions.confirm('capture', [photo]), true);
  assert.equal(sessions.confirm('capture', [photo]), false);
  assert.deepEqual(rows, [[photo]]);
});
test('leaving the origin invalidates the scan without modifying its draft', () => {
  const sessions = createScannerSessions();
  sessions.begin('capture', 'deposit-a', () => {
    throw new Error('must not deliver');
  });
  sessions.cancelOwner('deposit-a');
  assert.equal(sessions.confirm('capture', [photo]), false);
});
test('cancelled and superseded scans cannot append rows', () => {
  const sessions = createScannerSessions();
  sessions.begin('old', 'purchase-a', () => {
    throw new Error('old callback');
  });
  sessions.begin('new', 'purchase-a', () => true);
  assert.equal(sessions.has('old'), false);
  sessions.cancel('new');
  assert.equal(sessions.confirm('new', [photo]), false);
});
test('rejecting a changed destination never redirects to a different draft', () => {
  const sessions = createScannerSessions();
  sessions.begin('capture', 'old-draft', () => false);
  assert.equal(sessions.confirm('capture', [photo]), false);
  assert.equal(sessions.has('capture'), false);
});
test('cancelling another origin does not affect a live destination', () => {
  const sessions = createScannerSessions();
  sessions.begin('capture', 'purchase-a', () => true);
  sessions.cancelOwner('deposit-b');
  assert.equal(sessions.confirm('capture', [photo]), true);
});

test('scanner delivers a whole batch once, preserving repeated physical copies', () => {
  const sessions = createScannerSessions();
  const deliveries: unknown[] = [];
  sessions.begin('batch', 'purchase-a', (cards) => {
    deliveries.push(cards);
    return true;
  });
  assert.equal(sessions.confirm('batch', [photo, photo]), true);
  assert.equal(sessions.confirm('batch', [photo, photo]), false);
  assert.deepEqual(deliveries, [[photo, photo]]);
});
