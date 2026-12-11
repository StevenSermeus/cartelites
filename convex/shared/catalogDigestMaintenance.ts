import { v } from 'convex/values';
import { catalogEntityTables, catalogKinds } from './catalogSchema';
import { compactCatalogDigest, isCompactCatalogDigest } from './catalogDigest';

export const catalogDigestTables = [
  ...catalogKinds.map(kind => catalogEntityTables[kind]),
  'catalogImportRecords', 'catalogImportBatches',
];

/** Internal, idempotent pages: callers persist cursors only after a committed response. */
export const compactDigestsDefinition = {
  args: { tableName: v.string(), cursor: v.union(v.string(), v.null()), dryRun: v.optional(v.boolean()) },
  handler: async (ctx: any, { tableName, cursor, dryRun = false }: any) => {
    if (!catalogDigestTables.includes(tableName)) throw Error('CATALOG_DIGEST_TABLE_NOT_ALLOWED');
    const page = await ctx.db.query(tableName).paginate({ numItems: 64, maximumBytesRead: 256_000, cursor });
    const patches: { id: string; digest: string }[] = [];
    let savedBytes = 0;
    for (const row of page.page) {
      if (typeof row.digest !== 'string') throw Error('CATALOG_DIGEST_INVALID');
      if (isCompactCatalogDigest(row.digest)) continue;
      // Hash the stored identity rather than derived fields added by validation.
      let legacy: any;
      try { legacy = JSON.parse(row.digest); } catch { throw Error('CATALOG_DIGEST_INVALID'); }
      if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy) !== (tableName === 'catalogImportBatches'))
        throw Error('CATALOG_DIGEST_INVALID');
      const digest = compactCatalogDigest(row.digest);
      const saving = new TextEncoder().encode(row.digest).length - digest.length;
      if (saving <= 0) continue;
      patches.push({ id: row._id, digest });
      savedBytes += saving;
    }
    if (!dryRun) for (let offset = 0; offset < patches.length; offset += 32)
      await Promise.all(patches.slice(offset, offset + 32).map(patch => ctx.db.patch(patch.id, { digest: patch.digest })));
    return { cursor: page.continueCursor, done: page.isDone, scanned: page.page.length, compacted: patches.length, savedBytes, dryRun };
  },
};
