import test from 'node:test';
import assert from 'node:assert/strict';
import { createCardCorpusCatalogue } from '../src/cardcorpusCatalogue';
import {
  catalogueKey,
  CatalogueReferenceSchema,
  createTcgdexCatalogue,
} from '../src/cardCatalogue';
import {
  checkScanLanguage,
  defaultRecognitionLanguages,
  recognitionCatalogs,
  validateRecognitionSelection,
} from '../src/scannerLanguages';
const card = (set: string, id: string, language = 'fr', printed = '4/102') => ({
  set,
  id,
  name: 'Dracaufeu',
  language,
  number: { short: id, printed },
});
function fixture(rows = [card('french/base-set', '4'), card('french/reprint', '4')]) {
  let calls = 0;
  const adapter = createCardCorpusCatalogue({
    snapshotVersion: 'pinned-revision',
    loadJson: async (path) => {
      calls++;
      if (path === 'index.json')
        return { pictures: { sized: 'https://img.example/{width}/{id}.avif', widths: [480] } };
      if (path === 'sets/french.json')
        return {
          catalog: 'french',
          sets: [
            { id: 'french/base-set', name: 'Set de Base' },
            { id: 'french/reprint', name: 'Réédition' },
          ],
        };
      return { catalog: 'french', cards: rows };
    },
  });
  return { adapter, calls: () => calls };
}
test('all sixteen languages are preserved; new business selections preserve both Chinese scripts', () => {
  assert.equal(Object.keys(recognitionCatalogs).length, 16);
  assert.deepEqual(defaultRecognitionLanguages, ['fr', 'en', 'ja', 'zh-Hans', 'zh-Hant']);
  for (const language of ['zh-Hans', 'zh-Hant']) {
    assert.deepEqual(checkScanLanguage(language, defaultRecognitionLanguages), {
      ok: true,
      language,
      printedLanguage: language,
    });
  }
  assert.deepEqual(checkScanLanguage('de', ['de']).ok, true);
  assert.deepEqual(checkScanLanguage('de', ['de']), {
    ok: true,
    language: 'de',
    printedLanguage: 'de',
  });
  assert.equal((checkScanLanguage('ja', ['fr']) as { code: string }).code, 'disabled_language');
  assert.equal((checkScanLanguage('zh', ['fr']) as { code: string }).code, 'unknown_language');
  assert.throws(() => validateRecognitionSelection([]));
  assert.throws(() => validateRecognitionSelection(['constructor']));
});
test('same card number in separate sets remains distinct and resolves by full reference', async () => {
  const { adapter, calls } = fixture();
  const result = await adapter.search({ query: 'Dracaufeu 004/102', language: 'fr', pageSize: 1 });
  assert.equal(result.status, 'ok');
  assert.equal(result.hasMore, true);
  const second = await adapter.search({ query: '4/102', language: 'fr', page: 2, pageSize: 1 });
  assert.notEqual(catalogueKey(result.cards[0].reference), catalogueKey(second.cards[0].reference));
  assert.equal((await adapter.resolve(second.cards[0].reference)).setName, 'Réédition');
  assert.equal(calls(), 3);
  assert.equal(
    CatalogueReferenceSchema.safeParse({ provider: 'cardcorpus', cardId: '4' }).success,
    false,
  );
});
test('resolution rejects wrong provider, stale version, language mismatch and unverified variant', async () => {
  const { adapter } = fixture();
  const ref = {
    provider: 'cardcorpus' as const,
    cardId: '4',
    setId: 'french/base-set',
    printedLanguage: 'fr',
    catalogueVersion: 'pinned-revision',
  };
  await assert.rejects(adapter.resolve({ ...ref, catalogueVersion: 'old' }), /Version/);
  await assert.rejects(adapter.resolve({ ...ref, variantId: 'holo' }), /variante/);
  await assert.rejects(adapter.resolve({ ...ref, printedLanguage: 'en' }), /introuvable/);
  await assert.rejects(
    adapter.resolve({ provider: 'tcgdex', cardId: 'base1-4', printedLanguage: 'fr' }),
    /Fournisseur/,
  );
});
test('foreign languages in a catalog are not silently relabelled', async () => {
  const { adapter } = fixture([card('french/base-set', '4', 'de')]);
  const result = await adapter.search({ query: 'Dracaufeu', language: 'fr' });
  assert.equal(result.status, 'empty');
  assert.deepEqual(result.cards, []);
});
test('missing or malformed catalogs fail explicitly and can be retried', async () => {
  let bad = true;
  const { adapter: good } = fixture();
  const adapter = createCardCorpusCatalogue({
    snapshotVersion: 'v',
    loadJson: async () => {
      if (bad) throw new Error('network');
      return {};
    },
  });
  assert.equal((await adapter.search({ query: '4', language: 'fr' })).status, 'unavailable');
  bad = false;
  assert.equal((await adapter.search({ query: '4', language: 'fr' })).status, 'unavailable');
  assert.equal((await good.search({ query: '4', language: 'zh' })).status, 'unsupported');
  const duplicate = fixture([card('french/base-set', '4'), card('french/base-set', '4')]);
  assert.equal(
    (await duplicate.adapter.search({ query: '4', language: 'fr' })).status,
    'unavailable',
  );
});
test('TCGdex compatibility adapter retains original identifiers and language', async () => {
  const adapter = createTcgdexCatalogue(
    (async (url: string) =>
      new Response(
        JSON.stringify(
          url.includes('/sets')
            ? [{ id: 'base1', name: 'Set de Base', cardCount: { official: 102 } }]
            : [{ id: 'base1-4', localId: '4', name: 'Dracaufeu' }],
        ),
      )) as typeof fetch,
  );
  const result = await adapter.search({ query: 'Dracaufeu', language: 'fr' });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.cards[0].reference, {
    provider: 'tcgdex',
    cardId: 'base1-4',
    setId: 'base1',
    printedLanguage: 'fr',
  });
});
