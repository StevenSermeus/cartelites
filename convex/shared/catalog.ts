import { compareCollectorCards } from './catalogCollectorOrder';
import { resolveSpeciesQuery } from './catalogSpecies';
import { emptyCatalogDigest, catalogBatchDigest, sha256Text, compactCatalogDigest, matchesCatalogDigest } from './catalogDigest';
import { v } from 'convex/values';
import type { Infer } from 'convex/values';
import {
  catalogRecord,
  catalogEntityTables,
  catalogKinds,
  type CatalogKind,
} from './catalogSchema';
export type CatalogRecord = Infer<typeof catalogRecord>;
const table = (kind: CatalogKind) => catalogEntityTables[kind];
const clean = (value: any) => JSON.parse(JSON.stringify(value));
function canonical(value: any): string {
  return JSON.stringify(value, Object.keys(value).sort());
}
export function normalizeCatalog(value: string) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\b0+(?=\d)/g, '').replace(/(\p{L})0+(?=\d)/gu,'$1');
}
function words(value: string) {
  return (
    normalizeCatalog(value).match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}]+/gu,
    ) ?? []
  );
}
/** Separator-free form of a printed number/code ('003/094' -> '394'), as indexed by terms(). */
function compactTerm(value: string) {
  return normalizeCatalog(value).replace(/[^\p{L}\p{N}]/gu, '');
}
function terms(record: CatalogRecord) {
  const found = new Set<string>();
  for (const word of words(
    [record.name, record.englishName, record.number, record.code, record.setName, record.sourceSetId,record.code&&record.number?record.code+record.number.split('/')[0]:undefined]
      .filter(Boolean)
      .join(' '),
  )) {
    found.add(word);
    if (!/^\d+$/.test(word))
      for (let n = 2; n < Math.min(word.length, 41); n++) found.add(word.slice(0, n));
  }
  // Printed promo separators are formatting, not identity (203-XYP == 203/XY-P).
  for(const value of [record.code,record.number])if(value)found.add(compactTerm(value));
  for (const dex of record.speciesIds ?? []) found.add('species:' + dex);
  if (found.size > 400) throw Error('CATALOG_TOO_MANY_SEARCH_TERMS');
  return [...found];
}
async function lookup(ctx: any, kind: CatalogKind, generation: string, id: string) {
  return ctx.db
    .query(table(kind))
    .withIndex('by_generation_id', (q: any) => q.eq('generation', generation).eq('id', id))
    .unique();
}
async function run(ctx: any, id: string) {
  const value = await ctx.db.get(id);
  if (!value || !('checksum' in value)) throw Error('CATALOG_IMPORT_NOT_FOUND');
  return value;
}
function exposed(row: any) {
  if (!row) return null;
  const { _id, _creationTime, generation, sourceId, digest, ...record } = row;
  return record;
}
async function write(ctx: any, generation: string, sourceId: string, record: CatalogRecord) {
  const legacyDigest = canonical(record), digest = compactCatalogDigest(legacyDigest),
    old = await lookup(ctx, record.kind, generation, record.id);
  if (old && matchesCatalogDigest(old.digest, legacyDigest)) {
    if (old.digest !== digest) await ctx.db.patch(old._id, { digest });
    return 'unchanged';
  }
  const data = { ...record, generation, sourceId, digest };
  if (old) await ctx.db.replace(old._id, data);
  else await ctx.db.insert(table(record.kind), data);
  if (record.kind === 'card') {
    const previous = await ctx.db
      .query('catalogSearchTerms')
      .withIndex('by_generation_key', (q: any) => q.eq('generation', generation).eq('cardId', record.id))
      .take(401);
    if (previous.length > 400) throw Error('CATALOG_SEARCH_INDEX_CORRUPT');
    for (const term of previous) await ctx.db.delete(term._id);
    for (const term of terms(record))
      await ctx.db.insert('catalogSearchTerms', {
        generation,
        language: record.language!,
        term,
        cardId: record.id,
        setId: record.setId!,
      });
  }
  return old ? 'updated' : 'inserted';
}
function validRecord(r: CatalogRecord, imported: any) {
  if (r.gameId !== imported.gameId || !r.id || r.id.length > 700) throw Error('CATALOG_INVALID_ID');
  for (const [key, value] of Object.entries(r)) {
    if (typeof value === 'string' && (value.length > 1500 || value.includes('\0')))
      throw Error('CATALOG_INVALID_TEXT:' + key);
  }
  if (
    r.kind !== 'game' &&
    r.kind !== 'series' &&
    r.kind !== 'species' &&
    (!r.language || !imported.languages.includes(r.language))
  )
    throw Error('CATALOG_INVALID_LANGUAGE');
  if (r.language === 'zh') throw Error('CATALOG_AMBIGUOUS_CHINESE_SCRIPT');
  if (r.kind === 'species') {
    if (r.gameId !== 'pokemon' || !Number.isSafeInteger(r.dexNumber) || r.dexNumber! < 1 || r.dexNumber! > 100000 || r.id !== 'pokemon:species:' + r.dexNumber || !r.name || !r.localizedNames?.length || r.localizedNames.length > 100 || r.localizedNames.some(value => value.length > 540 || value.includes('\0') || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*=[^=]+$/.test(value) || value.startsWith('zh=')))
      throw Error('CATALOG_INVALID_SPECIES');
  }
  if (r.speciesIds && (r.kind !== 'card' || r.gameId !== 'pokemon' || r.speciesIds.length > 16 || new Set(r.speciesIds).size !== r.speciesIds.length || r.speciesIds.some(id => !Number.isSafeInteger(id) || id < 1 || id > 100000)))
    throw Error('CATALOG_INVALID_SPECIES_REFERENCE');

  if (['set', 'card', 'printing'].includes(r.kind) && !r.name) throw Error('CATALOG_NAME_REQUIRED');
  if (r.kind === 'game' && r.id !== r.gameId) throw Error('CATALOG_GAME_ID_MISMATCH');
  if ((r.kind === 'card' && !r.setId) || (r.kind === 'printing' && (!r.cardId || !r.setId)))
    throw Error('CATALOG_PARENT_REQUIRED');
  if (
    r.kind === 'externalRef' &&
    (!r.provider ||
      !r.externalId ||
      !r.targetId ||
      !catalogKinds.includes(r.targetKind as CatalogKind) ||
      r.verified !== true)
  )
    throw Error('CATALOG_UNVERIFIED_MAPPING');
  if (r.kind === 'relation' && (!r.fromId || !r.toId || !r.relationType || r.verified !== true))
    throw Error('CATALOG_UNVERIFIED_RELATION');
  if (r.kind === 'asset') {
    if (!r.attribution) throw Error('CATALOG_ATTRIBUTION_REQUIRED');
    if (r.imageStatus !== 'missing' && (!r.imageId || !r.imageTemplate))
      throw Error('CATALOG_ASSET_REFERENCE_REQUIRED');
    if (r.imageTemplate) {
      const url = new URL(r.imageTemplate);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        (r.gameId === 'pokemon' && url.hostname !== 'img.cardcorpus.com')
      )
        throw Error('CATALOG_IMAGE_URL_REQUIRED');
    }
    if (
      r.imageSizes &&
      r.imageSizes.some(
        (n) =>
          !Number.isInteger(n) ||
          n < 1 ||
          n > 4096 ||
          (r.gameId === 'pokemon' && ![240, 480, 960].includes(n)),
      )
    )
      throw Error('CATALOG_IMAGE_SIZE');
    if (r.imageStatus === 'borrowed' && !r.borrowedFromPrintingId)
      throw Error('CATALOG_BORROWED_ORIGIN_REQUIRED');
  }
  if (r.kind === 'set' && (r.checklistCount !== undefined || r.printingCount !== undefined))
    throw Error('CATALOG_COUNTS_SERVER_DERIVED');
}
export const beginDefinition = {
  args: {
    expectedRecords: v.number(),
    expectedBatches: v.number(),
    sourceId: v.string(),
    version: v.string(),
    checksum: v.string(),
    attribution: v.string(),
    languages: v.array(v.string()),
    gameId: v.string(),
  },
  handler: async (ctx: any, args: any) => {
    if (
      !Number.isSafeInteger(args.expectedRecords) ||
      args.expectedRecords < 1 ||
      !Number.isSafeInteger(args.expectedBatches) ||
      args.expectedBatches < 1 ||
      args.expectedBatches > args.expectedRecords ||
      args.expectedRecords > args.expectedBatches * 8 ||
      args.sourceId !== args.gameId ||
      !args.sourceId ||
      args.sourceId.length > 100 ||
      !args.version ||
      args.version.length > 200 ||
      !/^[a-f0-9]{64}$/.test(args.checksum) ||
      !args.attribution ||
      args.attribution.length > 1500 ||
      !args.languages.length ||
      args.languages.length > 100 ||
      new Set(args.languages).size !== args.languages.length ||
      args.languages.some(
        (x: string) => !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(x) || x === 'zh',
      )
    )
      throw Error('CATALOG_INVALID_MANIFEST');
    const old = await ctx.db
      .query('catalogImports')
      .withIndex('by_source_version', (q: any) =>
        q.eq('sourceId', args.sourceId).eq('version', args.version),
      )
      .unique();
    if (old) {
      for (const key of [
        'checksum',
        'attribution',
        'languages',
        'gameId',
        'expectedRecords',
        'expectedBatches',
      ])
        if (JSON.stringify(old[key]) !== JSON.stringify(args[key]))
          throw Error('CATALOG_VERSION_CONFLICT');
      return { importId: old._id, status: old.status };
    }
    const source = await ctx.db
      .query('catalogSources')
      .withIndex('by_source_id', (q: any) => q.eq('id', args.sourceId))
      .unique();
    if (!source)
      await ctx.db.insert('catalogSources', {
        id: args.sourceId,
        gameId: args.gameId,
        attribution: args.attribution,
        languages: [],
        updatedAt: Date.now(),
      });
    const importId = await ctx.db.insert(
      'catalogImports',
      clean({
        ...args,
        status: source?.publishedGeneration ? 'copying' : 'staging',
        baseGeneration: source?.publishedGeneration,
        phase: 0,
        cursor: null,
        createdAt: Date.now(),
        inserted: 0,
        updated: 0,
        unchanged: 0,
        carried: 0,
        validated: 0,
        submittedRecords: 0,
        streamDigest: emptyCatalogDigest,
        submittedBatches: 0,
      }),
    );
    return { importId, status: source?.publishedGeneration ? 'copying' : 'staging' };
  },
};
// Native JSONL ingestion only creates a new, unpublished generation. The CLI must
// never replay an uncertain --append: it resumes auditing or starts a new attempt.
const nativeTableNames = [...catalogKinds.map(table), 'catalogSearchTerms'];
export const nativeBeginDefinition = {
  args: {
    ...beginDefinition.args,
    tables: v.array(v.object({ table: v.string(), count: v.number(), digest: v.string() })),
  },
  handler: async (ctx: any, args: any) => {
    const { tables, ...manifest } = args;
    if (tables.length !== nativeTableNames.length || tables.some((entry: any, i: number) =>
      entry.table !== nativeTableNames[i] || !Number.isSafeInteger(entry.count) || entry.count < 0 ||
      !/^[a-f0-9]{64}$/.test(entry.digest) || (entry.count === 0 && entry.digest !== emptyCatalogDigest)) ||
      tables.slice(0, -1).reduce((total: number, entry: any) => total + entry.count, 0) !== args.expectedRecords)
      throw Error('CATALOG_NATIVE_INVALID_MANIFEST');
    const old = await ctx.db.query('catalogImports')
      .withIndex('by_source_version', (q: any) => q.eq('sourceId', args.sourceId).eq('version', args.version)).unique();
    if (old && (!old.nativeTables || JSON.stringify(old.nativeTables) !== JSON.stringify(tables)))
      throw Error('CATALOG_VERSION_CONFLICT');
    const source = await ctx.db.query('catalogSources')
      .withIndex('by_source_id', (q: any) => q.eq('id', args.sourceId)).unique();
    if (source?.publishedGeneration && !old)
      throw Error('CATALOG_NATIVE_INITIAL_IMPORT_ONLY');
    const result = await beginDefinition.handler(ctx, manifest);
    if (old) return result;
    await ctx.db.patch(result.importId, {
      status: 'native_loading', nativeTables: tables, nativeAudited: false,
      nativePhase: 0, nativeCount: 0, nativeDigest: emptyCatalogDigest, nativeLastKey: '',
    });
    return { importId: result.importId, status: 'native_loading' };
  },
};
// These internal operations preserve the recovery API already deployed in production.
// Calling recovery does not publish; publication remains an explicit separate operation.
async function searchRecoveryImport(ctx: any, importId: string, expectedVersion: string) {
  const imp = await run(ctx, importId);
  if (imp.version !== expectedVersion) throw Error('CATALOG_VERSION_CONFLICT');
  if (!imp.nativeTables || imp.baseGeneration) throw Error('CATALOG_SEARCH_RECOVERY_BOOTSTRAP_ONLY');
  if (imp.status !== 'native_loading' || imp.nativeAudited || imp.validated)
    throw Error('CATALOG_SEARCH_RECOVERY_INVALID_STATE');
  const source = await ctx.db.query('catalogSources').withIndex('by_source_id', (q: any) => q.eq('id', imp.sourceId)).unique();
  if (!source) throw Error('CATALOG_SOURCE_NOT_FOUND');
  if (source.publishedGeneration) throw Error('CATALOG_SEARCH_RECOVERY_ALREADY_PUBLISHED');
  return imp;
}
export const beginNativeSearchRecoveryDefinition = {
  args: { importId: v.string(), expectedVersion: v.string(), nativeJobId: v.string(), uploadStopped: v.literal(true) },
  handler: async (ctx: any, { importId, expectedVersion, nativeJobId }: any) => {
    const imp = await searchRecoveryImport(ctx, importId, expectedVersion);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(nativeJobId)) throw Error('CATALOG_SEARCH_RECOVERY_INVALID_JOB');
    if (imp.nativeSearchRecovery) {
      if (imp.nativeSearchRecovery.nativeJobId !== nativeJobId) throw Error('CATALOG_SEARCH_RECOVERY_JOB_CONFLICT');
      return imp.nativeSearchRecovery;
    }
    const now = Date.now();
    const state = { nativeJobId, cursor: null, done: false, processedCards: 0, expectedTerms: 0,
      inserted: 0, existing: 0, removedDuplicates: 0, startedAt: now, updatedAt: now };
    await ctx.db.patch(importId, { nativeSearchRecovery: state });
    return state;
  },
};
export const recoverNativeSearchDefinition = {
  args: { importId: v.string(), expectedVersion: v.string(), batchSize: v.optional(v.number()) },
  handler: async (ctx: any, { importId, expectedVersion, batchSize = 6 }: any) => {
    // A card can delete 799 duplicates and insert 399 missing terms.
    // Six cards plus the checkpoint keep a conservative 7,200-write budget.
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 6)
      throw Error('CATALOG_SEARCH_RECOVERY_INVALID_BATCH_SIZE');
    const imp = await searchRecoveryImport(ctx, importId, expectedVersion);
    if (!imp.nativeSearchRecovery) throw Error('CATALOG_SEARCH_RECOVERY_NOT_STARTED');
    const state = { ...imp.nativeSearchRecovery, removedDuplicates: imp.nativeSearchRecovery.removedDuplicates ?? 0 };
    if (state.done) return state;
    const page = await ctx.db.query('catalogCards').withIndex('by_generation_id', (q: any) => q.eq('generation', importId)).paginate({ numItems: batchSize, cursor: state.cursor });
    for (const card of page.page) {
      if (card.id === state.lastCardId) throw Error('CATALOG_SEARCH_RECOVERY_DUPLICATE_CARD');
      validRecord(exposed(card), imp);
      if (card.kind !== 'card') throw Error('CATALOG_SEARCH_RECOVERY_INVALID_CARD');
      const expected = new Set(terms(card));
      const existing = await ctx.db.query('catalogSearchTerms').withIndex('by_generation_key', (q: any) => q.eq('generation', importId).eq('cardId', card.id)).take(801);
      if (existing.length > 800) throw Error('CATALOG_SEARCH_RECOVERY_TOO_MANY_TERMS');
      const seen = new Set<string>();
      const duplicates: string[] = [];
      for (const hit of existing) {
        if (hit.language !== card.language || hit.setId !== card.setId || !expected.has(hit.term))
          throw Error('CATALOG_SEARCH_RECOVERY_CONFLICT');
        if (seen.has(hit.term)) duplicates.push(hit._id);
        else seen.add(hit.term);
      }
      const missing = [...expected].filter(term => !seen.has(term));
      // Independent writes share the same atomic transaction and checkpoint.
      const writes = [
        ...duplicates.map(id => () => ctx.db.delete(id)),
        ...missing.map(term => () => ctx.db.insert('catalogSearchTerms', { generation: importId, cardId: card.id, term, language: card.language, setId: card.setId })),
      ];
      // Bound outstanding database operations even for highly duplicated cards.
      for (let offset = 0; offset < writes.length; offset += 100)
        await Promise.all(writes.slice(offset, offset + 100).map(write => write()));
      state.removedDuplicates += duplicates.length;
      state.inserted += missing.length;
      state.existing += seen.size;
      state.expectedTerms += expected.size;
      state.processedCards++;
      state.lastCardId = card.id;
    }
    const cards = imp.nativeTables.find((t: any) => t.table === 'catalogCards')?.count;
    const postings = imp.nativeTables.find((t: any) => t.table === 'catalogSearchTerms')?.count;
    if (state.processedCards > cards || state.expectedTerms > postings || page.isDone && (state.processedCards !== cards || state.expectedTerms !== postings))
      throw Error('CATALOG_SEARCH_RECOVERY_MANIFEST_MISMATCH');
    state.cursor = page.continueCursor;
    state.done = page.isDone;
    state.updatedAt = Date.now();
    await ctx.db.patch(importId, { nativeSearchRecovery: state });
    return state;
  },
};
export const publishNativePreviewDefinition = {
  args: { importId: v.string(), expectedVersion: v.string(), completedTables: v.array(v.object({ table: v.string(), count: v.number(), digest: v.string() })) },
  handler: async (ctx: any, { importId, expectedVersion, completedTables }: any) => {
    const imp = await run(ctx, importId);
    if (!imp.nativeTables || imp.baseGeneration) throw Error('CATALOG_NATIVE_PREVIEW_BOOTSTRAP_ONLY');
    if (imp.nativeSearchRecovery && !imp.nativeSearchRecovery.done) throw Error('CATALOG_SEARCH_RECOVERY_PENDING');
    if (expectedVersion !== imp.version) throw Error('CATALOG_VERSION_CONFLICT');
    if (completedTables.length !== imp.nativeTables.length || completedTables.some((t: any, index: number) => {
      const expected = imp.nativeTables[index];
      return t.table !== expected.table || t.count !== expected.count || t.digest !== expected.digest;
    })) throw Error('CATALOG_NATIVE_UPLOADS_NOT_CONFIRMED');
    if (!['native_loading', 'native_auditing', 'validating', 'ready', 'published'].includes(imp.status) && !(imp.status === 'staging' && imp.nativeAudited))
      throw Error('CATALOG_NATIVE_PREVIEW_INVALID_STATE');
    const source = await ctx.db.query('catalogSources').withIndex('by_source_id', (q: any) => q.eq('id', imp.sourceId)).unique();
    if (!source) throw Error('CATALOG_SOURCE_NOT_FOUND');
    if (source.publishedGeneration && source.publishedGeneration !== importId) throw Error('CATALOG_PUBLICATION_CONFLICT');
    if (imp.status === 'published') return { version: imp.version, published: source.publishedGeneration === importId, provisional: false };
    if (source.publishedGeneration === importId && source.publishedVersion !== 'preview:' + imp.version)
      throw Error('CATALOG_PUBLICATION_CONFLICT');
    await ctx.db.patch(source._id, { publishedGeneration: importId, publishedVersion: 'preview:' + imp.version,
      languages: [...new Set([...source.languages, ...imp.languages])], attribution: imp.attribution, updatedAt: Date.now() });
    return { version: 'preview:' + imp.version, published: true, provisional: true };
  },
};

export const nativeAuditDefinition = {
  args: { importId: v.string() },
  handler: async (ctx: any, { importId }: any) => {
    const imp = await run(ctx, importId);
    if (!imp.nativeTables) throw Error('CATALOG_NOT_NATIVE_IMPORT');
    if (imp.nativeAudited) return { complete: true, status: imp.status };
    if (!['native_loading', 'native_auditing'].includes(imp.status))
      throw Error('CATALOG_NATIVE_NOT_LOADING');
    const entry = imp.nativeTables[imp.nativePhase], search = entry.table === 'catalogSearchTerms';
    const page = await ctx.db.query(entry.table)
      .withIndex(search ? 'by_generation_key' : 'by_generation_id', (q: any) => q.eq('generation', importId))
      .paginate({ numItems: 64, cursor: imp.cursor });
    let digest = imp.nativeDigest, count = imp.nativeCount, lastKey = imp.nativeLastKey;
    for (const row of page.page) {
      const { _id, _creationTime, generation, ...payload } = row;
      const key = search ? JSON.stringify([row.cardId, row.term, row.language, row.setId]) : row.id;
      if (key === lastKey) throw Error('CATALOG_NATIVE_DUPLICATE');
      lastKey = key;
      if (search) {
        const card = await lookup(ctx, 'card', importId, row.cardId);
        if (!card || card.language !== row.language || card.setId !== row.setId || !terms(card).includes(row.term))
          throw Error('CATALOG_NATIVE_INVALID_SEARCH_TERM');
      } else {
        const record = exposed(row);
        if (row.sourceId !== imp.sourceId || table(row.kind) !== entry.table || !matchesCatalogDigest(row.digest, canonical(record)))
          throw Error('CATALOG_NATIVE_INVALID_RECORD');
        validRecord(record, imp);
        // Reconstruct the legacy wire payload so existing manifest chains stay valid.
        payload.digest = canonical(record);
      }
      digest = catalogBatchDigest(digest, [payload]);
      count++;
    }
    if (count > entry.count || (page.isDone && (count !== entry.count || digest !== entry.digest)))
      throw Error('CATALOG_NATIVE_CONTENT_MISMATCH');
    const nextPhase = imp.nativePhase + (page.isDone ? 1 : 0), complete = nextPhase === nativeTableNames.length;
    await ctx.db.patch(importId, {
      status: complete ? 'staging' : 'native_auditing', nativeAudited: complete,
      nativePhase: nextPhase, nativeCount: page.isDone ? 0 : count,
      nativeDigest: page.isDone ? emptyCatalogDigest : digest, nativeLastKey: page.isDone ? '' : lastKey,
      cursor: page.isDone ? null : page.continueCursor,
      ...(complete ? { submittedRecords: imp.expectedRecords, submittedBatches: imp.expectedBatches,
        streamDigest: imp.checksum, inserted: imp.expectedRecords, phase: 0 } : {}),
    });
    return { complete, status: complete ? 'staging' : 'native_auditing', table: entry.table, count };
  },
};
export const carryForwardDefinition = {
  args: { importId: v.string() },
  handler: async (ctx: any, { importId }: any) => {
    const imp = await run(ctx, importId);
    if (imp.status !== 'copying') return { complete: true, status: imp.status };
    const kind = catalogKinds[imp.phase];
    const page = await ctx.db
      .query(table(kind))
      .withIndex('by_generation', (q: any) => q.eq('generation', imp.baseGeneration))
      .paginate({ numItems: kind === 'card' ? 8 : 64, cursor: imp.cursor });
    for (const row of page.page) await write(ctx, importId, imp.sourceId, exposed(row));
    const phase = imp.phase + (page.isDone ? 1 : 0),
      complete = phase === catalogKinds.length;
    await ctx.db.patch(importId, {
      phase: complete ? 0 : phase,
      cursor: page.isDone ? null : page.continueCursor,
      status: complete ? 'staging' : 'copying',
      carried: imp.carried + page.page.length,
    });
    return { complete, status: complete ? 'staging' : 'copying' };
  },
};
export const batchDefinition = {
  args: { importId: v.string(), batchKey: v.string(), records: v.array(catalogRecord) },
  handler: async (ctx: any, args: any) => {
    const imp = await run(ctx, args.importId);
    if (imp.nativeTables) throw Error('CATALOG_NATIVE_BATCH_FORBIDDEN');
    if (
      !args.batchKey ||
      args.batchKey.length > 200 ||
      args.records.length < 1 ||
      args.records.length > 8 ||
      JSON.stringify(args.records).length > 65536
    )
      throw Error('CATALOG_BATCH_LIMIT');
    const legacyDigest = JSON.stringify(args.records.map(canonical)), digest = compactCatalogDigest(legacyDigest);
    const prior = await ctx.db
      .query('catalogImportBatches')
      .withIndex('by_import_key', (q: any) =>
        q.eq('importId', args.importId).eq('key', args.batchKey),
      )
      .unique();
    if (prior) {
      if (!matchesCatalogDigest(prior.digest, legacyDigest)) throw Error('CATALOG_BATCH_CONFLICT');
      return { replayed: true, count: prior.count };
    }
    if (imp.status !== 'staging') throw Error('CATALOG_IMPORT_NOT_STAGING');
    const keys = new Set();
    for (const record of args.records) {
      validRecord(record, imp);
      const key = record.kind + '\0' + record.id;
      if (keys.has(key)) throw Error('CATALOG_DUPLICATE_RECORD');
      keys.add(key);
    }
    let submittedRecords = imp.submittedRecords;
    const counts = { inserted: imp.inserted, updated: imp.updated, unchanged: imp.unchanged };
    for (const record of args.records) {
      const recordDigest = canonical(record), digest = compactCatalogDigest(recordDigest);
      const seen = await ctx.db
        .query('catalogImportRecords')
        .withIndex('by_import_record', (q: any) =>
          q.eq('importId', args.importId).eq('kind', record.kind).eq('id', record.id),
        )
        .unique();
      if (seen && !matchesCatalogDigest(seen.digest, recordDigest)) throw Error('CATALOG_DUPLICATE_CONFLICT');
      counts[await write(ctx, args.importId, imp.sourceId, record)]++;
      if (!seen) {
        await ctx.db.insert('catalogImportRecords', {
          importId: args.importId,
          kind: record.kind,
          id: record.id,
          digest,
        });
        submittedRecords++;
      }
    }
    await ctx.db.insert('catalogImportBatches', {
      importId: args.importId,
      key: args.batchKey,
      digest,
      count: args.records.length,
    });
    if (submittedRecords > imp.expectedRecords || imp.submittedBatches + 1 > imp.expectedBatches)
      throw Error('CATALOG_MANIFEST_COUNT_EXCEEDED');
    await ctx.db.patch(args.importId, {
      ...counts,
      submittedRecords,
      submittedBatches: imp.submittedBatches + 1,
      streamDigest: catalogBatchDigest(imp.streamDigest, args.records),
    });
    return { replayed: false, count: args.records.length, ...counts };
  },
};
/** Group existing pinned batches without changing their order, digests, or replay identity.
 * Convex commits this handler once: a failing later batch rolls back the entire group. */
export const batchesDefinition = {
  args: {
    importId: v.string(),
    batches: v.array(v.object({ batchKey: v.string(), records: v.array(catalogRecord) })),
  },
  handler: async (ctx: any, args: any) => {
    const recordCount = args.batches.reduce((count: number, batch: any) => count + batch.records.length, 0);
    const cardCount = args.batches.reduce((count: number, batch: any) => count + batch.records.filter((record: CatalogRecord) => record.kind === 'card').length, 0);
    if (args.batches.length < 1 || args.batches.length > 8 || recordCount > 64 || cardCount > 8 ||
      new TextEncoder().encode(JSON.stringify(args)).byteLength > 262144) throw Error('CATALOG_BATCHES_LIMIT');
    const results = [];
    for (const batch of args.batches) {
      const result = await batchDefinition.handler(ctx, { importId: args.importId, ...batch });
      results.push({ batchKey: batch.batchKey, ...result });
    }
    const progress = await run(ctx, args.importId);
    return {
      results, status: progress.status,
      submittedRecords: progress.submittedRecords, submittedBatches: progress.submittedBatches,
      expectedRecords: progress.expectedRecords, expectedBatches: progress.expectedBatches,
      inserted: progress.inserted, updated: progress.updated, unchanged: progress.unchanged,
      streamDigest: progress.streamDigest,
    };
  },
};
async function requireRef(
  ctx: any,
  imp: any,
  kind: CatalogKind,
  id: string | undefined,
  row: any,
  language = true,
) {
  if (!id) return null;
  const target = await lookup(ctx, kind, imp._id, id);
  if (
    !target ||
    target.gameId !== row.gameId ||
    (language && row.language && target.language && target.language !== row.language)
  )
    throw Error('CATALOG_DANGLING_REFERENCE:' + kind + ':' + id);
  return target;
}
export const validateDefinition = {
  args: { importId: v.string() },
  handler: async (ctx: any, { importId }: any) => {
    const imp = await run(ctx, importId);
    if (imp.nativeTables && !imp.nativeAudited) throw Error('CATALOG_NATIVE_AUDIT_REQUIRED');
    if (['ready', 'published'].includes(imp.status)) return { complete: true, status: imp.status };
    if (
      imp.submittedRecords !== imp.expectedRecords ||
      imp.submittedBatches !== imp.expectedBatches
    )
      throw Error('CATALOG_IMPORT_INCOMPLETE');
    if (imp.streamDigest !== imp.checksum) throw Error('CATALOG_CHECKSUM_MISMATCH');
    if (!['staging', 'validating'].includes(imp.status)) throw Error('CATALOG_IMPORT_NOT_STAGING');
    const kind = catalogKinds[imp.phase];
    const page = await ctx.db
      .query(table(kind))
      .withIndex('by_generation', (q: any) => q.eq('generation', importId))
      .paginate({ numItems: 64, cursor: imp.cursor });
    for (const row of page.page) {
      await requireRef(ctx, imp, 'game', row.gameId, row, false);
      for (const dex of row.speciesIds ?? []) await requireRef(ctx, imp, 'species', 'pokemon:species:' + dex, row, false);
      await requireRef(ctx, imp, 'series', row.seriesId, row);
      const set = await requireRef(ctx, imp, 'set', row.setId, row);
      const card = await requireRef(ctx, imp, 'card', row.cardId, row);
      const printing = await requireRef(ctx, imp, 'printing', row.printingId, row);
      const defaultPrinting = await requireRef(ctx, imp, 'printing', row.defaultPrintingId, row);
      if (defaultPrinting && defaultPrinting.cardId !== row.id)
        throw Error('CATALOG_DEFAULT_PRINTING_MISMATCH');
      const asset = await requireRef(ctx, imp, 'asset', row.assetId, row);
      if (
        kind === 'printing' &&
        asset?.printingId &&
        asset.printingId !== row.id &&
        asset.imageStatus !== 'borrowed'
      )
        throw Error('CATALOG_ASSET_PRINTING_MISMATCH');
      await requireRef(ctx, imp, 'printing', row.borrowedFromPrintingId, row, false);
      if (
        (card && set && card.setId !== set.id) ||
        (printing && card && printing.cardId !== card.id)
      )
        throw Error('CATALOG_INCONSISTENT_PARENT');
      if (kind === 'externalRef') await requireRef(ctx, imp, row.targetKind, row.targetId, row);
      if (kind === 'relation') {
        await requireRef(ctx, imp, 'card', row.fromId, row, false);
        await requireRef(ctx, imp, 'card', row.toId, row, false);
      }
      // Counts are incremented only once as the durable validation cursor advances.
      if (kind === 'set') await ctx.db.patch(row._id, { checklistCount: 0, printingCount: 0 });
      if ((kind === 'card' || kind === 'printing') && set) {
        const field = kind === 'card' ? 'checklistCount' : 'printingCount';
        const current = await ctx.db.get(set._id);
        await ctx.db.patch(set._id, { [field]: (current[field] ?? 0) + 1 });
      }
    }
    const phase = imp.phase + (page.isDone ? 1 : 0),
      complete = phase === catalogKinds.length;
    await ctx.db.patch(importId, {
      status: complete ? 'ready' : 'validating',
      phase,
      cursor: page.isDone ? null : page.continueCursor,
      validated: imp.validated + page.page.length,
    });
    return { complete, status: complete ? 'ready' : 'validating' };
  },
};
/** Explicit admin-only local preview: expose loaded data without certifying it. */
export const publishLocalPreviewDefinition = {
  args: { importId: v.string() },
  handler: async (ctx: any, { importId }: any) => {
    const site = new URL(process.env.CONVEX_SITE_URL ?? 'https://not-local.invalid');
    if (site.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(site.hostname))
      throw Error('CATALOG_PREVIEW_LOCAL_ONLY');
    const imp = await run(ctx, importId);
    const source = await ctx.db.query('catalogSources').withIndex('by_source_id', (q: any) => q.eq('id', imp.sourceId)).unique();
    if (!source) throw Error('CATALOG_SOURCE_NOT_FOUND');
    if (source.publishedGeneration && source.publishedGeneration !== imp.baseGeneration && source.publishedGeneration !== importId)
      throw Error('CATALOG_PUBLICATION_CONFLICT');
    if (imp.status === 'published') return { version: imp.version, published: source.publishedGeneration === importId };
    await ctx.db.patch(source._id, {
      publishedGeneration: importId,
      publishedVersion: 'preview:' + imp.version,
      languages: [...new Set([...source.languages, ...imp.languages])],
      attribution: imp.attribution,
      updatedAt: Date.now(),
    });
    // Do not falsify audit cursors, counts, checksums, or the import status.
    return { version: 'preview:' + imp.version, published: true, provisional: true };
  },
};
export const publishDefinition = {
  args: { importId: v.string() },
  handler: async (ctx: any, { importId }: any) => {
    const imp = await run(ctx, importId);
    const source = await ctx.db
      .query('catalogSources')
      .withIndex('by_source_id', (q: any) => q.eq('id', imp.sourceId))
      .unique();
    if(imp.status==='published')return {version:imp.version,published:source.publishedGeneration===importId,currentVersion:source.publishedVersion};
    if (imp.status !== 'ready' || imp.validated === 0) throw Error('CATALOG_IMPORT_NOT_VALIDATED');
    if (source.publishedGeneration !== imp.baseGeneration && !(source.publishedGeneration === importId && source.publishedVersion === 'preview:' + imp.version))
      throw Error('CATALOG_PUBLICATION_CONFLICT');
    await ctx.db.patch(source._id, {
      publishedGeneration: importId,
      publishedVersion: imp.version,
      languages: [...new Set([...source.languages, ...imp.languages])],
      attribution: imp.attribution,
      updatedAt: Date.now(),
    });
    await ctx.db.patch(importId, { status: 'published', publishedAt: Date.now() });
    return { version: imp.version, published: true };
  },
};
export const statusDefinition = {
  args: { importId: v.string() },
  handler: async (ctx: any, { importId }: any) => {const imp=await run(ctx,importId);const source=await ctx.db.query('catalogSources').withIndex('by_source_id',(q:any)=>q.eq('id',imp.sourceId)).unique();return {...exposed(imp),currentlyPublished:source?.publishedGeneration===importId,currentVersion:source?.publishedVersion??null};},
};
const queryArgs = {
  gameId: v.string(),
  language: v.string(),
  size: v.optional(v.number()),
  cursor: v.optional(v.union(v.string(), v.null())),
};
function paging(args: any) {
  if (
    args.category &&
    ![
      'expansion',
      'special_expansion',
      'promo',
      'deck',
      'box',
      'prize',
      'tie_in',
      'energy',
      'main',
      'supplemental',
    ].includes(args.category)
  )
    throw Error('CATALOG_INVALID_CATEGORY');
  const size = args.size ?? 24;
  if (
    !Number.isInteger(size) ||
    size < 1 ||
    size > 48 ||
    (args.cursor && args.cursor.length > 10000) ||
    args.language?.length > 30 ||
    args.gameId?.length > 100
  )
    throw Error('CATALOG_INVALID_QUERY');
  return { numItems: size, cursor: args.cursor ?? null };
}
async function sourceFor(ctx: any, args: any) {
  const source = await ctx.db
    .query('catalogSources')
    .withIndex('by_game', (q: any) => q.eq('gameId', args.gameId))
    .unique();
  if (!source?.publishedGeneration) return { status: 'not_initialized', source };
  if (!(args.language === 'all' && args.allowAllLanguage) && !source.languages.includes(args.language)) return { status: 'unsupported', source };
  return { status: 'ok', source };
}
export async function resolvePublishedRecord(
  ctx: any,
  gameId: string,
  kind: CatalogKind,
  id: string,
) {
  const source = await ctx.db
    .query('catalogSources')
    .withIndex('by_game', (q: any) => q.eq('gameId', gameId))
    .unique();
  return source?.publishedGeneration
    ? exposed(await lookup(ctx, kind, source.publishedGeneration, id))
    : null;
}
async function hydrate(ctx: any, row: any) {
  const out = exposed(row);
  if (!out) return null;
  if (row.assetId) {
    const asset = await lookup(ctx, 'asset', row.generation, row.assetId);
    if (asset) {
      for (const key of [
        'imageId',
        'imageTemplate',
        'imageSizes',
        'imageStatus',
        'attribution',
        'borrowedFromPrintingId',
      ])
        if (asset[key] !== undefined) out[key] = asset[key];
      if (asset.borrowedFromPrintingId) {
        const owner = await lookup(ctx, 'printing', row.generation, asset.borrowedFromPrintingId);
        if (owner?.language) out.imageLanguage = owner.language;
      }
      out.asset = exposed(asset);
    }
  }
  if (!out.imageId) out.imageStatus = 'missing';
  return out;
}
function envelope(
  status: string,
  source: any,
  items: any[] = [],
  nextCursor: string | null = null,
) {
  return clean({ status, items, nextCursor, version: source?.publishedVersion });
}
/** Match Convex's UTF-8 string order without requiring Node Buffer in queries. */
function compareCardIds(a:string,b:string){
  let i=0,j=0;
  while(i<a.length&&j<b.length){
    const ac=a.codePointAt(i)!,bc=b.codePointAt(j)!;
    if(ac!==bc)return ac<bc?-1:1;
    i+=ac>0xffff?2:1;j+=bc>0xffff?2:1;
  }
  return i<a.length?1:j<b.length?-1:0;
}
function allLanguageCursor(args:any,source:any,single=false){
  const prefix=single?'catalog-term-v1:':'catalog-all-v1:';
  const scope=sha256Text(JSON.stringify({format:single?'term-v1':'all-language-v1',generation:source.publishedGeneration,version:source.publishedVersion,query:args.query??'',setId:args.setId??null,category:args.category??null,speciesId:args.speciesId??null,...(single?{gameId:args.gameId,language:args.language}:{})}));
  let last:string|undefined,driver:string|undefined;
  if(args.cursor){
    try{
      if(!args.cursor.startsWith(prefix))throw Error();
      const cursor=JSON.parse(decodeURIComponent(args.cursor.slice(prefix.length)));
      if(cursor.scope!==scope||typeof cursor.last!=='string'||!cursor.last||cursor.last.length>700||cursor.last.includes('\0'))throw Error();
      if(cursor.driver!==undefined&&(typeof cursor.driver!=='string'||cursor.driver.length>700))throw Error();
      last=cursor.last;driver=cursor.driver;
    }catch{throw Error('CATALOG_INVALID_CURSOR');}
  }
  return {scope,last,driver,prefix};
}
/** Separator-joined printed numbers in a query ('003/094', 'TG03/TG30', '203-XYP') as compact index terms. */
function separatedNumbers(query:string){
  const found=new Set<string>();
  for(const chunk of query.match(/[\p{L}\p{N}]+(?:[-/][\p{L}\p{N}]+)+/gu)??[]){
    const compact=/\d/.test(chunk)?compactTerm(chunk):'';
    if(compact&&compact.length<=700)found.add(compact);
  }
  return [...found].slice(0,5);
}
/** Every token is required, so any one can drive the index: prefer species, then long and non-numeric ones. */
function rankTokens(tokens:string[]){
  const weight=(token:string)=>token.startsWith('species:')?1000:token.length+(/^\d+$/.test(token)?0:0.5);
  return [...tokens].sort((a,b)=>weight(b)-weight(a));
}
const TERM_SCAN_BATCH=48,TERM_SCAN_ROUNDS=6;
/**
 * Merge bounded per-language index slices; never build another global posting index.
 * Set-filtered searches use collectorPage.
 * The index is read in keyed batches and filtered in memory until the page is full or
 * a bounded read budget is spent, so selective filters do not yield empty pages.
 * The cursor is the last index key actually consumed, plus the term that drove the scan.
 */
async function allLanguagePage(ctx:any,args:any,source:any,tokens:string[],size:number,single=false,compacts:string[]=[]){
  const languages=single?[args.language as string]:[...new Set<string>(source.languages)];
  if(languages.length>100)throw Error('CATALOG_LANGUAGE_LIMIT');
  const {scope,last:start,driver:cursorDriver,prefix}=allLanguageCursor(args,source,single);
  const slice=(language:string,term:string|undefined,last:string|undefined,count:number)=>{
    const index=term?'by_term':'by_language';
    return ctx.db.query(term?'catalogSearchTerms':'catalogCards').withIndex(index,(q:any)=>{
      let x=q.eq('generation',source.publishedGeneration).eq('language',language);
      if(term)x=x.eq('term',term);
      return last===undefined?x:x.gt(term?'cardId':'id',last);
    }).take(count);
  };
  let term:string|undefined;
  if(tokens.length){
    if(cursorDriver!==undefined){
      if(!tokens.includes(cursorDriver)&&!compacts.includes(cursorDriver))throw Error('CATALOG_INVALID_CURSOR');
      term=cursorDriver;
    }else{
      // A printed number ('003/094') is far more selective than its parts ('3', '94'), but is
      // only a heuristic: use it when indexed, otherwise fall back to the best single token.
      for(const compact of compacts){
        if((await Promise.all(languages.map(language=>slice(language,compact,undefined,1)))).some(rows=>rows.length)){term=compact;break;}
      }
      term??=rankTokens(tokens)[0];
    }
  }
  const key=(row:any)=>term?row.cardId:row.id;
  const wanted=new Set(tokens);
  const rows:any[]=[];
  let last=start,done=false;
  for(let round=0;round<TERM_SCAN_ROUNDS&&!done&&rows.length<size;round++){
    const batch=Math.max(size,TERM_SCAN_BATCH);
    const pages=await Promise.all(languages.map(language=>slice(language,term,last,batch+1)));
    const unique=[...new Map(pages.flat().map((row:any)=>[key(row),row])).values()];
    unique.sort((a:any,b:any)=>compareCardIds(key(a),key(b)));
    const candidates=unique.slice(0,batch),more=unique.length>batch;
    let full=false;
    for(let i=0;i<candidates.length;i++){
      const candidate=candidates[i];
      last=key(candidate);
      const row=term?await lookup(ctx,'card',source.publishedGeneration,candidate.cardId):candidate;
      if(row&&(!args.category||row.category===args.category)){
        const present=wanted.size?new Set(terms(row)):wanted;
        if([...wanted].every(token=>present.has(token)))rows.push(row);
      }
      if(rows.length>=size){full=true;done=!more&&i===candidates.length-1;break;}
    }
    if(!full)done=!more;
  }
  const next=done?null:prefix+encodeURIComponent(JSON.stringify({scope,last,...(term?{driver:term}:{})}));
  return {page:rows,isDone:done,continueCursor:next};
}
function collectorCursor(args:any,source:any){
  const scope=sha256Text(JSON.stringify({format:'collector-v1',generation:source.publishedGeneration,version:source.publishedVersion,language:args.language,setId:args.setId,query:args.query??'',category:args.category??null,speciesId:args.speciesId??null}));
  let last:string|undefined;
  if(args.cursor){
    try{
      if(!args.cursor.startsWith('catalog-collector-v1:'))throw Error();
      const cursor=JSON.parse(decodeURIComponent(args.cursor.slice('catalog-collector-v1:'.length)));
      if(cursor.scope!==scope||typeof cursor.last!=='string'||!cursor.last||cursor.last.length>700)throw Error();
      last=cursor.last;
    }catch{throw Error('CATALOG_INVALID_CURSOR');}
  }
  return {scope,last};
}
/** An entire bounded checklist is sorted before slicing, never individual result pages. */
async function collectorPage(ctx:any,args:any,source:any,tokens:string[],size:number){
  const {scope,last}=collectorCursor(args,source);
  const set=await lookup(ctx,'set',source.publishedGeneration,args.setId);
  if(!set||(args.language!=='all'&&set.language!==args.language))return {page:[],isDone:true,continueCursor:null};
  const rows=await ctx.db.query('catalogCards').withIndex('by_set',(q:any)=>q.eq('generation',source.publishedGeneration).eq('language',set.language).eq('setId',args.setId)).take(2049);
  if(rows.length>2048)throw Error('CATALOG_SET_CHECKLIST_LIMIT');
  const matches=rows.filter((row:any)=>(!args.category||row.category===args.category)&&tokens.every(token=>terms(row).includes(token))).sort(compareCollectorCards);
  const position=last===undefined?-1:matches.findIndex((row:any)=>row.id===last);
  if(last!==undefined&&position<0)throw Error('CATALOG_INVALID_CURSOR');
  const page=matches.slice(position+1,position+1+size),done=position+1+page.length>=matches.length;
  return {page,isDone:done,continueCursor:done?null:'catalog-collector-v1:'+encodeURIComponent(JSON.stringify({scope,last:page[page.length-1].id}))};
}
export const searchDefinition = {
  args: {
    ...queryArgs,
    query: v.optional(v.string()),
    category: v.optional(v.string()),
    setId: v.optional(v.string()),
    speciesId: v.optional(v.number()),
  },
  handler: async (ctx: any, args: any) => {
    const pagination = paging(args);
    if ((args.query ?? '').length > 200 || args.setId?.length > 700 || (args.speciesId !== undefined && (!Number.isSafeInteger(args.speciesId) || args.speciesId < 1 || args.speciesId > 100000 || args.gameId !== 'pokemon')))
      throw Error('CATALOG_INVALID_QUERY');
    const { status, source } = await sourceFor(ctx, {...args, allowAllLanguage:true});
    if (status !== 'ok') return envelope(status, source);
    const generation = source.publishedGeneration;
    // Reject stale/cross-query cursors even when resolution returns only suggestions.
    if(args.setId&&args.cursor)collectorCursor(args,source);
    else if(args.language==='all'&&args.cursor)allLanguageCursor(args,source);
    let resolution:ReturnType<typeof resolveSpeciesQuery>={match:undefined,suggestions:[],remaining:args.query??''};
    if (args.gameId === 'pokemon' && (args.query?.trim() || args.speciesId !== undefined)) {
      const species = await ctx.db.query('catalogSpecies').withIndex('by_generation', (q:any)=>q.eq('generation',generation)).take(2049);
      if(species.length>2048)throw Error('CATALOG_SPECIES_LIMIT');
      if(args.speciesId !== undefined && !species.some((row:any)=>row.dexNumber===args.speciesId))return envelope('empty',source);
      resolution=resolveSpeciesQuery(args.query??'',species,args.speciesId);
      if(resolution.suggestions.length)return {...envelope('empty',source),suggestions:resolution.suggestions};
    }
    const tokens = [...new Set(words(resolution.remaining))];
    if(resolution.match)tokens.unshift('species:'+resolution.match.id);
    const compacts=separatedNumbers(args.query??'');
    if(args.query?.trim()&&!tokens.length)return envelope('empty',source);
    if (tokens.length > 30) throw Error('CATALOG_QUERY_TOO_COMPLEX');
    const all=args.language==='all';
    let page: any;
    if(args.setId){
      page=await collectorPage(ctx,args,source,tokens,pagination.numItems);
    } else if(all){
      page=await allLanguagePage(ctx,args,source,tokens,pagination.numItems,false,compacts);
    } else if (tokens.length && (!args.cursor || args.cursor.startsWith('catalog-term-v1:'))) {
      page=await allLanguagePage(ctx,args,source,tokens,pagination.numItems,true,compacts);
    } else if (tokens.length) {
      // Cursor issued by an earlier release (Convex pagination cursor): keep it resumable.
      const term = tokens[0];
      const index='by_term';
      page = await ctx.db.query('catalogSearchTerms').withIndex(index, (q:any)=>{
        let x=q.eq('generation',generation).eq('language',args.language);
        return x.eq('term',term);
      }).paginate(pagination);
      const records=[];
      for(const hit of page.page){
        const row=await lookup(ctx,'card',generation,hit.cardId);
        if(row&&tokens.every(token=>terms(row).includes(token)))records.push(row);
      }
      page.page=records;
    } else {
      const index='by_language';
      page=await ctx.db.query('catalogCards').withIndex(index,(q:any)=>{
        let x=q.eq('generation',generation).eq('language',args.language);
        return x;
      }).paginate(pagination);
    }
    const items=[];
    for(const row of page.page)if(!args.category||row.category===args.category)items.push(await hydrate(ctx,row));
    return {...envelope(items.length?'ok':page.isDone?'empty':'ok',source,items,page.isDone?null:page.continueCursor),...(resolution.match?{speciesMatch:resolution.match}:{})};
  },
};
export const browseDefinition = {
  args: {
    ...queryArgs,
    kind: v.union(v.literal('series'), v.literal('set')),
    seriesId: v.optional(v.string()),
    category: v.optional(v.string()),
  },
  handler: async (ctx: any, args: any) => {
    const pagination = paging(args),
      { status, source } = await sourceFor(ctx, args);
    if (status !== 'ok') return envelope(status, source);
    // Sort the entire (small) series/set directory before slicing a page.
    // Import IDs are hashes, so index order is not release order.
    const generation = source.publishedGeneration;
    const scope = JSON.stringify([generation, args.gameId, args.language, args.kind, args.seriesId ?? '', args.category ?? '']);
    let offset = 0;
    if (args.cursor) {
      try {
        if (!args.cursor.startsWith('catalog-date-v1:')) throw Error();
        const cursor = JSON.parse(decodeURIComponent(args.cursor.slice('catalog-date-v1:'.length)));
        if (cursor.scope !== scope || !Number.isSafeInteger(cursor.offset) || cursor.offset < 0) throw Error();
        offset = cursor.offset;
      } catch { throw Error('CATALOG_INVALID_CURSOR'); }
    }
    const rows = await ctx.db.query(table(args.kind))
      .withIndex(args.seriesId ? 'by_series' : 'by_language', (q: any) => {
        const x = q.eq('generation', generation).eq('language', args.language);
        return args.seriesId ? x.eq('seriesId', args.seriesId) : x;
      }).collect();
    const starts = new Map<string, string>();
    if (args.kind === 'series') {
      const sets = await ctx.db.query('catalogSets').withIndex('by_language', (q: any) =>
        q.eq('generation', generation).eq('language', args.language)).collect();
      for (const set of sets) {
        if (!set.seriesId || !set.releaseDate) continue;
        const previous = starts.get(set.seriesId);
        if (!previous || set.releaseDate < previous) starts.set(set.seriesId, set.releaseDate);
      }
    }
    const items = rows.filter((row: any) => !args.category || row.category === args.category)
      .map((row: any) => {
        const item = exposed(row);
        const start = starts.get(row.id);
        return !item.releaseDate && start
          ? { ...item, releaseDate: start, releaseDateInferred: true } : item;
      })
      .sort((a: any, b: any) => {
        const byDate = (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '');
        return byDate || a.id.localeCompare(b.id);
      });
    const next = offset + pagination.numItems;
    const page = items.slice(offset, next);
    return envelope(page.length ? 'ok' : 'empty', source, page,
      next < items.length ? 'catalog-date-v1:' + encodeURIComponent(JSON.stringify({ scope, offset: next })) : null);

  },
};
export const detailDefinition = {
  args: {
    ...queryArgs,
    kind: v.union(v.literal('card'), v.literal('printing'), v.literal('set')),
    id: v.string(),
  },
  handler: async (ctx: any, args: any) => {
    const pagination = paging(args),
      { status, source } = await sourceFor(ctx, args);
    if (status !== 'ok') return { ...envelope(status, source), item: null };
    if (args.id.length > 700) throw Error('CATALOG_INVALID_QUERY');
    const row = await lookup(ctx, args.kind, source.publishedGeneration, args.id);
    if (!row || row.language !== args.language) return { ...envelope('empty', source), item: null };
    const child = args.kind === 'set' ? 'card' : args.kind === 'card' ? 'printing' : 'asset';
    const index = args.kind === 'set' ? 'by_set' : args.kind === 'card' ? 'by_card' : 'by_printing';
    const page = await ctx.db
      .query(table(child))
      .withIndex(index, (q: any) => {
        let x = q.eq('generation', source.publishedGeneration);
        if (args.kind === 'set') x = x.eq('language', args.language);
        return x.eq(
          args.kind === 'set' ? 'setId' : args.kind === 'card' ? 'cardId' : 'printingId',
          args.id,
        );
      })
      .paginate(pagination);
    const items = [];
    for (const childRow of page.page) items.push(await hydrate(ctx, childRow));
    return {
      ...envelope('ok', source, items, page.isDone ? null : page.continueCursor),
      item: await hydrate(ctx, row),
    };
  },
};
export const gamesDefinition = {
  args: {},
  handler: async (ctx: any) => {
    const rows = await ctx.db.query('catalogSources').take(50);
    const items = [];
    for (const source of rows)
      if (source.publishedGeneration) {
        const game = await lookup(ctx, 'game', source.publishedGeneration, source.gameId);
        items.push({
          id: source.gameId,
          name: game?.name ?? source.gameId,
          languages: source.languages,
          attribution: source.attribution,
          version: source.publishedVersion,
        });
      }
    return { status: items.length ? 'ok' : 'not_initialized', items };
  },
};
export const resolveDefinition = {
  args: { gameId: v.string(), language: v.string(), provider: v.string(), externalId: v.string() },
  handler: async (ctx: any, args: any) => {
    paging(args);
    if (
      !args.provider ||
      args.provider.length > 100 ||
      !args.externalId ||
      args.externalId.length > 1500
    )
      throw Error('CATALOG_INVALID_QUERY');
    const { status, source } = await sourceFor(ctx, args);
    if (status !== 'ok') return { status, matches: [] };
    const refs = await ctx.db
      .query('catalogExternalRefs')
      .withIndex('by_external', (q: any) =>
        q
          .eq('generation', source.publishedGeneration)
          .eq('provider', args.provider)
          .eq('externalId', args.externalId)
          .eq('language', args.language),
      )
      .take(3);
    if (refs.length !== 1)
      return { status: refs.length ? 'ambiguous' : 'empty', matches: refs.map(exposed) };
    const record = await lookup(
      ctx,
      refs[0].targetKind,
      source.publishedGeneration,
      refs[0].targetId,
    );
    return {
      status: 'ok',
      item: await hydrate(ctx, record),
      reference: exposed(refs[0]),
      version: source.publishedVersion,
    };
  },
};

// Import-time preflight uses exactly the runtime index term rules.
export {terms as catalogSearchTerms};
