import assert from 'node:assert/strict';
import test from 'node:test';
import type { CatalogRecord, CatalogResolution } from '../../../packages/domain/src/localCatalog';
import { purchaseEntryPayload } from '../../../packages/domain/src/purchaseEntry';
import { emptyDraft } from '../src/data/newPurchaseDraft';
import { resolveScanSelection } from '../src/features/scanner/catalogLookup';
import type { ScanSelection } from '../src/features/scanner/scanSelection';

const selection = (language = 'ja', variantId?: string): ScanSelection => ({
  recognition: {
    language: language as ScanSelection['recognition']['language'],
    card: {
      name: 'Pack name',
      setName: 'Pack set',
      printedNumber: '1',
      image: 'https://old.invalid/image',
      reference: {
        provider: 'cardcorpus',
        setId: 'xy-p',
        cardId: '203',
        printedLanguage: language,
        catalogueVersion: 'pack-v1',
        variantId,
      },
    },
  },
});
const card = (language = 'ja'): CatalogRecord => ({
  id: 'catalog-card',
  kind: 'card',
  gameId: 'pokemon',
  language,
  setId: 'catalog-set',
  setName: 'XY promos',
  number: '203/XY-P',
  name: 'ピカチュウ',
});
const response = (language = 'ja', variantId?: string): CatalogResolution => {
  const item = variantId
    ? {
        ...card(language),
        id: 'catalog-printing',
        kind: 'printing',
        cardId: 'catalog-card',
        variant: variantId,
        finish: 'holo',
      }
    : card(language);
  return {
    status: 'ok',
    item,
    version: 'v1',
    reference: {
      provider: 'cardcorpus',
      externalId: JSON.stringify(['xy-p', '203', ...(variantId ? [variantId] : [])]),
      language,
      targetId: item.id,
      targetKind: variantId ? 'printing' : 'card',
    },
  };
};
function client(resolved = response(), parent = card(), version = 'v1') {
  const calls: unknown[] = [];
  return {
    calls,
    resolve: async (args: unknown) => {
      calls.push(args);
      return resolved;
    },
    detail: async (args: unknown) => {
      calls.push(args);
      return { status: 'ok' as const, item: parent, items: [], nextCursor: null, version };
    },
  };
}
test('exact card resolves through local API with no upstream or fuzzy fallback', async () => {
  const api = client();
  const value = await resolveScanSelection(selection(), api);
  assert.equal(value.recognition.card.name, 'ピカチュウ');
  assert.equal(value.recognition.card.printedNumber, '203/XY-P');
  assert.equal(value.recognition.card.image, undefined);
  assert.deepEqual(value.recognition.card.reference, {
    provider: 'catalog',
    cardId: 'catalog-card',
    setId: 'catalog-set',
    printedLanguage: 'ja',
    catalogueVersion: 'v1',
  });
  assert.deepEqual(api.calls, [
    { gameId: 'pokemon', language: 'ja', provider: 'cardcorpus', externalId: '["xy-p","203"]' },
  ]);
});
test('exact variant preserves printing, imported finish and no implicit parent image', async () => {
  const api = client(response('ja', 'holo'), {
    ...card(),
    imageId: 'parent',
    imageTemplate: 'https://pokemon.cardcorpus.com/images/{id}/{size}.avif',
    imageSizes: [240],
  });
  const value = await resolveScanSelection(selection('ja', 'holo'), api);
  assert.equal(value.recognition.card.reference.provider, 'catalog');
  assert.equal(
    value.recognition.card.reference.provider === 'catalog' &&
      value.recognition.card.reference.printingId,
    'catalog-printing',
  );
  assert.equal(value.recognition.card.image, undefined);
  assert.match(value.recognition.card.name, / — /);
  assert.equal(api.calls.length, 2);
});
test('both Chinese scripts retain exact language and canonical reference in purchase payload', async () => {
  for (const language of ['zh-Hans', 'zh-Hant']) {
    const value = await resolveScanSelection(
      selection(language),
      client(response(language), card(language)),
    );
    const payload = purchaseEntryPayload({
      ...emptyDraft(),
      tcg: 'pokemon',
      marketValue: '10',
      name: value.recognition.card.name,
      language: value.recognition.language,
      catalogueReference: value.recognition.card.reference,
    });
    assert.equal(payload.language, language);
    assert.deepEqual(payload.catalogueReference, value.recognition.card.reference);
  }
});
test('missing, ambiguous and unavailable matches do not degrade to another lookup', async () => {
  for (const status of [
    'empty',
    'ambiguous',
    'unsupported',
    'not_initialized',
    'unavailable',
  ] as const) {
    const api = client({ status });
    await assert.rejects(resolveScanSelection(selection(), api), /manuelle|manuellement/);
    assert.equal(api.calls.length, 1);
  }
  await assert.rejects(
    resolveScanSelection(selection(), {
      ...client(),
      resolve: async () => {
        throw Error('offline');
      },
    }),
    /Réessayez/,
  );
});
test('reject mismatched language, variant, parent and publication changes', async () => {
  await assert.rejects(resolveScanSelection(selection(), client(response('en'))), /correspond pas/);
  await assert.rejects(
    resolveScanSelection(selection('ja', 'holo'), client(response())),
    /correspond pas/,
  );
  await assert.rejects(
    resolveScanSelection(selection('ja', 'holo'), client(response('ja', 'reverse'))),
    /correspond pas/,
  );
  await assert.rejects(
    resolveScanSelection(
      selection('ja', 'holo'),
      client(response('ja', 'holo'), { ...card(), setId: 'wrong' }),
    ),
    /correspond pas/,
  );
  await assert.rejects(
    resolveScanSelection(selection('ja', 'holo'), client(response('ja', 'holo'), card(), 'v2')),
    /mis à jour/,
  );
});
