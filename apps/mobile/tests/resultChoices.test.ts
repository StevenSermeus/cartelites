import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resultChoices,
  finishLabel,
  probableGroupIndices,
  collapsedGroupIndices,
} from '../src/features/scanner/resultChoices';
import { confirmedSelection } from '../src/features/scanner/scanSelection';
import type { ScanCandidate } from '../modules/cardcorpus-runtime/recognitionEngine';
const candidate = (variantId?: string, printedLanguage = 'fr', setId = 'ex'): ScanCandidate => ({
  card: {
    name: 'Pikachu',
    setName: setId,
    printedNumber: '60',
    image: 'https://example.com/card.avif',
    reference: {
      provider: 'cardcorpus',
      setId,
      cardId: '60',
      printedLanguage,
      catalogueVersion: '1',
      variantId,
    },
  },
  similarity: 0.9,
  score: 1,
});
test('groups variants without merging languages or expansions; removes duplicate references', () => {
  const groups = resultChoices([
    candidate('normal'),
    candidate('reverse'),
    candidate('normal'),
    candidate('normal', 'en'),
    candidate('normal', 'fr', 'other'),
  ]);
  assert.deepEqual(
    groups.map((group) => group.length),
    [2, 1, 1],
  );
});
test('missing finish never implies non-holo and unknown finishes remain visible', () => {
  assert.equal(finishLabel(), 'Finition non renseignée');
  assert.equal(finishLabel('non-holo'), 'Non-holo');
  assert.equal(finishLabel('reverse_holo'), 'Reverse holo');
  assert.equal(finishLabel('cosmos'), 'cosmos');
});
test('confirmed variant retains exact identity and catalogue image without recognition photo', () => {
  const card = candidate('reverse').card;
  const selection = confirmedSelection(
    { uri: 'file:///private.jpg', name: 'private.jpg', mimeType: 'image/jpeg' },
    card,
    'fr',
    ['fr'],
  );
  assert.deepEqual(selection.recognition.card.reference, card.reference);
  assert.equal(selection.recognition.card.image, card.image);
  assert.equal(JSON.stringify(selection).includes('private.jpg'), false);
});

test('probable groups require minimum similarity and proximity to best final score', () => {
  const scored = (similarity: number, score: number) => ({ ...candidate(), similarity, score });
  assert.deepEqual(
    probableGroupIndices([
      [scored(0.9, 0.95)],
      [scored(0.8, 0.89)],
      [scored(0.79, 0.94)],
      [scored(0.9, 0.88)],
      [scored(NaN, 1)],
    ]),
    [0, 1],
  );
  assert.deepEqual(probableGroupIndices([[scored(0.7, 0.9)]]), []);
  assert.deepEqual(probableGroupIndices([]), []);
});
test('a qualifying variant keeps its full group available without reordering', () => {
  assert.deepEqual(
    probableGroupIndices([
      [
        { ...candidate('normal'), similarity: 0.6, score: 0.6 },
        { ...candidate('reverse'), similarity: 0.91, score: 0.92 },
      ],
    ]),
    [0],
  );
});

test('collapsed gallery retains a lower-score selection and counts only actually hidden groups', () => {
  const collapsed = collapsedGroupIndices([0, 1], 3);
  assert.deepEqual(collapsed, [0, 1, 3]);
  assert.equal(5 - collapsed.length, 2);
  assert.deepEqual(collapsedGroupIndices([0, 1], 1), [0, 1]);
  assert.deepEqual(collapsedGroupIndices([0, 1], null), [0, 1]);
});
test('gallery without probable matches keeps only an explicit selection on collapse', () => {
  assert.deepEqual(collapsedGroupIndices([], null), []);
  assert.deepEqual(collapsedGroupIndices([], 2), [2]);
});
