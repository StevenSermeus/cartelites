import { defineTable } from 'convex/server';
import { v } from 'convex/values';
export const catalogKinds = [
  'game',
  'series',
  'set',
  'card',
  'printing',
  'asset',
  'externalRef',
  'relation',
  'species',
] as const;
export type CatalogKind = (typeof catalogKinds)[number];
export const catalogEntityTables = {
  game: 'catalogGames',
  series: 'catalogSeries',
  set: 'catalogSets',
  card: 'catalogCards',
  printing: 'catalogPrintings',
  asset: 'catalogAssets',
  externalRef: 'catalogExternalRefs',
  relation: 'catalogRelations',
  species: 'catalogSpecies',
} as const;
const text = v.optional(v.string());
export const catalogRecordFields = {
  dexNumber: v.optional(v.number()),
  localizedNames: v.optional(v.array(v.string())),
  speciesIds: v.optional(v.array(v.number())),
  englishName: text,
  reverseHolo: v.optional(v.boolean()),
  sourceSetId: text,
  sourceCardId: text,
  sourceVariantId: text,
  finish: text,
  edition: text,
  imageStatus: v.optional(v.union(v.literal('own'), v.literal('borrowed'), v.literal('missing'))),
  defaultPrintingId: text,
  kind: v.union(...catalogKinds.map((x) => v.literal(x))),
  id: v.string(),
  gameId: v.string(),
  language: text,
  region: text,
  name: text,
  seriesId: text,
  setId: text,
  setName: text,
  cardId: text,
  printingId: text,
  assetId: text,
  number: text,
  code: text,
  category: text,
  releaseDate: text,
  releaseDateInferred: v.optional(v.boolean()),
  logoUrl: text,
  variant: text,
  imageId: text,
  imageTemplate: text,
  imageSizes: v.optional(v.array(v.number())),
  attribution: text,
  borrowedFromPrintingId: text,
  provider: text,
  externalId: text,
  targetKind: text,
  targetId: text,
  relationType: text,
  fromId: text,
  toId: text,
  verified: v.optional(v.boolean()),
  checklistCount: v.optional(v.number()),
  printingCount: v.optional(v.number()),
};
export const catalogRecord = v.object(catalogRecordFields);
function entity() {
  return defineTable({
    ...catalogRecordFields,
    generation: v.string(),
    sourceId: v.string(),
    digest: v.string(),
  })
    .index('by_generation_id', ['generation', 'id'])
    .index('by_generation', ['generation'])
    .index('by_language', ['generation', 'language', 'id'])
    .index('by_series', ['generation', 'language', 'seriesId', 'id'])
    .index('by_set', ['generation', 'language', 'setId', 'id'])
    .index('by_card', ['generation', 'cardId', 'id'])
    .index('by_external', ['generation', 'provider', 'externalId', 'language'])
    .index('by_printing', ['generation', 'printingId', 'id'])
    .index('by_target', ['generation', 'targetId', 'provider']);
}
export const catalogTables = {
  catalogGames: entity(),
  catalogSeries: entity(),
  catalogSets: entity(),
  catalogCards: entity(),
  catalogPrintings: entity(),
  catalogAssets: entity(),
  catalogExternalRefs: entity(),
  catalogRelations: entity(),
  catalogSpecies: entity(),
  catalogSources: defineTable({
    id: v.string(),
    gameId: v.string(),
    attribution: v.string(),
    languages: v.array(v.string()),
    publishedGeneration: text,
    publishedVersion: text,
    updatedAt: v.number(),
  })
    .index('by_source_id', ['id'])
    .index('by_game', ['gameId']),
  catalogImports: defineTable({
    nativeTables: v.optional(v.array(v.object({ table: v.string(), count: v.number(), digest: v.string() }))),
    nativePhase: v.optional(v.number()),
    nativeCount: v.optional(v.number()),
    nativeDigest: text,
    nativeLastKey: text,
    nativeAudited: v.optional(v.boolean()),
    expectedRecords: v.number(),
    expectedBatches: v.number(),
    submittedRecords: v.number(),
    streamDigest: v.string(),
    submittedBatches: v.number(),
    sourceId: v.string(),
    version: v.string(),
    checksum: v.string(),
    attribution: v.string(),
    languages: v.array(v.string()),
    gameId: v.string(),
    status: v.string(),
    baseGeneration: text,
    phase: v.number(),
    cursor: v.union(v.string(), v.null()),
    createdAt: v.number(),
    publishedAt: v.optional(v.number()),
    inserted: v.number(),
    updated: v.number(),
    unchanged: v.number(),
    carried: v.number(),
    validated: v.number(),
  }).index('by_source_version', ['sourceId', 'version']),
  catalogImportRecords: defineTable({
    importId: v.string(),
    kind: v.string(),
    id: v.string(),
    digest: v.string(),
  }).index('by_import_record', ['importId', 'kind', 'id']),
  catalogImportBatches: defineTable({
    importId: v.string(),
    key: v.string(),
    digest: v.string(),
    count: v.number(),
  }).index('by_import_key', ['importId', 'key']),
  catalogSearchTerms: defineTable({
    generation: v.string(),
    language: v.string(),
    term: v.string(),
    cardId: v.string(),
    setId: v.string(),
  })
    .index('by_generation_key', ['generation', 'cardId', 'term', 'language', 'setId'])
    .index('by_term', ['generation', 'language', 'term', 'cardId'])
    .index('by_card', ['generation', 'cardId'])
    .index('by_set_term', ['generation', 'language', 'setId', 'term', 'cardId']),
};
