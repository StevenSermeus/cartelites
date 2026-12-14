import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import schema from '../functions/schema';
import { authenticated } from './helpers/session';
import { stock } from '../functions/operations';
import { browse, dashboardSummary } from '../functions/readModels';
import { page as exportPage } from '../functions/exportReads';
import { query } from '../functions/readQuery';

const modules = { './functions/_generated/server.js': () => import('../functions/_generated/server.js') };

test('stock, dashboard, paginated reads and exports share large purchase reads', async () => {
  const t = convexTest(schema, modules), user = await authenticated(t);
  const purchaseId = await t.run(async ctx => {
    const sellerId = await ctx.db.insert('sellers', { ownerId: user.accountId, operationId: 'seller', operationDigest: '{}', name: 'Seller', createdAt: 1 });
    const id = await ctx.db.insert('purchases', { ownerId: user.accountId, operationId: 'purchase', operationDigest: 'x'.repeat(750_000), sellerId, reference: 'BULK', occurredAt: 1, status: 'active', createdAt: 1 });
    for (let i = 0; i < 50; i++) await ctx.db.insert('items', { ownerId: user.accountId, operationId: String(i), purchaseId: id, purchaseOccurredAt: 1, name: `Card ${i}`, purchasePriceCents: 100, askingPriceCents: 200, vatRegime: 'margin', status: 'available', createdAt: 1 });
    return id;
  });
  for (const [name, definition, args, check] of [
    ['stock', stock, {}, (r: any) => assert.equal(r.length, 50)],
    ['dashboard', dashboardSummary, {}, (r: any) => assert.equal(r.summary.purchaseCents, 5000)],
    ['browse', browse, { resource: 'stock', size: 50 }, (r: any) => assert.equal(r.items.length, 50)],
    ['export', exportPage, { resource: 'stock', size: 25 }, (r: any) => assert.equal(r.items.length, 25)],
    ['purchase export', exportPage, { resource: 'purchases', size: 25 }, (r: any) => {
      assert.equal(r.items.length, 25);
      assert.ok(r.items.every((row:any) => !('operationDigest' in row)));
      assert.ok(Buffer.byteLength(JSON.stringify(r)) < 100_000);
    }],
  ] as const) {
    let parentReads = 0, bytes = 0;
    const result = await t.run(async ctx => {
      const db = new Proxy(ctx.db, { get(target, key) {
        if (key === 'get') return async (id: any) => {
          const row = await target.get(id);
          if (id === purchaseId) parentReads++;
          bytes += Buffer.byteLength(JSON.stringify(row));
          assert.ok(bytes < 16777216, `${name} exceeded read budget`);
          return row;
        };
        const value = (target as any)[key];
        return typeof value === 'function' ? value.bind(target) : value;
      }});
      return (definition as any)._handler({ ...ctx, db, auth: { getUserIdentity: async () => ({ subject: user.accountId, sv: 0, sessionJti: user.sessionJti }) } }, args);
    });
    assert.equal(parentReads, 1, name);
    check(result);
  }
});

test('read cache shares concurrent and missing reads but never survives a query', async () => {
  let reads = 0, value: any = null;
  const definition = query({ args: {}, handler: async (ctx) => Promise.all([
    ctx.db.get('id' as any), ctx.db.get('id' as any),
  ]) });
  const ctx = { db: { get: async () => { reads++; return value; } } };
  assert.deepEqual(await (definition as any)._handler(ctx, {}), [null, null]);
  assert.equal(reads, 1);
  value = { status: 'cancelled' };
  assert.deepEqual(await (definition as any)._handler(ctx, {}), [value, value]);
  assert.equal(reads, 2);
});
