import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import schema from '../functions/schema';
import { itemRecord } from '../functions/compat';
const modules = {
  './functions/purchaseEditing.ts': () => import('../functions/purchaseEditing'),
  './functions/operations.ts': () => import('../functions/operations'),
  './functions/auth.ts': () => import('../functions/auth'),
  './functions/transactions.ts': () => import('../functions/transactions'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const m = (name: string) => makeFunctionReference<'mutation'>(name);
async function setup() {
  const t = convexTest(schema, modules),
    id = await t.run((ctx) =>
      ctx.db.insert('accounts', {
        email: 'scan@example.invalid',
        passwordHash: 'test',
        sessionVersion: 0,
        createdAt: 1,
      }),
    );
  await t.mutation(m('auth:startSession'), {
    id,
    jti: 'scan',
    sessionVersion: 0,
    expiresAt: Date.now() + 60000,
    now: Date.now(),
  });
  const user = t.withIdentity({ subject: id, sv: 0, sessionJti: 'scan' });
  const sellerId = await user.mutation(m('transactions:saveContact'), {
    operationId: 'seller',
    kind: 'person',
    name: 'Seller',
  });
  return { t, user, sellerId };
}
const reference = (printedLanguage: string) => ({
  provider: 'cardcorpus',
  cardId: '001',
  setId: 'sv1',
  printedLanguage,
  catalogueVersion: '2026',
});
test('buyback and consignment persist both Chinese scripts and never expose them as legacy TCGdex IDs', async () => {
  const { t, user, sellerId } = await setup();
  const purchase = await user.mutation(m('operations:createPurchase'), {
    operationId: 'purchase',
    sellerId,
    occurredAt: 1000,
    reference: 'P',
    items: [
      {
        operationId: 'line',
        name: 'Test',
        language: 'zh',
        catalogueReference: reference('zh-Hans'),
        catalogueImageUrl: 'https://images.example.com/source.png',
        purchasePriceCents: 100,
        vatRegime: 'margin',
      },
    ],
  });
  const deposit = await user.mutation(m('operations:createConsignment'), {
    operationId: 'deposit',
    sellerId,
    occurredAt: 1000,
    reference: 'D',
    contractTerms: { version: '1', text: 'Terms' },
    items: [
      {
        operationId: 'deposit-line',
        name: 'Test',
        productType: 'card',
        language: 'zh',
        catalogueReference: reference('zh-Hant'),
        catalogueImageUrl: 'https://images.example.com/source.png',
        askingPriceCents: 100,
        commissionRateBps: 3000,
      },
    ],
  });
  for (const [id, language] of [
    [purchase.itemIds[0], 'zh-Hans'],
    [deposit.itemIds[0], 'zh-Hant'],
  ]) {
    const dto = await t.run(async (ctx) => itemRecord(ctx, (await ctx.db.get(id))!));
    assert.equal(dto.catalogueImageUrl, 'https://images.example.com/source.png');
    assert.equal(dto.language, 'zh');
    assert.equal(dto.catalogueReference?.provider, 'cardcorpus');
    assert.equal(dto.catalogueReference?.printedLanguage, language);
    assert.equal(dto.catalogueCardId, undefined);
    assert.equal(dto.catalogueSetId, undefined);
  }
});
test('backend refuses unsupported languages, contradictory business language and ambiguous provider IDs atomically', async () => {
  const { t, user, sellerId } = await setup();
  for (const [printedLanguage, language, extra] of [
    ['ko', 'zh', {}],
    ['zh-Hant', 'fr', {}],
    ['fr', 'fr', { catalogueCardId: 'tcgdex-id' }],
  ] as const) {
    await assert.rejects(() =>
      user.mutation(m('operations:createPurchase'), {
        operationId: printedLanguage + language,
        sellerId,
        occurredAt: 1000,
        reference: 'P',
        items: [
          {
            operationId: 'line',
            name: 'Test',
            language,
            catalogueReference: reference(printedLanguage),
            purchasePriceCents: 100,
            vatRegime: 'margin',
            ...extra,
          },
        ],
      }),
    );
  }
  assert.equal((await t.run((ctx) => ctx.db.query('products').collect())).length, 0);
});

test('canonical purchase correction retains CardCorpus identity and rejects changing its business language', async () => {
  const { t, user, sellerId } = await setup();
  const created = await user.mutation(m('operations:createPurchase'), {
    operationId: 'buy',
    sellerId,
    occurredAt: 1000,
    reference: 'P',
    items: [
      {
        operationId: 'line',
        name: 'Test',
        language: 'zh',
        catalogueReference: reference('zh-Hant'),
        catalogueImageUrl: 'https://images.example.com/source.png',
        purchasePriceCents: 100,
        vatRegime: 'margin',
      },
    ],
  });
  await user.mutation(m('operations:validatePurchase'), { purchaseId: created.purchaseId });
  const q = makeFunctionReference<'query'>('purchaseEditing:detail');
  const before = await user.query(q, { purchaseId: created.purchaseId });
  const line = {
    operationId: 'line-edit',
    itemId: created.itemIds[0],
    name: 'Updated',
    language: 'zh',
    marketValueCents: 100,
    discountPercent: 100,
  };
  await user.mutation(m('purchaseEditing:save'), {
    operationId: 'edit',
    purchaseId: created.purchaseId,
    expectedDigest: before.expectedDigest,
    removedIds: [],
    items: [line],
  });
  const after = await user.query(q, { purchaseId: created.purchaseId });
  assert.equal(after.items[0].catalogueReference?.provider, 'cardcorpus');
  assert.equal(after.items[0].catalogueReference?.printedLanguage, 'zh-Hant');
  assert.equal(after.items[0].catalogueCardId, undefined);
  await assert.rejects(
    () =>
      user.mutation(m('purchaseEditing:save'), {
        operationId: 'invalid',
        purchaseId: created.purchaseId,
        expectedDigest: after.expectedDigest,
        removedIds: [],
        items: [{ ...line, language: 'fr' }],
      }),
    /correspond pas/,
  );
});
