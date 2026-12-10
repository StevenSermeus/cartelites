import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CatalogueReferenceSchema,
  assertCatalogueBusinessLanguage,
} from '../src/routes/catalogueReference';
import { normalize } from '../scripts/migration/normalize';
const reference = {
  provider: 'cardcorpus',
  cardId: '001',
  setId: 'set',
  printedLanguage: 'zh-Hant',
  catalogueVersion: '2026',
};
test('API accepts both Chinese scripts and accepts all available catalogue languages', () => {
  for (const printedLanguage of ['zh-Hans', 'zh-Hant']) {
    const parsed = CatalogueReferenceSchema.parse({ ...reference, printedLanguage });
    assert.doesNotThrow(() => assertCatalogueBusinessLanguage(parsed, 'zh'));
    assert.throws(() => assertCatalogueBusinessLanguage(parsed, 'fr'));
  }
  assert.equal(
    CatalogueReferenceSchema.safeParse({ ...reference, printedLanguage: 'ko' }).success,
    true,
  );
});
test('legacy-to-canonical normalization retains provider, script and catalogue version', () => {
  const result = normalize({
    items: [
      {
        _id: 'card',
        createdAt: 1,
        name: 'Card',
        status: 'available',
        purchaseOccurredAt: 1,
        language: 'zh',
        catalogueReference: reference,
      },
    ],
  });
  assert.deepEqual(result.tables.products[0].catalogue, { ...reference, imageUrl: undefined });
});
