import { internal } from '../functions/_generated/api';
import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import schema from '../functions/schema';
import { authenticated } from './helpers/session';
const modules = {
  './functions/signedReceipts.ts': () => import('../functions/signedReceipts'),
  './functions/exchanges.ts': () => import('../functions/exchanges'),
  './functions/cashbook.ts': () => import('../functions/cashbook'),
  './functions/operations.ts': () => import('../functions/operations'),
  './functions/inventory.ts': () => import('../functions/inventory'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const m = (name: string) => makeFunctionReference<'mutation'>(name);
const q = (name: string) => makeFunctionReference<'query'>(name);
const time = Date.parse('2026-12-13T12:00:00Z');
async function setup() {
  const t = convexTest(schema, modules),
    user = await authenticated(t, 'exchange-owner');
  const sellerId = await user.mutation(m('operations:createSeller'), {
    operationId: 'client',
    name: 'Entreprise test',
    vatNumber: 'be1234567890',
  });
  const received = await user.mutation(m('inventory:receive'), {
    operationId: 'receipt',
    supplier: 'QA',
    reference: 'R',
    occurredAt: time - 1000,
    lines: [
      {
        product: {
          name: 'Carte donnée',
          productType: 'card',
          askingPriceCents: 1500,
          taxRateBps: 0,
        },
        quantity: 1,
        unitCostCents: 1000,
      },
    ],
  });
  const itemId = received.itemIds[0];
  const input = {
    representative: { name: 'Jean Dupont', capacity: 'Gérant' },
    operationId: 'trade-1',
    sellerId,
    occurredAt: time,
    outgoing: [{ itemId, name: 'Carte donnée', quantity: 1, valueCents: 1300 }],
    incoming: [{ name: 'Carte reçue', quantity: 1, valueCents: 1300, askingPriceCents: 1800 }],
    direction: 'none',
    cashCents: 0,
    bankCents: 0,
  };
  return { t, user, sellerId, itemId, input };
}
test('atomic exchange carries real cost, immutable customer identity and activity through resale', async () => {
  const { t, user, itemId, input, sellerId } = await setup();
  const id = await user.mutation(m('exchanges:create'), input);
  assert.equal(await user.mutation(m('exchanges:create'), input), id);
  await assert.rejects(
    () => user.mutation(m('exchanges:create'), { ...input, bankCents: 1 }),
    /IDEMPOTENCY/,
  );
  const exchange = await user.query(q('exchanges:get'), { id });
  assert.equal(exchange.client.vatNumber, 'BE1234567890');
  assert.equal(exchange.outgoingCostCents, 1000);
  assert.equal(exchange.incoming[0].costCents, 1000);
  const receivedId = exchange.incoming[0].itemId;
  assert.equal((await t.run((ctx) => ctx.db.get(itemId)))!.status, 'sold');
  assert.equal((await t.run((ctx) => ctx.db.get(receivedId)))!.askingPriceCents, 1800);
  await user.mutation(m('operations:updateSeller'), {
    sellerId,
    name: 'Autre nom',
    vatNumber: 'BE999',
  });
  assert.equal((await user.query(q('exchanges:get'), { id })).client.name, 'Entreprise test');
  const effects = await t.run((ctx) => ctx.db.query('itemActivity').collect());
  assert.equal(effects.filter((e) => e.kind === 'exchange-in').length, 1);
  assert.equal(effects.filter((e) => e.kind === 'exchange-out').length, 1);
  assert.equal((await t.run((ctx) => ctx.db.query('purchases').collect())).length, 0);
  assert.equal((await t.run((ctx) => ctx.db.query('sales').collect())).length, 0);
  const sale = await user.mutation(m('operations:createSale'), {
    operationId: 'sale',
    itemId: receivedId,
    occurredAt: time + 1000,
    salePriceCents: 1800,
  });
  const saleRow = await t.run((ctx) => ctx.db.get(sale.id ?? sale));
  assert.equal(saleRow!.costCents, 1000);
  assert.equal(saleRow!.salePriceCents - saleRow!.costCents, 800);
});
test('mixed complements appear in the cashbook without fictitious sale or purchase totals', async () => {
  const { user, input } = await setup();
  const id = await user.mutation(m('exchanges:create'), {
    ...input,
    direction: 'received',
    cashCents: 100,
    bankCents: 200,
    incoming: [{ name: 'Carte reçue', quantity: 1, valueCents: 1000 }],
  });
  const e = await user.query(q('exchanges:get'), { id });
  assert.equal(e.transferredCostCents, 700);
  const day = await user.query(q('cashbook:day'), { day: '2026-12-13' });
  assert.equal(day.exchangesCashReceivedCents, 100);
  assert.equal(day.exchangesBankReceivedCents, 200);
  assert.equal(day.cashNetCents, 100);
  assert.equal(day.bankNetCents, 200);
  assert.equal(day.salesCashCents, 0);
  assert.equal(day.purchasesCashCents, 0);
});
test('successive trades preserve cost lineage and cents across received lots', async () => {
  const { user, input } = await setup();
  const id = await user.mutation(m('exchanges:create'), input);
  const first = await user.query(q('exchanges:get'), { id });
  const id2 = await user.mutation(m('exchanges:create'), {
    ...input,
    operationId: 'trade-2',
    occurredAt: time + 1,
    outgoing: [
      { name: 'ignored snapshot', itemId: first.incoming[0].itemId, quantity: 1, valueCents: 1500 },
    ],
    incoming: [
      { name: 'A', quantity: 2, valueCents: 500 },
      { name: 'B', quantity: 1, valueCents: 1000 },
    ],
  });
  const second = await user.query(q('exchanges:get'), { id: id2 });
  assert.equal(second.outgoing[0].sourceExchangeId, id);
  assert.deepEqual(
    second.incoming.map((l) => l.costCents),
    [333, 667],
  );
});
test('unavailable articles and invalid balances roll back all changes', async () => {
  const { t, user, itemId, input } = await setup();
  await assert.rejects(
    () =>
      user.mutation(m('exchanges:create'), {
        ...input,
        incoming: [{ name: 'Wrong', quantity: 1, valueCents: 1 }],
      }),
    /équilibrées/,
  );
  await assert.rejects(
    () =>
      user.mutation(m('exchanges:create'), {
        ...input,
        outgoing: [{ ...input.outgoing[0], quantity: 2 }],
      }),
    /Quantité/,
  );
  assert.equal((await t.run((ctx) => ctx.db.get(itemId)))!.status, 'available');
  assert.equal((await t.run((ctx) => ctx.db.query('exchanges').collect())).length, 0);
  await user.mutation(m('exchanges:create'), input);
  await assert.rejects(
    () => user.mutation(m('exchanges:create'), { ...input, operationId: 'duplicate-trade' }),
    /indisponible/,
  );
  assert.equal((await t.run((ctx) => ctx.db.query('exchanges').collect())).length, 1);
});
test('live authentication remains required', async () => {
  const { t, input } = await setup();
  await assert.rejects(() => t.mutation(m('exchanges:create'), input));
});

test('paid complement, partial FIFO quantities and excess received cash keep exact costs', async () => {
  const { t, user, input } = await setup();
  const id = await user.mutation(m('exchanges:create'), {
    ...input,
    direction: 'paid',
    cashCents: 200,
    bankCents: 300,
    incoming: [{ name: 'Lot reçu', quantity: 3, valueCents: 1800 }],
  });
  const first = await user.query(q('exchanges:get'), { id });
  assert.equal(first.incoming[0].costCents, 1500);
  const id2 = await user.mutation(m('exchanges:create'), {
    ...input,
    operationId: 'partial',
    occurredAt: time + 1,
    outgoing: [
      { name: 'Lot reçu', itemId: first.incoming[0].itemId, quantity: 1, valueCents: 900 },
    ],
    incoming: [{ name: 'New', quantity: 1, valueCents: 100 }],
    direction: 'received',
    cashCents: 300,
    bankCents: 500,
  });
  const second = await user.query(q('exchanges:get'), { id: id2 });
  assert.equal(second.outgoingCostCents, 500);
  assert.equal(second.transferredCostCents, 0);
  assert.equal(second.realizedGainCents, 300);
  const lot = await t.run((ctx) =>
    ctx.db
      .query('stockLots')
      .withIndex('by_item', (q) => q.eq('itemId', first.incoming[0].itemId))
      .unique(),
  );
  assert.equal(lot!.remaining, 2);
  assert.equal(lot!.remainingCostCents, 1000);
  const day = await user.query(q('cashbook:day'), { day: '2026-12-13' });
  assert.equal(day.exchangesCashPaidCents, 200);
  assert.equal(day.exchangesBankPaidCents, 300);
  assert.equal(day.cashNetCents, 100);
  assert.equal(day.bankNetCents, 200);
});
test('unknown purchase cost or missing client cannot silently produce a zero-cost trade', async () => {
  const { t, user, input } = await setup();
  const purchaseId = await t.run((ctx) =>
    ctx.db.insert('purchases', {
      ownerId: user.accountId,
      operationId: 'p',
      operationDigest: 'p',
      sellerId: input.sellerId,
      occurredAt: time - 2000,
      reference: 'P',
      status: 'active',
      createdAt: time - 2000,
    }),
  );
  const itemId = await t.run((ctx) =>
    ctx.db.insert('items', {
      ownerId: user.accountId,
      operationId: 'i',
      purchaseId,
      origin: 'purchase',
      name: 'Unknown cost',
      purchaseOccurredAt: time - 1000,
      vatRegime: 'margin',
      status: 'available',
      createdAt: time - 1000,
    }),
  );
  await assert.rejects(
    () =>
      user.mutation(m('exchanges:create'), {
        ...input,
        outgoing: [{ ...input.outgoing[0], itemId }],
      }),
    /coût de revient/,
  );
  assert.equal((await t.run((ctx) => ctx.db.get(itemId)))!.status, 'available');
  await t.run((ctx) => ctx.db.delete(input.sellerId));
  await assert.rejects(() => user.mutation(m('exchanges:create'), input), /Client obligatoire/);
  assert.equal((await t.run((ctx) => ctx.db.query('exchanges').collect())).length, 0);
});

const signature = [
  [
    [0.1, 0.8],
    [0.2, 0.3],
    [0.3, 0.6],
    [0.5, 0.2],
    [0.8, 0.7],
  ],
];
async function signingFixture() {
  const value = await setup();
  const { t, user, input } = value;
  await t.run((ctx) =>
    ctx.db.patch(user.accountId, {
      signatory: { firstName: 'Alice', lastName: 'Martin', capacity: 'Gérante' },
    }),
  );
  const id = await user.mutation(m('exchanges:create'), input);
  const prepare = () =>
    t.mutation(internal.signedReceipts.prepare, {
      ownerId: user.accountId,
      kind: 'exchange',
      targetId: id,
      identity: {},
    });
  return { ...value, id, prepare };
}
test('enterprise representative is required; individuals do not need a company representative', async () => {
  const { t, user, input } = await setup();
  const { representative, ...without } = input;
  await assert.rejects(() => user.mutation(m('exchanges:create'), without), /représentant/);
  assert.equal((await t.run((ctx) => ctx.db.query('exchanges').collect())).length, 0);
  await user.mutation(m('operations:updateSeller'), {
    sellerId: input.sellerId,
    name: 'Particulier',
  });
  assert.ok(await user.mutation(m('exchanges:create'), without));
});
test('exchange signatures bind the representative and private costs are excluded from the signed snapshot', async () => {
  const { t, user, id, prepare } = await signingFixture();
  const draft = await prepare();
  assert.equal(draft.snapshot.representative.name, 'Jean Dupont');
  assert.equal(draft.snapshot.client.vatNumber, 'BE1234567890');
  assert.equal('costCents' in draft.snapshot.incoming[0], false);
  assert.equal('askingPriceCents' in draft.snapshot.incoming[0], false);
  await user.mutation(m('exchanges:updateRepresentative'), {
    id,
    representative: { name: 'Marie Dupont', capacity: 'Mandataire' },
  });
  const sign = {
    ownerId: user.accountId,
    id: draft.id,
    company: signature,
    client: signature,
    accepted: true as const,
  };
  await assert.rejects(() => t.mutation(internal.signedReceipts.sign, sign), /RECEIPT_CHANGED/);
  const current = await prepare(),
    other = await prepare();
  await assert.rejects(
    () => t.mutation(internal.signedReceipts.sign, { ...sign, id: current.id, client: [] }),
    /INVALID_SIGNATURE/,
  );
  const signed = await t.mutation(internal.signedReceipts.sign, { ...sign, id: current.id });
  assert.equal(signed.snapshot.representative.name, 'Marie Dupont');
  assert.equal((await user.query(q('exchanges:get'), { id })).signedReceiptId, current.id);
  assert.equal(
    (await t.mutation(internal.signedReceipts.sign, { ...sign, id: current.id })).signedAt,
    signed.signedAt,
  );
  await assert.rejects(
    () => t.mutation(internal.signedReceipts.sign, { ...sign, id: other.id }),
    /ALREADY_SIGNED/,
  );
  await assert.rejects(
    () =>
      user.mutation(m('exchanges:updateRepresentative'), {
        id,
        representative: { name: 'Changed', capacity: 'Employee' },
      }),
    /signé/,
  );
  await t.mutation(internal.signedReceipts.archive, {
    id: current.id,
    objectKey: 'signed.pdf',
    sha256: 'sha',
    filename: 'echange.pdf',
  });
  await assert.rejects(
    () =>
      t.mutation(internal.signedReceipts.archive, {
        id: current.id,
        objectKey: 'changed.pdf',
        sha256: 'other',
        filename: 'changed.pdf',
      }),
    /ARCHIVE_IMMUTABLE/,
  );
  assert.equal((await t.run((ctx) => ctx.db.query('exchanges').collect())).length, 1);
});
test('legacy enterprise exchanges can identify their representative before signing', async () => {
  const { t, user, id, prepare } = await signingFixture();
  await t.run((ctx) => ctx.db.patch(id, { representative: undefined }));
  await assert.rejects(prepare, /CLIENT_REPRESENTATIVE_REQUIRED/);
  await user.mutation(m('exchanges:updateRepresentative'), {
    id,
    representative: { name: 'Paul Martin', capacity: 'Acheteur' },
  });
  assert.equal((await prepare()).snapshot.representative.name, 'Paul Martin');
});

test('sealed products can be received and exchanged again with quantities and costs intact', async () => {
  const { t, user, input } = await setup();
  const id = await user.mutation(m('exchanges:create'), {
    ...input,
    incoming: [
      {
        name: 'Boosters scellés',
        productType: 'sealed',
        quantity: 2,
        valueCents: 1300,
        askingPriceCents: 900,
      },
    ],
  });
  const first = await t.run((ctx) => ctx.db.get(id));
  const sealedId = first!.incoming[0].itemId!;
  const sealed = await t.run((ctx) => ctx.db.get(sealedId));
  assert.equal(sealed?.productType, 'sealed');
  assert.equal(sealed?.quantity, 2);
  const nextId = await user.mutation(m('exchanges:create'), {
    ...input,
    operationId: 'trade-sealed',
    occurredAt: time + 1000,
    outgoing: [{ itemId: sealedId, name: 'Boosters scellés', quantity: 1, valueCents: 900 }],
    incoming: [{ name: 'Coffret scellé', productType: 'sealed', quantity: 1, valueCents: 900 }],
  });
  const next = await t.run((ctx) => ctx.db.get(nextId));
  assert.equal(next?.outgoing[0].productType, 'sealed');
  assert.equal(next?.transferredCostCents, 500);
  assert.equal(
    (await t.run((ctx) => ctx.db.get(next!.incoming[0].itemId!)))?.productType,
    'sealed',
  );
});

test('incoming catalogue selections keep their reference and language and reject mismatches atomically', async () => {
  const { t, user, input } = await setup();
  const reference = { provider: 'cardcorpus', setId: 'base', cardId: '25', printedLanguage: 'fr', catalogueVersion: 'v1' };
  const incoming = [{ ...input.incoming[0], productType: 'card', tcg: 'pokemon', language: 'fr', catalogueReference: reference, catalogueImageUrl: 'https://example.test/card.png' }];
  await assert.rejects(user.mutation(m('exchanges:create'), { ...input, incoming: [{ ...incoming[0], language: 'en' }] }));
  assert.equal((await t.run((ctx) => ctx.db.query('exchanges').collect())).length, 0);
  const id = await user.mutation(m('exchanges:create'), { ...input, incoming });
  const exchange = await t.run((ctx) => ctx.db.get(id));
  const item = await t.run((ctx) => ctx.db.get(exchange!.incoming[0].itemId!));
  assert.deepEqual(item?.catalogueReference, reference);
  assert.equal(item?.language, 'fr');
  assert.equal(item?.catalogueImageUrl, incoming[0].catalogueImageUrl);
});
