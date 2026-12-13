import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import legacySchema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
import { authenticated } from './helpers/session';
const q = makeFunctionReference<'query'>('cashbook:day');
const m = (name: string) => makeFunctionReference<'mutation'>(name);
const day = '2026-03-29'; // DST transition in the configured shop timezone.
const occurredAt = Date.parse('2026-03-29T10:00:00Z');
const modules = {
  './functions/cashbook.ts': () => import('../functions/cashbook'),
  './functions/operations.ts': () => import('../functions/operations'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const canonicalModules = {
  './functions/cashbook.ts': () => import('../rebuild/functions/cashbook'),
  './functions/operations.ts': () => import('../rebuild/functions/operations'),
  './functions/transactions.ts': () => import('../rebuild/functions/transactions'),
  './functions/auth.ts': () => import('../rebuild/functions/auth'),
  './functions/_generated/server.js': () => import('../rebuild/functions/_generated/server.js'),
};
for (const canonical of [false, true]) {
  const label = canonical ? 'canonical' : 'legacy';
  async function setup() {
    const t: any = convexTest(
      canonical ? canonicalSchema : legacySchema,
      canonical ? canonicalModules : modules,
    );
    let user: any, accountId: string;
    if (canonical) {
      accountId = await t.run((ctx: any) =>
        ctx.db.insert('accounts', {
          email: 'cashbook@test.invalid',
          passwordHash: 'test',
          sessionVersion: 0,
          createdAt: 1,
        }),
      );
      await t.mutation(m('auth:startSession'), {
        id: accountId,
        jti: 'cashbook-session',
        sessionVersion: 0,
        expiresAt: Date.now() + 3600000,
        now: Date.now(),
      });
      user = t.withIdentity({ subject: accountId, sv: 0, sessionJti: 'cashbook-session' });
    } else {
      user = await authenticated(t);
      accountId = user.accountId;
    }
    const sellerId = await user.mutation(m('operations:createSeller'), {
      operationId: 'seller',
      name: 'Cashbook client',
    });
    const purchase = await user.mutation(m('operations:createPurchase'), {
      operationId: 'purchase',
      sellerId,
      occurredAt,
      reference: 'R-1',
      items: Array.from({ length: 5 }, (_, i) => ({
        operationId: `item-${i}`,
        name: `Card ${i}`,
        purchasePriceCents: 1000,
        vatRegime: 'margin',
      })),
    });
    await user.mutation(m('operations:validatePurchase'), { purchaseId: purchase.purchaseId });
    return { t, user, accountId, sellerId, ...purchase };
  }
  test(`${label} denomination counts are persisted, checked and compatible with older clients`, async () => {
    const { user } = await setup();
    const cashCount = [
      { denominationCents: 5000, quantity: 14 },
      { denominationCents: 20, quantity: 1 },
    ];
    const args = {
      day,
      openingCents: 70000,
      addedCents: 0,
      removedCents: 0,
      countedCents: 70020,
      cashCount,
      revision: 0,
    };
    await user.mutation(m('cashbook:saveDay'), args);
    assert.deepEqual((await user.query(q, { day })).settings.cashCount, cashCount);
    await assert.rejects(
      user.mutation(m('cashbook:saveDay'), { ...args, revision: 1, countedCents: 70021 }),
      /COUNT_MISMATCH/,
    );
    await assert.rejects(
      user.mutation(m('cashbook:saveDay'), {
        ...args,
        revision: 1,
        cashCount: [{ denominationCents: 3, quantity: 1 }],
      }),
      /INVALID_CASH_COUNT/,
    );
    const { cashCount: _, ...oldClient } = args;
    await user.mutation(m('cashbook:saveDay'), { ...oldClient, revision: 1 });
    assert.deepEqual((await user.query(q, { day })).settings.cashCount, cashCount);
    await user.mutation(m('cashbook:saveDay'), { ...oldClient, countedCents: 1, revision: 2 });
    assert.equal((await user.query(q, { day })).settings.cashCount, null);
    await user.mutation(m('cashbook:saveDay'), {
      ...args,
      cashCount: [],
      countedCents: 0,
      revision: 3,
    });
    assert.deepEqual((await user.query(q, { day })).settings.cashCount, []);
    await user.mutation(m('cashbook:saveDay'), {
      ...args,
      cashCount: null,
      countedCents: null,
      revision: 4,
    });
    assert.equal((await user.query(q, { day })).settings.cashCount, null);
  });
  test(`${label} purchase creation saves payment atomically and replay never duplicates it`, async () => {
    const { t, user, sellerId } = await setup();
    const args = {
      operationId: 'paid-purchase',
      sellerId,
      occurredAt,
      reference: 'Paid',
      payment: { day, cashCents: 2340, bankCents: 70000 },
      items: [
        { operationId: 'paid-item', name: 'Card', purchasePriceCents: 72340, vatRegime: 'margin' },
      ],
    };
    const result = await user.mutation(m('operations:createPurchase'), args);
    assert.deepEqual(await user.mutation(m('operations:createPurchase'), args), result);
    const payments = await t.run((ctx: any) => ctx.db.query('purchaseSettlements').collect());
    assert.equal(payments.length, 1);
    assert.equal(payments[0].purchaseId, result.purchaseId);
    assert.equal((await user.query(q, { day })).purchasesCashCents, 0);
    await user.mutation(m('operations:validatePurchase'), { purchaseId: result.purchaseId });
    const totals = await user.query(q, { day });
    assert.equal(totals.purchasesCashCents, 2340);
    assert.equal(totals.purchasesBankCents, 70000);
    const before = await t.run((ctx: any) => ctx.db.query('purchases').collect());
    await assert.rejects(
      user.mutation(m('operations:createPurchase'), {
        ...args,
        operationId: 'invalid-payment',
        payment: { ...args.payment, cashCents: 1 },
      }),
      /INVALID_PURCHASE_PAYMENT/,
    );
    assert.deepEqual(await t.run((ctx: any) => ctx.db.query('purchases').collect()), before);
    assert.equal(
      (await t.run((ctx: any) => ctx.db.query('purchaseSettlements').collect())).length,
      1,
    );
  });
  test(`${label} cashbook uses receipt dates, mixed payments, opening float and adjustments`, async () => {
    const { t, user, purchaseId, itemIds } = await setup();
    const original = await user.query(q, { day });
    assert.equal(original.expectedCashCents, null);
    assert.equal(original.incompletePurchases, 1);
    const purchasePayment = {
      purchaseId,
      day,
      cashCents: 2000,
      bankCents: 3000,
      expectedTotalCents: 5000,
      revision: 0,
    };
    await user.mutation(m('cashbook:savePurchase'), purchasePayment);
    // Receipt at the last millisecond of this 23-hour shop day.
    await user.mutation(m('operations:createSale'), {
      operationId: 'sale',
      itemId: itemIds[0],
      occurredAt,
      salePriceCents: 10000,
      paymentStatus: 'received',
      payment: {
        cashCents: 7000,
        transferCents: 3000,
        receivedAt: Date.parse('2026-03-29T21:59:59.999Z'),
      },
    });
    await user.mutation(m('operations:createSale'), {
      operationId: 'tomorrow',
      itemId: itemIds[1],
      occurredAt,
      salePriceCents: 2000,
      paymentStatus: 'received',
      payment: {
        cashCents: 2000,
        transferCents: 0,
        receivedAt: Date.parse('2026-03-29T22:00:00Z'),
      },
    });
    await user.mutation(m('operations:createSale'), {
      operationId: 'pending',
      itemId: itemIds[2],
      occurredAt,
      salePriceCents: 2000,
      paymentStatus: 'pending',
    });
    const unknownId = await user.mutation(m('operations:createSale'), {
      operationId: 'unknown',
      itemId: itemIds[3],
      occurredAt,
      salePriceCents: 2000,
    });
    if (canonical)
      await t.run(async (ctx: any) => {
        const line = await ctx.db
          .query('saleLines')
          .withIndex('by_sale', (q: any) => q.eq('saleId', unknownId))
          .first();
        await ctx.db.patch(line._id, { paymentStatus: 'unknown' });
      });
    const settings = {
      day,
      openingCents: 10000,
      addedCents: 500,
      removedCents: 1000,
      countedCents: 14400,
      revision: 0,
    };
    await user.mutation(m('cashbook:saveDay'), settings);
    const result = await user.query(q, { day });
    assert.equal(result.salesCashCents, 7000);
    assert.equal(result.salesBankCents, 3000);
    assert.equal(result.purchasesCashCents, 2000);
    assert.equal(result.purchasesBankCents, 3000);
    assert.equal(result.cashNetCents, 5000);
    assert.equal(result.bankNetCents, 0);
    assert.equal(result.expectedCashCents, 14500);
    assert.equal(result.differenceCents, -100);
    assert.equal(result.unknownSales, 1);
    assert.equal(result.pendingSales, 1);
    assert.equal((await user.query(q, { day: '2026-03-30' })).salesCashCents, 2000);
    await assert.rejects(user.mutation(m('cashbook:saveDay'), settings), /CASHBOOK_CONFLICT/);
    await assert.rejects(
      user.mutation(m('cashbook:savePurchase'), purchasePayment),
      /CASHBOOK_CONFLICT/,
    );
    await user.mutation(m('cashbook:savePurchase'), {
      ...purchasePayment,
      revision: 1,
      cashCents: 0,
      bankCents: 5000,
      day: '2026-03-30',
    });
    assert.equal((await user.query(q, { day })).purchasesCashCents, 0);
    assert.equal((await user.query(q, { day: '2026-03-30' })).purchasesBankCents, 5000);
  });
  test(`${label} cashbook excludes cancellations, detects edited costs and rejects invalid writes`, async () => {
    const { t, user, purchaseId, itemIds, accountId } = await setup();
    const payment = {
      purchaseId,
      day,
      cashCents: 5000,
      bankCents: 0,
      expectedTotalCents: 5000,
      revision: 0,
    };
    await assert.rejects(t.query(q, { day }), /UNAUTHENTICATED/);
    await assert.rejects(
      t
        .withIdentity({
          subject: accountId,
          sv: 0,
          sessionJti: canonical ? 'cashbook-session' : user.sessionJti,
          scope: 'realtime:read',
        })
        .mutation(m('cashbook:savePurchase'), payment),
      /READ_ONLY_TOKEN/,
    );
    await assert.rejects(user.query(q, { day: '2026-02-30' }), /INVALID_DAY/);
    await assert.rejects(
      user.mutation(m('cashbook:savePurchase'), { ...payment, cashCents: -1 }),
      /INVALID_AMOUNT/,
    );
    await assert.rejects(
      user.mutation(m('cashbook:savePurchase'), { ...payment, cashCents: 4999 }),
      /TOTAL_MISMATCH/,
    );
    await user.mutation(m('cashbook:savePurchase'), payment);
    const saleId = await user.mutation(m('operations:createSale'), {
      operationId: 'cancel-me',
      itemId: itemIds[0],
      occurredAt,
      salePriceCents: 2000,
      paymentStatus: 'received',
      payment: { cashCents: 2000, transferCents: 0, receivedAt: occurredAt },
    });
    await user.mutation(m('operations:cancelSale'), { operationId: 'cancel', saleId });
    assert.equal((await user.query(q, { day })).salesCashCents, 0);
    await t.run(async (ctx: any) => {
      if (canonical) {
        const line = await ctx.db
          .query('purchaseLines')
          .withIndex('by_purchase', (q: any) => q.eq('purchaseId', purchaseId))
          .first();
        await ctx.db.patch(line._id, { costCents: 2000 });
      } else await ctx.db.patch(itemIds[0], { purchasePriceCents: 2000 });
    });
    const changed = await user.query(q, { day });
    assert.equal(changed.purchases[0].needsReview, true);
    assert.equal(changed.purchasesCashCents, 5000);
    await assert.rejects(
      user.mutation(m('cashbook:savePurchase'), { ...payment, revision: 1 }),
      /PURCHASE_CHANGED/,
    );
    await t.run((ctx: any) => ctx.db.patch(purchaseId, { status: 'cancelled' }));
    assert.equal((await user.query(q, { day })).purchasesCashCents, 0);
    await assert.rejects(
      user.mutation(m('cashbook:savePurchase'), { ...payment, revision: 1 }),
      /PURCHASE_NOT_ACTIVE/,
    );
  });
}
