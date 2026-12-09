import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmedSelection } from '../src/features/scanner/scanSelection';
import {
  defaultRecognitionLanguages,
  type CatalogueCard,
} from '../../../packages/domain/src/index';
import { purchaseEntryPayload } from '../../../packages/domain/src/purchaseEntry';
import { purchaseSnapshot, readPurchaseSnapshot } from '../src/data/localPurchaseDrafts';
import { emptyDraft } from '../src/data/newPurchaseDraft';
const photo = { uri: 'file:///photo.jpg', name: 'photo.jpg', mimeType: 'image/jpeg' };
const card = (language: string): CatalogueCard => ({
  name: 'Test',
  setName: 'Set',
  printedNumber: '001',
  reference: {
    provider: 'cardcorpus',
    cardId: '001',
    setId: 'set',
    printedLanguage: language,
    catalogueVersion: '2026',
  },
});
test('both Chinese scripts retain distinct identity while mapping to legacy zh', () => {
  for (const language of ['zh-Hans', 'zh-Hant']) {
    const selected = confirmedSelection(
      photo,
      card(language),
      language,
      defaultRecognitionLanguages,
    );
    assert.equal(selected.recognition?.language, 'zh');
    assert.equal(selected.recognition?.card.reference.printedLanguage, language);
  }
});
test('confirmation rejects unsupported, unknown, disabled and conflicting language evidence', () => {
  assert.throws(() => confirmedSelection(photo, card('ko'), 'ko', ['ko']), /non prise en charge/);
  assert.throws(() => confirmedSelection(photo, card('fr'), undefined, ['fr']), /non déterminée/);
  assert.throws(() => confirmedSelection(photo, card('fr'), 'fr', ['en']), /désactivée/);
  assert.throws(() => confirmedSelection(photo, card('en'), 'fr', ['fr', 'en']), /correspond pas/);
});
test('CardCorpus identity survives draft restart and payload without becoming TCGdex', () => {
  const row = {
    ...emptyDraft(),
    tcg: 'pokemon' as const,
    name: 'Test',
    marketValue: '10',
    language: 'zh' as const,
    catalogueReference: card('zh-Hant').reference,
  };
  const state = {
    activeId: 'a',
    drafts: [{ id: 'a', clientId: 'c', date: '2026-12-09', step: 0, updatedAt: 1, rows: [row] }],
  };
  const restored = readPurchaseSnapshot(
    JSON.stringify({ version: 1, revision: 1, state: purchaseSnapshot(state) }),
  );
  const payload = purchaseEntryPayload({ ...restored.state.drafts[0].rows[0], tcg: 'pokemon' });
  assert.deepEqual(payload.catalogueReference, row.catalogueReference);
  assert.equal(payload.catalogueCardId, undefined);
  assert.throws(() => purchaseEntryPayload({ ...row, language: 'fr' }), /correspond pas/);
});

test('recognition photo never leaves the scanner; catalogue image is retained', () => {
  const sourceCard = { ...card('fr'), image: 'https://images.example.com/card.png' };
  const selection = confirmedSelection(photo, sourceCard, 'fr', ['fr']);
  assert.equal('uri' in selection, false);
  assert.equal('name' in selection, false);
  assert.equal(selection.recognition.card.image, sourceCard.image);
});

test('selected finish is included in the added name without changing catalogue identity', () => {
  for (const [finish, label] of [
    ['normal', 'Non-holo'],
    ['holo', 'Holo'],
    ['reverse_holo', 'Reverse holo'],
  ]) {
    const source = { ...card('fr'), name: 'Giratina' };
    const selected = confirmedSelection(photo, source, 'fr', ['fr'], finish).recognition.card;
    assert.equal(selected.name, `Giratina — ${label}`);
    assert.deepEqual(selected.reference, source.reference);
    assert.equal(source.name, 'Giratina');
    assert.equal(
      confirmedSelection(photo, selected, 'fr', ['fr'], finish).recognition.card.name,
      selected.name,
    );
  }
  assert.equal(confirmedSelection(photo, card('fr'), 'fr', ['fr']).recognition.card.name, 'Test');
});

test('unknown language requires explicit confirmation matching the selected reference', () => {
  assert.throws(() => confirmedSelection(photo, card('fr'), undefined, ['fr']), /non déterminée/);
  assert.equal(
    confirmedSelection(photo, card('fr'), undefined, ['fr'], undefined, 'fr').recognition.language,
    'fr',
  );
  assert.throws(
    () => confirmedSelection(photo, card('fr'), undefined, ['fr'], undefined, 'en'),
    /non déterminée/,
  );
  assert.throws(
    () => confirmedSelection(photo, card('fr'), undefined, ['en'], undefined, 'fr'),
    /désactivée/,
  );
  assert.throws(
    () => confirmedSelection(photo, card('fr'), 'en', ['en', 'fr'], undefined, 'fr'),
    /correspond pas/,
  );
  assert.throws(
    () => confirmedSelection(photo, card('ko'), undefined, ['ko'], undefined, 'ko'),
    /non prise en charge/,
  );
});
