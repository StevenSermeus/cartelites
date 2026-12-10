import { validateCatalogGraph } from './validate';
import { catalogPlanDigest } from '../../../../convex/shared/catalogDigest';
import { sha256, type Manifest } from './snapshot';
export type RecordKind =
  | 'game'
  | 'species'
  | 'series'
  | 'set'
  | 'card'
  | 'printing'
  | 'asset'
  | 'externalRef'
  | 'relation';
export type CatalogRecord = {
  kind: RecordKind;
  id: string;
  gameId: string;
  [key: string]: unknown;
};
export const stableId = (game: string, kind: string, ...parts: string[]) =>
  `${game}:${kind}:${sha256(JSON.stringify(parts)).slice(0, 40)}`;
const text = (x: unknown, label: string): string => {
  if (typeof x !== 'string' || !x.trim() || x.length > 500) throw new Error('INVALID_' + label);
  return x;
};
const arr = (x: unknown, label: string): any[] => {
  if (!Array.isArray(x)) throw new Error('INVALID_' + label);
  return x;
};
const clean = (x: CatalogRecord) =>
  Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as CatalogRecord;
export type Snapshot = { manifest: Manifest; load(path: string): Promise<any> };
export async function pokemonPlan(snapshot: Snapshot) {
  const attribution = `${snapshot.manifest.attribution} · Images/text © The Pokémon Company, Nintendo, Creatures, GAME FREAK, Wizards of the Coast; image rights excluded from CC BY.`;
  const index = await snapshot.load('index.json');
  const template = text(index.pictures?.sized, 'IMAGE_TEMPLATE');
  const imageUrl = new URL(template.replace('{width}', '480').replace('{id}', 'test'));
  if (
    imageUrl.protocol !== 'https:' ||
    imageUrl.hostname !== 'img.cardcorpus.com' ||
    imageUrl.username ||
    imageUrl.password ||
    !template.endsWith('.avif') ||
    !template.includes('{id}') ||
    !template.includes('{width}') ||
    ![240, 480, 960].every((w) => index.pictures.widths.includes(w))
  )
    throw new Error('INVALID_IMAGE_TEMPLATE');
  const records = new Map<string, CatalogRecord>();
  const cardsBySource = new Map<string, CatalogRecord>();
  const printingsBySource = new Map<string, CatalogRecord>();
  const paintings = new Set<string>();
  const sets: any[] = [];
  const languages = new Set<string>();
  const warnings: string[] = [];
  const coverage: {
    catalog: string;
    sets: number;
    cards: number;
    printings: number;
    indexCards?: number;
    indexPrintings?: number;
  }[] = [];
  const add = (raw: CatalogRecord) => {
    const r = clean(raw);
    const prev = records.get(r.id);
    if (prev && JSON.stringify(prev) !== JSON.stringify(r)) throw new Error('DUPLICATE_ID:' + r.id);
    records.set(r.id, r);
    return r;
  };
  const id = (kind: string, ...parts: string[]) => stableId('pokemon', kind, ...parts);
  const key = (set: string, card: string, variant?: string) =>
    JSON.stringify([set, card, ...(variant ? [variant] : [])]);
  const external = (
    provider: string,
    externalId: string,
    target: CatalogRecord,
    reverseHolo?: boolean,
  ) =>
    add({
      kind: 'externalRef',
      id: id('externalRef', provider, externalId, target.id),
      gameId: 'pokemon',
      language: target.language,
      provider,
      externalId,
      targetKind: target.kind,
      targetId: target.id,
      verified: true,
      reverseHolo,
    });
  const selected = arr(index.catalogs, 'CATALOGS').filter(
    (c) => !snapshot.manifest.catalogs.length || snapshot.manifest.catalogs.includes(c.id),
  );
  if (!selected.length) throw new Error('EMPTY_CATALOGS');
  add({
    kind: 'game',
    id: 'pokemon',
    gameId: 'pokemon',
    name: 'Pokémon',
    attribution,
  });
  const dictionary = await snapshot.load('pokemon.json');
  const species = arr(dictionary?.species, 'SPECIES_DICTIONARY');
  if (!species.length || species.length > 2048 ||
    (dictionary.speciesCount !== undefined && dictionary.speciesCount !== species.length))
    throw new Error('INVALID_SPECIES_DICTIONARY_COUNT');
  const speciesIds = new Set<number>();
  for (const entry of species) {
    if (!Number.isSafeInteger(entry.dex) || entry.dex < 1 || entry.dex > 100000 || speciesIds.has(entry.dex))
      throw new Error('INVALID_SPECIES_ID');
    speciesIds.add(entry.dex);
    if (!entry.names || typeof entry.names !== 'object' || Array.isArray(entry.names))
      throw new Error('INVALID_SPECIES_NAMES');
    const names = Object.entries(entry.names);
    if (!names.length || names.length > 100) throw new Error('INVALID_SPECIES_NAMES');
    const localizedNames = names.map(([language, name]) => {
      if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language) || language === 'zh')
        throw new Error('INVALID_SPECIES_LANGUAGE');
      const value = text(name, 'SPECIES_NAME');
      if (value.includes('\0')) throw new Error('INVALID_SPECIES_NAME');
      return language + '=' + value;
    }).sort();
    add({kind:'species', id:'pokemon:species:'+entry.dex, gameId:'pokemon',
      dexNumber:entry.dex, name:text(entry.name, 'SPECIES_NAME'), localizedNames});
  }
  for (const catalog of selected) {
    const observed = {
      catalog: catalog.id,
      sets: 0,
      cards: 0,
      printings: 0,
      indexCards: catalog.cardCount,
      indexPrintings: catalog.variantCount,
    };
    coverage.push(observed);
    const list = await snapshot.load(`sets/${text(catalog.id, 'CATALOG_ID')}.json`);
    if (list.catalog !== catalog.id) throw new Error('CATALOG_MISMATCH');
    for (const entry of arr(list.sets, 'SETS')) {
      const set = await snapshot.load(`sets/${text(entry.id, 'SET_ID')}.json`);
      if (set.id !== entry.id || set.catalog !== catalog.id) throw new Error('SET_MISMATCH');
      sets.push(set);
      observed.sets++;
      observed.cards += set.cards.length;
      observed.printings += set.cards.reduce(
        (n: number, c: any) => n + arr(c.variants, 'VARIANTS').length,
        0,
      );
      // A multilingual regional set has one language-specific set per printed card language.
      const langs = new Set(
        arr(set.cards, 'CARDS').map((c) => text(c.language ?? set.language, 'LANGUAGE')),
      );
      if (!langs.size) langs.add(text(set.language, 'LANGUAGE'));
      for (const language of langs) {
        languages.add(language);
        const seriesId = set.era?.id ? id('series', set.era.id, language) : undefined;
        if (seriesId)
          add({
            kind: 'series',
            id: seriesId,
            gameId: 'pokemon',
            language,
            region: catalog.id,
            name: text(set.era.name, 'ERA_NAME'),
          });
        add({
          kind: 'set',
          id: id('set', set.id, language),
          gameId: 'pokemon',
          language,
          region: catalog.id,
          sourceSetId: set.id,
          name: text(set.name, 'SET_NAME'),
          seriesId,
          code: set.printedCode ?? set.code ?? undefined,
          category: set.type ?? 'unknown',
          releaseDate: set.released?.date,
          releaseDateInferred: set.released?.inferred,
          logoUrl: set.logo
            ? template.replace('{width}', '240').replace('{id}', encodeURIComponent(set.logo))
            : undefined,
        });
      }
      for (const card of set.cards) {
        if (card.set !== set.id) throw new Error('CARD_SET_MISMATCH');
        const language = text(card.language ?? set.language, 'LANGUAGE');
        const sourceId = text(card.id, 'CARD_ID');
        const cardId = id('card', set.id, sourceId, language);
        if (cardsBySource.has(key(set.id, sourceId))) throw new Error('DUPLICATE_CARD');
        const cardSpecies = card.species === undefined ? [] : arr(card.species, 'CARD_SPECIES').map(pointer => {
          if (!pointer || !Number.isSafeInteger(pointer.id) || !speciesIds.has(pointer.id))
            throw new Error('UNKNOWN_CARD_SPECIES');
          return pointer.id as number;
        });
        if (cardSpecies.length > 16 || new Set(cardSpecies).size !== cardSpecies.length)
          throw new Error('INVALID_CARD_SPECIES');
        const r = add({
          kind: 'card',
          id: cardId,
          gameId: 'pokemon',
          language,
          region: catalog.id,
          setId: id('set', set.id, language),
          seriesId: set.era?.id ? id('series', set.era.id, language) : undefined,
          setName: set.name,
          category: set.type ?? 'unknown',
          sourceSetId: set.id,
          sourceCardId: sourceId,
          name: text(card.name, 'CARD_NAME'),
          englishName: card.englishName === undefined ? undefined : text(card.englishName, 'CARD_ENGLISH_NAME'),
          speciesIds: cardSpecies,
          number: card.number?.printed ?? card.number?.short ?? '',
          code: set.printedCode ?? set.code ?? undefined,
          releaseDate: card.released?.date,
          releaseDateInferred: card.released?.inferred,
          defaultPrintingId: card.defaultVariant
            ? id('printing', set.id, sourceId, language, card.defaultVariant)
            : undefined,
        });
        cardsBySource.set(key(set.id, sourceId), r);
        external('cardcorpus', key(set.id, sourceId), r);
        if (card.painting?.id) paintings.add(card.painting.id);
        for (const variant of arr(card.variants, 'VARIANTS')) {
          const vId = text(variant.id, 'VARIANT_ID');
          const p = add({
            kind: 'printing',
            id: id('printing', set.id, sourceId, language, vId),
            gameId: 'pokemon',
            language,
            setId: r.setId,
            cardId,
            sourceSetId: set.id,
            sourceCardId: sourceId,
            sourceVariantId: vId,
            name: variant.name ?? card.name,
            variant: vId,
            finish: variant.finish,
            edition: variant.edition,
          });
          printingsBySource.set(key(set.id, sourceId, vId), p);
          external('cardcorpus', key(set.id, sourceId, vId), p);
        }
      }
    }
  }
  for (const c of coverage) {
    if (c.indexCards !== undefined && c.cards !== c.indexCards)
      throw new Error('SOURCE_CARD_COUNT_MISMATCH:' + c.catalog);
    if (c.indexPrintings !== undefined && c.printings !== c.indexPrintings)
      warnings.push(
        `Source index printing count differs from per-set metadata: ${c.catalog}: index=${c.indexPrintings}, actual=${c.printings}`,
      );
  }
  function picture(record: CatalogRecord, front: any) {
    record.imageStatus = 'missing';
    if (!front?.image) return;
    const imageId = text(front.image, 'IMAGE_ID');
    if (!/^[a-f0-9]{32}$/.test(imageId)) throw new Error('INVALID_IMAGE_ID');
    const owner = front.of
      ? printingsBySource.get(key(front.of.set, front.of.card, front.of.id))
      : undefined;
    const borrowed =
      !!front.of &&
      (record.kind === 'printing'
        ? owner?.id !== record.id
        : front.of.set !== record.sourceSetId ||
          front.of.card !== record.sourceCardId ||
          owner?.id !== record.defaultPrintingId);
    // Refuse an incomplete snapshot rather than losing the named stand-in owner.
    if (front.of && !owner) throw new Error(`IMAGE_OWNER_OUTSIDE_SNAPSHOT:${record.id}`);
    const assetId = id('asset', record.id);
    record.assetId = assetId;
    record.imageStatus = borrowed ? 'borrowed' : 'own';
    add({
      kind: 'asset',
      id: assetId,
      gameId: 'pokemon',
      language: record.language,
      imageId,
      imageTemplate: template,
      imageSizes: [240, 480, 960],
      attribution,
      imageStatus: record.imageStatus,
      borrowedFromPrintingId: borrowed ? owner?.id : undefined,
    });
  }
  for (const set of sets) {
    for (const card of set.cards) {
      const r = cardsBySource.get(key(set.id, card.id))!;
      picture(r, card.picture?.front);
      for (const v of card.variants)
        picture(printingsBySource.get(key(set.id, card.id, v.id))!, v.picture?.front);
    }
    const path = `marketplaces/${set.id}.json`;
    if (snapshot.manifest.files[path]) {
      const markets = await snapshot.load(path);
      if (markets.set !== set.id) throw new Error('MARKET_SET_MISMATCH');
      for (const [cardId, raw] of Object.entries(markets.cards ?? {})) {
        const m = raw as any;
        const card = cardsBySource.get(key(set.id, cardId));
        if (!card) throw new Error('MARKET_CARD_MISSING');
        for (const provider of ['cardmarket', 'tcgplayer']) {
          for (const product of m[provider] ?? []) {
            if (!Number.isSafeInteger(product) || product <= 0)
              throw new Error('INVALID_MARKET_PRODUCT');
            external(provider, String(product), card);
          }
        }
        for (const [variantId, value] of Object.entries(m.variants ?? {})) {
          const printing = printingsBySource.get(key(set.id, cardId, variantId));
          if (!printing) throw new Error('MARKET_VARIANT_MISSING');
          for (const provider of ['cardmarket', 'tcgplayer']) {
            const product = (value as any)[provider]?.product;
            if (product !== undefined) {
              if (!Number.isSafeInteger(product) || product <= 0)
                throw new Error('INVALID_MARKET_PRODUCT');
              external(provider, String(product), printing, (value as any)[provider]?.reverseHolo);
            }
          }
        }
      }
    }
  }
  for (const paintingId of [...paintings].sort()) {
    const painting = await snapshot.load(`paintings/${paintingId}.json`);
    if (painting.id !== paintingId) throw new Error('PAINTING_MISMATCH');
    for (const [setId, entries] of Object.entries(painting.prints ?? {}))
      for (const [cardId, value] of Object.entries(entries as object)) {
        const from = cardsBySource.get(key(setId, cardId));
        if (!from) continue;
        const links = (value as any).links ?? {};
        const relations: [string, any][] = [
          ...Object.values(links.counterparts ?? {}).map(
            (p) => ['counterpart', p] as [string, any],
          ),
          ['reprintOf', links.reprintOf],
        ];
        for (const [type, pointer] of relations) {
          if (!pointer || pointer.via || pointer.$kind !== 'card') continue;
          const to = cardsBySource.get(key(pointer.set, pointer.id));
          if (!to) continue;
          add({
            kind: 'relation',
            id: id('relation', type, from.id, to.id),
            gameId: 'pokemon',
            language: from.language,
            relationType: type,
            fromId: from.id,
            toId: to.id,
            verified: true,
          });
        }
      }
  }
  validateCatalogGraph(records);
  const sorted = [...records.values()]
    .map(clean)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const digest = catalogPlanDigest(sorted);
  return {
    gameId: 'pokemon',
    sourceId: 'pokemon',
    version: `${snapshot.manifest.revision}:adapter2:${digest.slice(0, 24)}`,
    attribution,
    languages: [...languages].sort(),
    checksum: digest,
    records: sorted,
    report: {
      sourceRevision: snapshot.manifest.revision,
      coverage,
      records: sorted.length,
      catalogs: selected.map((c) => c.id),
      languages: [...languages].sort(),
      counts: Object.fromEntries(
        ['game', 'species', 'series', 'set', 'card', 'printing', 'asset', 'externalRef', 'relation'].map(
          (kind) => [kind, sorted.filter((r) => r.kind === kind).length],
        ),
      ),
      warnings: [...new Set(warnings)],
      scope: snapshot.manifest.catalogs.length ? 'partial' : 'all-index-catalogs',
    },
  };
}
