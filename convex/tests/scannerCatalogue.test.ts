import { authenticated } from './helpers/session';
import assert from 'node:assert/strict';
import test from 'node:test';
import { convexTest } from 'convex-test';
import schema from '../functions/schema';
import { api } from '../functions/_generated/api';
import { correctionDraft, correctionLine } from '../../packages/domain/src/purchaseCorrection';
const modules = {
  './functions/operations.ts': () => import('../functions/operations'),
  './functions/purchaseEditing.ts': () => import('../functions/purchaseEditing'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const reference = {
  provider: 'cardcorpus' as const,
  cardId: '001',
  setId: 'set',
  printedLanguage: 'zh-Hant',
  catalogueVersion: '2026',
};
test('legacy backend persists scanner provider/script through purchase creation and correction', async () => {
  const t = convexTest(schema, modules),
    user = await authenticated(t, 'scanner');
  const sellerId = await user.mutation(api.operations.createSeller, {
    operationId: 'seller',
    name: 'Seller',
  });
  const created = await user.mutation(api.operations.createPurchase, {
    operationId: 'buy',
    sellerId,
    occurredAt: 1000,
    reference: 'P',
    items: [
      {
        operationId: 'line',
        name: 'Test',
        language: 'zh',
        catalogueReference: reference,
        marketValueCents: 1000,
        discountPercent: 100,
        purchasePriceCents: 1000,
        vatRegime: 'margin',
      },
    ],
  });
  await user.mutation(api.operations.validatePurchase, { purchaseId: created.purchaseId });
  const before = await user.query(api.purchaseEditing.detail, { purchaseId: created.purchaseId });
  const line = correctionLine(correctionDraft(before.items[0], () => 'correction-line'));
  assert.deepEqual(line.catalogueReference, reference);
  await user.mutation(api.purchaseEditing.save, {
    operationId: 'edit',
    purchaseId: created.purchaseId,
    expectedDigest: before.expectedDigest,
    removedIds: [],
    items: [{ ...line, itemId: created.itemIds[0], name: 'Updated' }],
  });
  const stored = await t.run((ctx) => ctx.db.get(created.itemIds[0]));
  assert.deepEqual(stored?.catalogueReference, reference);
  assert.equal(stored?.catalogueCardId, undefined);
  assert.equal(stored?.name, 'Updated');
  const after = await user.query(api.purchaseEditing.detail, { purchaseId: created.purchaseId });
  await assert.rejects(
    () =>
      user.mutation(api.purchaseEditing.save, {
        operationId: 'invalid',
        purchaseId: created.purchaseId,
        expectedDigest: after.expectedDigest,
        removedIds: [],
        items: [
          { ...line, catalogueReference: undefined, itemId: created.itemIds[0], language: 'fr' },
        ],
      }),
    /correspond pas/,
  );
});
test('legacy backend persists consignment and rejects mismatched scanner languages', async () => {
  const t = convexTest(schema, modules),
    user = await authenticated(t, 'scanner');
  const sellerId = await user.mutation(api.operations.createSeller, {
    operationId: 'seller',
    name: 'Seller',
  });
  const item = {
    operationId: 'line',
    name: 'Test',
    productType: 'card' as const,
    language: 'zh' as const,
    catalogueReference: { ...reference, printedLanguage: 'zh-Hans' },
    catalogueImageUrl: 'https://images.example.com/source.png',
    askingPriceCents: 1000,
    commissionRateBps: 3000,
  };
  const created = await user.mutation(api.operations.createConsignment, {
    operationId: 'dep',
    sellerId,
    occurredAt: 1000,
    reference: 'D',
    items: [item],
  });
  assert.equal(
    (await t.run((ctx) => ctx.db.get(created.itemIds[0])))?.catalogueReference?.printedLanguage,
    'zh-Hans',
  );
  assert.equal(
    (await t.run((ctx) => ctx.db.get(created.itemIds[0])))?.catalogueImageUrl,
    item.catalogueImageUrl,
  );
  await assert.rejects(
    () =>
      user.mutation(api.operations.createConsignment, {
        operationId: 'bad',
        sellerId,
        occurredAt: 1000,
        reference: 'D',
        items: [{ ...item, catalogueReference: { ...reference, printedLanguage: 'ko' } }],
      }),
    /correspond pas/,
  );
});
