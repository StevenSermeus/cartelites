import { v } from 'convex/values';
import {
  isPublicId, labelCondition, labelPrice, labelStatus, newPublicId, tracksLabel, type LabelStatus,
} from '../../packages/domain/src/cardLabels';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation as baseInternalMutation, internalQuery, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { mutation } from './itemActivity';
import { itemRecord } from './readModels';
import { requireLiveSession } from './sessionGuard';

const maxJobEntries = 500;
const digest = (value: unknown) => JSON.stringify(value);
const publicImageTypes = ['image/jpeg', 'image/png', 'image/webp'];

type Sources = Map<string, Doc<'purchases'> | Doc<'consignments'> | null>;
async function source(ctx: QueryCtx, cache: Sources, id: Id<'purchases'> | Id<'consignments'>) {
  if (!cache.has(id)) cache.set(id, await ctx.db.get(id));
  return cache.get(id) ?? null;
}
/** Same eligibility as the seller stock: available, from an active purchase or a signed deposit. */
async function inStock(ctx: QueryCtx, item: Doc<'items'>, cache: Sources = new Map()) {
  if (item.status !== 'available' || item.removedPurchaseId) return false;
  if (item.consignmentId) {
    const deposit = await source(ctx, cache, item.consignmentId) as Doc<'consignments'> | null;
    return !!deposit && (deposit.flowVersion !== 2 || deposit.contractStatus === 'signed');
  }
  if (item.origin === 'supplier') return (item.quantity ?? 0) > 0;
  const purchase = item.purchaseId ? await source(ctx, cache, item.purchaseId) as Doc<'purchases'> | null : null;
  return purchase?.status === 'active';
}
async function labelledStock(ctx: QueryCtx) {
  const cache: Sources = new Map(), rows: Doc<'items'>[] = [];
  for await (const item of ctx.db.query('items').withIndex('by_status', q => q.eq('status', 'available')))
    if (tracksLabel(item) && await inStock(ctx, item, cache)) rows.push(item);
  return rows;
}
async function ensurePublicId(ctx: MutationCtx, item: Doc<'items'>) {
  if (item.publicId) return item.publicId;
  for (let attempt = 0; attempt < 8; attempt++) {
    const publicId = newPublicId();
    if (await ctx.db.query('items').withIndex('by_public_id', q => q.eq('publicId', publicId)).first()) continue;
    await ctx.db.patch(item._id, { publicId });
    return publicId;
  }
  throw new Error('PUBLIC_ID_UNAVAILABLE');
}
async function assignMissing(ctx: MutationCtx, limit: number) {
  const missing = await ctx.db.query('items').withIndex('by_public_id', q => q.eq('publicId', undefined)).take(limit + 1);
  for (const item of missing.slice(0, limit)) await ensurePublicId(ctx, item);
  return { assigned: Math.min(limit, missing.length), done: missing.length <= limit };
}

export const summary = query({ args: {}, handler: async (ctx) => {
  await requireLiveSession(ctx);
  const counts: Record<Exclude<LabelStatus, 'sold'>, number> = { toPrint: 0, toReprint: 0, upToDate: 0 };
  for (const item of await labelledStock(ctx)) {
    const status = labelStatus(item);
    if (status !== 'sold') counts[status]++;
  }
  return counts;
} });

/** Gives every existing copy its permanent public identifier, in bounded batches. */
export const assignPublicIds = mutation({ args: {}, handler: async (ctx) => {
  await requireLiveSession(ctx);
  return assignMissing(ctx, 200);
} });
export const backfillPublicIds = baseInternalMutation({ args: { limit: v.optional(v.number()) }, handler: (ctx, args) => assignMissing(ctx, Math.min(Math.max(1, args.limit ?? 500), 2000)) });

export const share = mutation({ args: { itemId: v.id('items') }, handler: async (ctx, { itemId }) => {
  await requireLiveSession(ctx);
  const item = await ctx.db.get(itemId);
  if (!item) throw new Error('ITEM_NOT_FOUND');
  return { publicId: await ensurePublicId(ctx, item) };
} });

/** Freezes the exact values that will be sent to the printer. Only a later confirmation records them. */
export const prepare = mutation({
  args: { operationId: v.string(), mode: v.union(v.literal('toPrint'), v.literal('toReprint'), v.literal('items')), itemIds: v.optional(v.array(v.id('items'))) },
  handler: async (ctx, args) => {
    const ownerId = await requireLiveSession(ctx);
    if (!args.operationId.trim() || args.operationId.length > 200) throw new Error('INVALID_OPERATION_KEY');
    const operationDigest = digest(args);
    const prior = await ctx.db.query('labelPrintJobs').withIndex('by_owner_operation', q => q.eq('ownerId', ownerId).eq('operationId', args.operationId)).unique();
    if (prior) {
      if (prior.operationDigest !== operationDigest) throw new Error('IDEMPOTENCY_KEY_REUSED');
      return { jobId: prior._id, entries: prior.entries, remaining: prior.remaining };
    }
    let selected: Doc<'items'>[];
    if (args.mode === 'items') {
      const ids = args.itemIds ?? [];
      if (!ids.length || ids.length > maxJobEntries || new Set(ids).size !== ids.length) throw new Error('INVALID_LABEL_SELECTION');
      const cache: Sources = new Map();
      selected = [];
      for (const id of ids) {
        const item = await ctx.db.get(id);
        if (!item || !tracksLabel(item) || !await inStock(ctx, item, cache)) throw new Error('ITEM_UNAVAILABLE');
        selected.push(item);
      }
    } else {
      if (args.itemIds) throw new Error('INVALID_LABEL_SELECTION');
      selected = (await labelledStock(ctx)).filter(item => labelStatus(item) === args.mode)
        .sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' }) || a._creationTime - b._creationTime);
    }
    const batch = selected.slice(0, maxJobEntries);
    const entries = [];
    for (const item of batch) entries.push({
      itemId: item._id, publicId: await ensurePublicId(ctx, item), name: item.name,
      ...(item.identifier ? { identifier: item.identifier } : {}),
      priceCents: labelPrice(item), condition: labelCondition(item),
    });
    const remaining = selected.length - batch.length;
    const jobId = await ctx.db.insert('labelPrintJobs', { ownerId, operationId: args.operationId, operationDigest, mode: args.mode, entries, remaining, createdAt: Date.now() });
    return { jobId, entries, remaining };
  },
});

/** Records only the labels the seller confirms as printed, with the values of the prepared job. */
export const confirm = mutation({
  args: { operationId: v.string(), jobId: v.id('labelPrintJobs'), itemIds: v.array(v.id('items')) },
  handler: async (ctx, args) => {
    await requireLiveSession(ctx);
    const operationDigest = digest(args);
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error('LABEL_JOB_NOT_FOUND');
    if (job.confirmOperationId) {
      if (job.confirmOperationId !== args.operationId || job.confirmDigest !== operationDigest) throw new Error('LABEL_JOB_CLOSED');
      return { recorded: job.confirmedItemIds?.length ?? 0 };
    }
    const entries = new Map(job.entries.map(entry => [entry.itemId, entry]));
    if (!args.operationId.trim() || !args.itemIds.length || new Set(args.itemIds).size !== args.itemIds.length || args.itemIds.some(id => !entries.has(id)))
      throw new Error('INVALID_LABEL_SELECTION');
    const now = Date.now();
    for (const id of args.itemIds) {
      const entry = entries.get(id), item = await ctx.db.get(id);
      // A label prepared later and already confirmed stays the reference for this copy.
      if (!entry || !item || (item.labelPreparedAt ?? 0) > job.createdAt) continue;
      await ctx.db.patch(id, { labelPrintedAt: now, labelPriceCents: entry.priceCents, labelCondition: entry.condition, labelPreparedAt: job.createdAt });
    }
    await ctx.db.patch(job._id, { confirmOperationId: args.operationId, confirmDigest: operationDigest, confirmedItemIds: args.itemIds, confirmedAt: now });
    return { recorded: args.itemIds.length };
  },
});

async function byPublicId(ctx: QueryCtx, publicId: string) {
  const id = publicId.trim().toLowerCase();
  if (!isPublicId(id)) return null;
  return ctx.db.query('items').withIndex('by_public_id', q => q.eq('publicId', id)).unique();
}
async function publicPhoto(ctx: QueryCtx, item: Doc<'items'>) {
  const photos = (await ctx.db.query('attachments').withIndex('by_item', q => q.eq('itemId', item._id)).collect())
    .filter(photo => !photo.purchaseId && !photo.supplierReceiptId && !photo.giftId && publicImageTypes.includes(photo.contentType));
  return photos.find(photo => photo._id === item.coverPhotoId) ?? photos[0] ?? null;
}

/** Public card page. Returns only public fields; never purchase, seller or internal notes. */
export const publicCard = query({ args: { publicId: v.string() }, handler: async (ctx, { publicId }) => {
  const item = await byPublicId(ctx, publicId);
  if (!item) return null;
  const availability = item.status === 'sold' ? 'sold' as const : await inStock(ctx, item) ? 'available' as const : 'unavailable' as const;
  return {
    publicId: item.publicId ?? publicId, name: item.name, productType: item.productType ?? 'card',
    series: item.series, identifier: item.identifier, language: item.language, description: item.description,
    condition: labelCondition(item), gradingCompany: item.gradingCompany, gradingGrade: item.gradingGrade,
    ...(item.priceVisible === false ? {} : { priceCents: item.askingPriceCents }),
    quantity: item.origin === 'supplier' ? Math.max(0, item.quantity ?? 0) : 1,
    availability, hasPhoto: !!await publicPhoto(ctx, item), catalogueImageUrl: item.catalogueImageUrl,
  };
} });

// Object keys are resolved only through the service-authenticated action.
export const publicCardPhotoObject = internalQuery({ args: { publicId: v.string() }, handler: async (ctx, { publicId }) => {
  const item = await byPublicId(ctx, publicId);
  const photo = item ? await publicPhoto(ctx, item) : null;
  return photo ? { objectKey: photo.objectKey, contentType: photo.contentType } : null;
} });

/** Caisse: resolves a scanned label to the current stock row, with its live price and availability. */
export const scan = query({ args: { publicId: v.string() }, handler: async (ctx, { publicId }) => {
  await requireLiveSession(ctx);
  const item = await byPublicId(ctx, publicId);
  if (!item) return null;
  return { item: await itemRecord(ctx, item), available: await inStock(ctx, item) };
} });
