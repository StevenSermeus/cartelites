import test from 'node:test';
import assert from 'node:assert/strict';
import { riftboundPlan } from '../scripts/catalog/riftbound';
import { stableId } from '../scripts/catalog/pokemon';
const checksum = 'a'.repeat(64);
const base = {
  cardId: 'card', setId: 'set', shortCode: 'OGN-001', artVariant: 'normal',
  finish: 'normal', isSigned: false, isOvernumbered: false, markers: [], size: 'standard',
  rarity: 'common', artist: 'Artist', printedYear: 2026, comment: null, distributionChannels: [],
};
function fixture() {
  return { sets: [{ id: 'set', name: 'Origins', slug: 'OGN' }], cards: { card: { name: 'Card' } }, printings: {
    en: { ...base, language: 'EN', publicCode: 'OGN-001/298-EN', printedName: 'English', images: [{ imageId: 'aabb' }] },
    fr: { ...base, language: 'FR', publicCode: 'OGN-001/298-FR', printedName: 'Français', images: [] },
  } } as any;
}
const plan = (raw = fixture()) => riftboundPlan(raw, checksum, 'OpenRift attribution');
const printing = (p: ReturnType<typeof plan>, source = 'fr') => p.records.find(r => r.id === stableId('riftbound', 'printing', source))!;
const asset = (p: ReturnType<typeof plan>, source = 'fr') => p.records.find(r => r.id === printing(p, source).assetId)!;
test('French missing visual borrows only exact English counterpart with explicit provenance', () => {
  const p = plan(), row = printing(p), image = asset(p);
  assert.equal(row.language, 'fr'); assert.equal(row.name, 'Français');
  assert.equal(row.imageStatus, 'borrowed'); assert.equal(image.language, 'fr');
  assert.equal(image.imageId, 'aabb');
  assert.equal(image.borrowedFromPrintingId, printing(p, 'en').id);
  const card = p.records.find(r => r.id === row.cardId)!;
  assert.equal(card.assetId, image.id); assert.equal(card.imageStatus, 'borrowed');
  assert.equal(card.borrowedFromPrintingId, printing(p, 'en').id);
  assert.equal(p.report.borrowedFrenchImages, 1);
  assert.match(p.version, /:adapter2:/);
});
test('own French image always wins; no change to other languages', () => {
  const raw = fixture(); raw.printings.fr.images = [{ imageId: 'ff00' }];
  raw.printings.zh = { ...raw.printings.fr, language: 'TC', publicCode: 'OGN-001/298-TC', images: [] };
  const p = plan(raw);
  assert.equal(asset(p).imageId, 'ff00'); assert.equal(asset(p).imageStatus, 'own');
  assert.equal(asset(p).borrowedFromPrintingId, undefined);
  assert.equal(printing(p, 'zh').assetId, undefined);
});
test('appearance differences, absent matching keys and multiple English donors prevent borrowing', () => {
  const differences = { cardId: 'other', setId: 'other', shortCode: 'OGN-002', artVariant: 'altart', finish: 'foil', isSigned: true, isOvernumbered: true, markers: ['promo'], size: 'oversized', rarity: 'rare', artist: 'Other', printedYear: 2025, comment: 'stamp', distributionChannels: ['event'] };
  for (const [field, value] of Object.entries(differences)) {
    const raw = fixture(); raw.cards.other = { name: 'Other' }; raw.sets.push({ id: 'other', name: 'Other', slug: 'OTH' });
    raw.printings.en[field] = value;
    assert.equal(printing(plan(raw)).assetId, undefined, field);
  }
  const missing = fixture(); delete missing.printings.fr.shortCode;
  assert.equal(printing(plan(missing)).assetId, undefined);
  const ambiguous = fixture(); ambiguous.printings.en2 = { ...ambiguous.printings.en };
  assert.equal(printing(plan(ambiguous)).assetId, undefined);
});
test('stable IDs and deterministic plans survive input reorder; missing English images do not fall back', () => {
  const raw = fixture(), first = plan(raw);
  raw.printings = Object.fromEntries(Object.entries(raw.printings).reverse());
  assert.deepEqual(plan(raw), first);
  raw.printings.en.images = [];
  const missing = plan(raw);
  assert.equal(printing(missing).id, printing(first).id);
  assert.equal(printing(missing).cardId, printing(first).cardId);
  assert.equal(printing(missing).imageStatus, 'missing');
});
