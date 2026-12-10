import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  createLocalCatalog,
  catalogImage,
  catalogImageLabel,
  catalogLanguageName,
  catalogMessage,
  manualCatalogLanguages,
} from '../../../packages/domain/src/localCatalog';

test('local catalog keeps Unicode, scripts and opaque cursors with no upstream calls', async () => {
  const paths: string[] = [];
  const client = createLocalCatalog(async <T>(path: string) => {
    paths.push(path);
    return { status: 'empty', items: [], nextCursor: null } as T;
  });
  await client.search({
    gameId: 'pokemon',
    language: 'zh-Hant',
    query: '皮卡丘 001/100',
    cursor: 'opaque/+?=',
    size: 24,
  });
  await client.search({ gameId: 'pokemon', language: 'ja', query: 'ピカチュウ SV-P' });
  await client.detail({
    gameId: 'pokemon',
    language: 'zh-Hans',
    kind: 'card',
    id: 'pokemon/zh-Hans/set/1',
  });
  for (const path of paths) assert.ok(path.startsWith('/card-catalog/'));
  const url = new URL(paths[0], 'https://local.invalid');
  assert.equal(url.searchParams.get('language'), 'zh-Hant');
  assert.equal(url.searchParams.get('query'), '皮卡丘 001/100');
  assert.equal(url.searchParams.get('cursor'), 'opaque/+?=');
  assert.equal(
    new URL(paths[2], 'https://local.invalid').searchParams.get('id'),
    'pokemon/zh-Hans/set/1',
  );
});
test('transport failure never invokes alternate metadata provider', async () => {
  let calls = 0;
  const client = createLocalCatalog(async () => {
    calls++;
    throw new Error('offline');
  });
  await assert.rejects(
    client.search({ gameId: 'pokemon', language: 'ja', query: '001' }),
    /offline/,
  );
  assert.equal(calls, 1);
  assert.notEqual(catalogMessage('empty'), catalogMessage('unavailable'));
  assert.notEqual(catalogMessage('unsupported'), catalogMessage('unavailable'));
});
test('images require an image ID, imported template and supported AVIF width', () => {
  const asset = {
    imageId: 'actual/image',
    imageTemplate: 'https://images.cardcorpus.com/{width}/{id}.avif',
    imageSizes: [240, 480, 960],
  };
  for (const width of [240, 480, 960] as const)
    assert.equal(
      catalogImage(asset, width),
      `https://images.cardcorpus.com/${width}/actual%2Fimage.avif`,
    );
  assert.equal(catalogImage({ ...asset, imageId: undefined }), undefined);
  assert.equal(catalogImage({ ...asset, imageSizes: [480] }), undefined);
  assert.equal(catalogImage({ ...asset, imageTemplate: 'https://host/{id}.avif' }), undefined);
  assert.equal(
    catalogImage({ ...asset, imageTemplate: 'http://host/{width}/{id}.avif' }),
    undefined,
  );
  assert.equal(
    catalogImage({ ...asset, imageTemplate: 'https://host/{width}/{id}.png' }),
    undefined,
  );
  assert.match(
    catalogImageLabel({
      id: '1',
      name: 'A',
      gameId: 'pokemon',
      language: 'ja',
      variant: 'reverse',
      borrowedFromPrintingId: 'other',
      attribution: 'CardCorpus',
    }),
    /Visuel indicatif/,
  );
  assert.equal(
    catalogImageLabel({
      id: 'holo',
      name: 'Pikachu',
      gameId: 'pokemon',
      language: 'fr',
      variant: 'holo',
      finish: 'holo',
      edition: 'First edition',
      attribution: 'CardCorpus',
    }),
    '✦ Holo · First edition · CardCorpus',
  );
  assert.equal(
    catalogImageLabel({
      id: 'reverse',
      name: 'Pikachu',
      gameId: 'pokemon',
      language: 'fr',
      variant: 'reverse',
      finish: 'holo',
    }),
    '↗ Reverse · ✦ Holo',
  );
  assert.notEqual(catalogLanguageName('zh-Hant'), catalogLanguageName('zh-Hans'));
});

test('category filters and checklist queries are forwarded without client filtering', async () => {
  const paths: string[] = [];
  const client = createLocalCatalog(async <T>(path: string) => {
    paths.push(path);
    return { status: 'empty', items: [], nextCursor: null } as T;
  });
  await client.browse('sets', {
    gameId: 'pokemon',
    language: 'ja',
    category: 'promo',
    cursor: 'opaque',
  });
  await client.search({
    gameId: 'pokemon',
    language: 'zh-Hans',
    setId: 'set-id',
    category: 'deck',
    query: '皮卡丘 001',
  });
  assert.equal(new URL(paths[0], 'https://local.invalid').searchParams.get('category'), 'promo');
  assert.equal(new URL(paths[1], 'https://local.invalid').searchParams.get('category'), 'deck');
  assert.equal(new URL(paths[1], 'https://local.invalid').searchParams.get('setId'), 'set-id');
  assert.equal(manualCatalogLanguages.length, 17);
  assert.equal(catalogLanguageName('es-419'), 'Espagnol latino-américain');
  assert.match(catalogLanguageName('zh'), /non précisée/);
});

test('missing catalog initialization has its own plain product message', () => {
  const message = catalogMessage('not_initialized');
  assert.match(message, /pas encore initialisé/);
  for (const status of ['empty', 'unsupported', 'unavailable'] as const)
    assert.notEqual(message, catalogMessage(status));
  assert.doesNotMatch(message, /pnpm|CLI|Convex|TCGdex|importer|commande/i);
});

test('species choice keeps mixed query and all-language search while card detail uses actual language', async () => {
  const paths: string[] = [];
  const client = createLocalCatalog(async <T>(path: string) => {
    paths.push(path);
    return { status: 'empty', items: [], nextCursor: null } as T;
  });
  await client.search({
    gameId: 'pokemon',
    language: 'all',
    query: 'pika 203 XY-P',
    speciesId: 25,
  });
  await client.detail({ gameId: 'pokemon', language: 'ja', kind: 'card', id: 'pokemon:card:203' });
  const query = new URL(paths[0], 'https://local.invalid').searchParams;
  assert.equal(query.get('speciesId'), '25');
  assert.equal(query.get('query'), 'pika 203 XY-P');
  assert.equal(query.get('language'), 'all');
  assert.equal(new URL(paths[1], 'https://local.invalid').searchParams.get('language'), 'ja');
});

test('species corrections and ambiguity are visible product messages', async () => {
  const { catalogSpeciesMessage } = await import('../../../packages/domain/src/localCatalog');
  assert.match(
    catalogSpeciesMessage({
      speciesMatch: { id: 25, name: 'Pikachu', input: 'pikchu', matchType: 'fuzzy' },
    }),
    /Pikachu.*orthographe corrigée/,
  );
  assert.equal(
    catalogSpeciesMessage({
      speciesMatch: { id: 6, name: 'Dracaufeu', input: 'charizard', matchType: 'exact' },
    }),
    'Résultats pour Dracaufeu',
  );
  assert.match(
    catalogSpeciesMessage({
      suggestions: [
        { id: 25, name: 'Pikachu' },
        { id: 172, name: 'Pichu' },
      ],
    }),
    /Choisissez une espèce/,
  );
  assert.equal(catalogSpeciesMessage({}), '');
});

test('all-language catalog selection preserves Japanese and distinct Chinese printed identities', async () => {
  const { catalogSelection } = await import('../../../packages/domain/src/localCatalog');
  for (const language of ['ja', 'zh-Hans', 'zh-Hant']) {
    const selected = catalogSelection(
      {
        id: 'card-' + language,
        gameId: 'pokemon',
        name: 'Pikachu',
        language,
        setId: 'set-' + language,
      },
      'version',
    );
    assert.equal(selected.language, language);
    assert.equal(selected.reference?.printedLanguage, language);
    assert.equal(selected.reference?.cardId, 'card-' + language);
  }
  assert.equal(
    catalogSelection({ id: 'manual', gameId: 'pokemon', name: 'Manual', language: 'fr' }).reference,
    undefined,
  );
});


test('scanner resolution preserves exact source identity through our API only', async () => {
  const paths: string[] = [];
  const client = createLocalCatalog(async <T>(path: string) => {
    paths.push(path);
    return { status: 'empty' } as T;
  });
  const externalId = JSON.stringify(['日本/プロモ', '203/XY-P', 'reverse_holo']);
  await client.resolve({ gameId: 'pokemon', language: 'ja', provider: 'cardcorpus', externalId });
  assert.equal(paths.length, 1);
  const url = new URL(paths[0], 'https://local.invalid');
  assert.equal(url.pathname, '/card-catalog/resolve');
  assert.equal(url.searchParams.get('externalId'), externalId);
  assert.equal(url.searchParams.get('language'), 'ja');
  assert.equal(url.searchParams.get('provider'), 'cardcorpus');
});


test('finish labels collapse aliases and keep borrowed image warning short', () => {
  assert.equal(catalogImageLabel({ id: 'r', name: 'Card', gameId: 'pokemon', language: 'fr', variant: 'reverse-holo', finish: 'reverse_holo', borrowedFromPrintingId: 'p' }), '↗ Reverse · Visuel indicatif');
});


test('borrowed English visual keeps French card identity and explicit image language', () => {
  assert.equal(catalogImageLabel({ id: 'fr', name: 'Carte', gameId: 'riftbound', language: 'fr', imageLanguage: 'en', imageStatus: 'borrowed', borrowedFromPrintingId: 'en-printing' }), 'Visuel anglais');
});
