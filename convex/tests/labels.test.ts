import { authenticated } from './helpers/session';
import assert from 'node:assert/strict';
import test from 'node:test';
import { convexTest } from 'convex-test';
import schema from '../functions/schema';
import { api, internal } from '../functions/_generated/api';
import { isPublicId } from '../../packages/domain/src/cardLabels';
import type { Id } from '../functions/_generated/dataModel';

const modules = {
  './functions/labels.ts': () => import('../functions/labels'),
  './functions/inventory.ts': () => import('../functions/inventory'),
  './functions/operations.ts': () => import('../functions/operations'),
  './functions/readModels.ts': () => import('../functions/readModels'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};

async function shop(names: string[], askingPriceCents = 1000) {
  const t = convexTest(schema, modules), user = await authenticated(t, 'seller');
  const sellerId = await user.mutation(api.operations.createSeller, { operationId: 'client', name: 'Client' });
  const purchase = await user.mutation(api.operations.createPurchase, {
    operationId: 'purchase', sellerId, occurredAt: 1, reference: 'R-1',
    items: names.map((name, index) => ({ operationId: `copy-${index}`, name, condition: 'NM' as const, purchasePriceCents: 100, askingPriceCents, vatRegime: 'margin' as const })),
  });
  await user.mutation(api.operations.validatePurchase, { purchaseId: purchase.purchaseId });
  return { t, user, ids: purchase.itemIds as Id<'items'>[] };
}
async function printAll(user: Awaited<ReturnType<typeof shop>>['user'], mode: 'toPrint' | 'toReprint', operationId: string) {
  const job = await user.mutation(api.labels.prepare, { operationId, mode });
  if (job.entries.length) await user.mutation(api.labels.confirm, { operationId: `${operationId}:confirm`, jobId: job.jobId, itemIds: job.entries.map(entry => entry.itemId) });
  return job;
}
const setPrice = (user: Awaited<ReturnType<typeof shop>>['user'], itemId: Id<'items'>, askingPriceCents: number) =>
  user.mutation(api.operations.updateAskingPrice, { itemId, askingPriceCents });

test('A unlabelled, B repriced, C up to date and D sold: each batch prints the right single copy', async () => {
  // Two copies share a name: they are still tracked separately.
  const { user, ids: [a, b, c, d] } = await shop(['Pikachu', 'Pikachu', 'Dracaufeu', 'Mewtwo']);
  const first = await user.mutation(api.labels.prepare, { operationId: 'first', mode: 'toPrint', itemIds: undefined });
  await user.mutation(api.labels.confirm, { operationId: 'first:ok', jobId: first.jobId, itemIds: [b, c, d] });
  assert.deepEqual(await user.query(api.labels.summary, {}), { toPrint: 1, toReprint: 0, upToDate: 3 });

  await setPrice(user, b, 1500);
  await setPrice(user, d, 1700);
  assert.deepEqual(await user.query(api.labels.summary, {}), { toPrint: 1, toReprint: 2, upToDate: 1 });
  await user.mutation(api.operations.createSales, { operationId: 'sell-d', occurredAt: 10, items: [{ itemId: d, salePriceCents: 1700 }] });
  assert.deepEqual(await user.query(api.labels.summary, {}), { toPrint: 1, toReprint: 1, upToDate: 1 });

  const printAllJob = await user.mutation(api.labels.prepare, { operationId: 'all', mode: 'toPrint' });
  assert.deepEqual(printAllJob.entries.map(entry => entry.itemId), [a]);
  const reprintJob = await user.mutation(api.labels.prepare, { operationId: 'changed', mode: 'toReprint' });
  assert.deepEqual(reprintJob.entries.map(entry => entry.itemId), [b]);
  assert.equal(reprintJob.entries[0].priceCents, 1500);

  const soldRows = await user.query(api.readModels.browse, { resource: 'stock', status: 'sold', label: 'sold' });
  assert.deepEqual(soldRows.items.map(row => row._id), [d]);
  await assert.rejects(() => user.mutation(api.labels.prepare, { operationId: 'single-d', mode: 'items', itemIds: [d] }), /ITEM_UNAVAILABLE/);
});

test('a condition change requires a reprint and statuses persist across reads', async () => {
  const { user, ids: [a] } = await shop(['Évoli']);
  await printAll(user, 'toPrint', 'p1');
  const read = () => user.query(api.readModels.browse, { resource: 'stock', label: 'upToDate' });
  assert.deepEqual((await read()).items.map(row => row._id), [a]);
  const item = (await user.query(api.readModels.record, { resource: 'stock', id: a }))!;
  await user.mutation(api.inventory.updateProduct, {
    itemId: a, name: String(item.name), description: '', series: '', identifier: '', askingPriceCents: 1000,
    hiddenFromCatalogue: false, condition: 'EX', gradingGrade: '', gradingCertificate: '',
  });
  // A fresh query is what a page reload performs.
  assert.equal((await read()).items.length, 0);
  assert.deepEqual((await user.query(api.readModels.browse, { resource: 'stock', label: 'toReprint' })).items.map(row => row._id), [a]);
  const job = await user.mutation(api.labels.prepare, { operationId: 'single', mode: 'items', itemIds: [a] });
  assert.equal(job.entries[0].condition, 'EX');
});

test('only confirmed labels are recorded, with the values actually sent to the printer', async () => {
  const { user, ids: [a, b] } = await shop(['Salamèche', 'Carapuce']);
  const job = await user.mutation(api.labels.prepare, { operationId: 'job', mode: 'toPrint' });
  // Price changes while the job is printing.
  await setPrice(user, a, 2500);
  await user.mutation(api.labels.confirm, { operationId: 'job:ok', jobId: job.jobId, itemIds: [a] });
  assert.deepEqual(await user.query(api.labels.summary, {}), { toPrint: 1, toReprint: 1, upToDate: 0 });
  const record = await user.query(api.readModels.record, { resource: 'stock', id: a });
  assert.equal(record?.labelPriceCents, 1000);
  // Replays are idempotent, a different confirmation of the same job is refused.
  assert.deepEqual(await user.mutation(api.labels.confirm, { operationId: 'job:ok', jobId: job.jobId, itemIds: [a] }), { recorded: 1 });
  await assert.rejects(() => user.mutation(api.labels.confirm, { operationId: 'other', jobId: job.jobId, itemIds: [b] }), /LABEL_JOB_CLOSED/);
  // A cancelled job leaves its cards to process.
  const cancelled = await user.mutation(api.labels.prepare, { operationId: 'cancelled', mode: 'toPrint' });
  assert.deepEqual(cancelled.entries.map(entry => entry.itemId), [b]);
  assert.deepEqual(await user.query(api.labels.summary, {}), { toPrint: 1, toReprint: 1, upToDate: 0 });
  await assert.rejects(() => user.mutation(api.labels.confirm, { operationId: 'x', jobId: cancelled.jobId, itemIds: [a] }), /INVALID_LABEL_SELECTION/);
});

test('an older job confirmed late does not overwrite a newer label', async () => {
  const { user, ids: [a] } = await shop(['Bulbizarre']);
  const older = await user.mutation(api.labels.prepare, { operationId: 'older', mode: 'items', itemIds: [a] });
  await setPrice(user, a, 1200);
  const newer = await user.mutation(api.labels.prepare, { operationId: 'newer', mode: 'items', itemIds: [a] });
  await user.mutation(api.labels.confirm, { operationId: 'newer:ok', jobId: newer.jobId, itemIds: [a] });
  await user.mutation(api.labels.confirm, { operationId: 'older:ok', jobId: older.jobId, itemIds: [a] });
  assert.deepEqual(await user.query(api.labels.summary, {}), { toPrint: 0, toReprint: 0, upToDate: 1 });
});

test('public card page follows the live price and shows sold copies; caisse scan resolves the same copy', async () => {
  const { t, user, ids: [a, b] } = await shop(['Pikachu', 'Pikachu']);
  const { publicId } = await user.mutation(api.labels.share, { itemId: a });
  assert.ok(isPublicId(publicId));
  assert.deepEqual(await user.mutation(api.labels.share, { itemId: a }), { publicId });
  const other = await user.mutation(api.labels.share, { itemId: b });
  assert.notEqual(other.publicId, publicId);

  const card = await t.query(api.labels.publicCard, { publicId });
  assert.equal(card?.priceCents, 1000);
  assert.equal(card?.availability, 'available');
  assert.equal(card?.condition, 'NM');
  for (const key of ['purchasePriceCents', 'sellerName', 'privateNotes', 'ownerId']) assert.equal(key in (card ?? {}), false);

  await setPrice(user, a, 1999);
  assert.equal((await t.query(api.labels.publicCard, { publicId: publicId.toUpperCase() }))?.priceCents, 1999);
  const scanned = await user.query(api.labels.scan, { publicId });
  assert.equal(scanned?.item._id, a);
  assert.equal(scanned?.item.askingPriceCents, 1999);
  assert.equal(scanned?.available, true);

  await user.mutation(api.operations.createSales, { operationId: 'sale', occurredAt: 10, items: [{ itemId: a, salePriceCents: 1999 }] });
  assert.equal((await t.query(api.labels.publicCard, { publicId }))?.availability, 'sold');
  assert.equal((await user.query(api.labels.scan, { publicId }))?.available, false);
  assert.equal(await t.query(api.labels.publicCard, { publicId: 'zzzzzzzz' }), null);
  assert.equal(await t.query(api.labels.publicCard, { publicId: '../admin' }), null);
  await assert.rejects(() => t.query(api.labels.scan, { publicId }), /UNAUTHENTICATED/);
});

test('existing stock receives permanent identifiers in batches', async () => {
  const { t, user, ids } = await shop(['Un', 'Deux', 'Trois']);
  assert.deepEqual(await user.mutation(api.labels.assignPublicIds, {}), { assigned: 3, done: true });
  const assigned = await t.run(async ctx => Promise.all(ids.map(async id => (await ctx.db.get(id))?.publicId)));
  assert.equal(new Set(assigned).size, 3);
  assert.deepEqual(await t.mutation(internal.labels.backfillPublicIds, {}), { assigned: 0, done: true });
  const again = await t.run(async ctx => Promise.all(ids.map(async id => (await ctx.db.get(id))?.publicId)));
  assert.deepEqual(again, assigned);
});
