import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import legacySchema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
import { authenticated } from './helpers/session';
const m = (name: string) => makeFunctionReference<'mutation'>(`dashboardFinance:${name}`);
const q = makeFunctionReference<'query'>('dashboardFinance:read');
for (const canonical of [false, true]) {
  async function setup() {
    const modules = canonical
      ? {
          './functions/dashboardFinance.ts': () => import('../rebuild/functions/dashboardFinance'),
          './functions/_generated/server.js': () =>
            import('../rebuild/functions/_generated/server.js'),
        }
      : {
          './functions/dashboardFinance.ts': () => import('../functions/dashboardFinance'),
          './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
        };
    const t: any = convexTest(canonical ? canonicalSchema : legacySchema, modules);
    if (!canonical) return { t, user: await authenticated(t) };
    const accountId = await t.run(async (ctx: any) => {
      const id = await ctx.db.insert('accounts', {
        email: 'finance@test.invalid',
        passwordHash: 'test',
        sessionVersion: 0,
        createdAt: 1,
      });
      await ctx.db.insert('sessions', {
        accountId: id,
        tokenId: 'finance',
        lastActivityAt: Date.now(),
        expiresAt: Date.now() + 3600000,
        createdAt: 1,
      });
      return id;
    });
    return { t, user: t.withIdentity({ subject: accountId, sv: 0, sessionJti: 'finance' }) };
  }
  test(`${canonical ? 'canonical' : 'legacy'} capital ledger is persistent, idempotent and correctable`, async () => {
    const { user } = await setup();
    const entry = {
      operationId: 'opening',
      kind: 'opening',
      amountCents: 100000,
      day: '2026-01-01',
      note: 'Starting capital',
    };
    const id = await user.mutation(m('add'), entry);
    assert.equal(await user.mutation(m('add'), entry), id);
    await assert.rejects(user.mutation(m('add'), { ...entry, amountCents: 200000 }), /CONFLICT/);
    await assert.rejects(
      user.mutation(m('add'), { ...entry, operationId: 'duplicate' }),
      /OPENING_EXISTS/,
    );
    await user.mutation(m('add'), {
      ...entry,
      operationId: 'topup',
      kind: 'contribution',
      day: '2026-02-01',
    });
    await user.mutation(m('add'), {
      ...entry,
      operationId: 'fee',
      kind: 'expense',
      amountCents: 1000,
    });
    await user.mutation(m('cancel'), { id });
    await user.mutation(m('cancel'), { id });
    const data = await user.query(q, {});
    assert.equal(data.entries.length, 3);
    assert.ok(data.entries.find((e: any) => e._id === id).cancelledAt);
    await user.mutation(m('add'), { ...entry, operationId: 'corrected', amountCents: 200000 });
    await assert.rejects(
      user.mutation(m('add'), {
        ...entry,
        operationId: 'bad-date',
        kind: 'expense',
        day: '2026-02-30',
      }),
      /INVALID_ENTRY/,
    );
    await assert.rejects(
      user.mutation(m('add'), { ...entry, operationId: 'bad-money', amountCents: 0.1 }),
      /INVALID_AMOUNT/,
    );
  });
  test(`${canonical ? 'canonical' : 'legacy'} assumptions reject stale writes and unauthenticated access`, async () => {
    const { t, user } = await setup();
    await assert.rejects(t.query(q, {}), /UNAUTHENTICATED/);
    const settings = {
      reserveCents: 100,
      commitmentsCents: 200,
      discountPercent: 10,
      feesPercent: 5,
      revision: 0,
    };
    await user.mutation(m('save'), settings);
    await assert.rejects(user.mutation(m('save'), settings), /CONFLICT/);
    assert.equal((await user.query(q, {})).settings.revision, 1);
    await assert.rejects(
      user.mutation(m('save'), { ...settings, revision: 1, feesPercent: 101 }),
      /INVALID_PERCENT/,
    );
  });
}
