import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { convexTest } from "convex-test";
import {
  defineSchema,
  defineTable,
  makeFunctionReference,
} from "convex/server";
import { v } from "convex/values";
import { catalogTables } from "../shared/catalogSchema";
import { cardmarketRefreshTables, marketTables } from "../shared/marketCapture";
import { cardmarketProfileKey } from "../../packages/domain/src/cardmarketProfileKey";

const schema = defineSchema({
  ...marketTables,
  ...cardmarketRefreshTables,
  ...catalogTables,
  items: defineTable(v.any()).index("by_status", ["status"]),
  products: defineTable(v.any()),
  stockItems: defineTable(v.any()).index("by_status", ["status"]),
  itemGradings: defineTable(v.any()).index("by_item", [
    "stockItemId",
    "supersededAt",
  ]),
});
const dispatch = makeFunctionReference<"mutation">(
  "cardmarketRefresh:dispatch",
);
const input = (id = 869837, language = "fr") => {
  const productUrl = `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${id}`;
  return {
    key: cardmarketProfileKey({ url: productUrl, language, finish: "regular" }),
    productUrl,
    cardName: "Psyduck",
    language,
    finish: "regular",
    flags: [],
    condition: "NM",
    priority: 10,
  };
};
const offer = (price = 4100, country: string | null = "FR", id = "1") => ({
  listingId: id,
  priceMinor: price,
  sellerName: "seller",
  sellerCountry: country,
  sellerSalesCount: 2466,
  sellerSalesDisplay: null,
  comment: "comment",
  commentTruncated: false,
  quantity: 1,
});
const encryptedAccount = (accountId: string, ciphertext = "AQ==") => ({
  accountId,
  version: 1,
  keyId: "1".repeat(16),
  iv: "AAAAAAAAAAAAAAAA",
  tag: "AAAAAAAAAAAAAAAAAAAAAA==",
  ciphertext,
});
for (const model of ["legacy", "canonical"]) {
  function setup(t: TestContext) {
    let now = Date.parse("2026-12-01T10:00:00Z");
    t.mock.method(Date, "now", () => now);
    const modules =
      model === "legacy"
        ? {
            "./functions/cardmarketRefresh.ts": () =>
              import("../functions/cardmarketRefresh"),
            "./functions/_generated/server.js": () =>
              import("../functions/_generated/server.js"),
          }
        : {
            "./functions/cardmarketRefresh.ts": () =>
              import("../rebuild/functions/cardmarketRefresh"),
            "./functions/_generated/server.js": () =>
              import("../rebuild/functions/_generated/server.js"),
          };
    const db = convexTest(schema, modules);
    const ready = Promise.all(
      ["worker-a", "worker-b"].map((workerId) =>
        db.mutation(dispatch, {
          operation: "sessionState",
          payload: { workerId, state: "ready" },
        }),
      ),
    );
    const call = async (operation: string, payload: any = {}) => {
      await ready;
      return db.mutation(dispatch, { operation, payload }) as Promise<any>;
    };
    const claim = () => call("claim", { workerId: "worker-a" });
    const publish = (job: any, overrides: Record<string, unknown> = {}) =>
      call("commit", {
        jobId: job._id,
        workerId: "worker-a",
        token: job.token,
        data: {
          observedAt: now,
          offers: [offer()],
          coverage: "exhausted",
          firstPriceVerified: true,
          parserVersion: "test-1",
          limitation: null,
          ...overrides,
        },
      });
    return {
      db,
      call,
      claim,
      publish,
      now: () => now,
      advance: (ms: number) => {
        now += ms;
      },
    };
  }

  test(`${model}: concurrent demand deduplicates jobs, claims and provider permits`, async (t) => {
    const { db, call, now } = setup(t);
    await call("sessionState", { workerId: "worker-a", state: "ready" });
    await call("sessionState", { workerId: "worker-b", state: "ready" });
    const requested = await Promise.all(
      Array.from({ length: 5 }, () => call("ensure", input())),
    );
    assert.equal(new Set(requested.map((result) => result.jobId)).size, 1);
    const jobs = await Promise.all(
      ["worker-a", "worker-b"].map((workerId) => call("claim", { workerId })),
    );
    assert.equal(jobs.filter(Boolean).length, 1);
    const job = jobs.find(Boolean),
      workerId = jobs[0] ? "worker-a" : "worker-b";
    const permissions = await Promise.all(
      Array.from({ length: 2 }, () =>
        call("permit", { jobId: job._id, workerId, token: job.token }),
      ),
    );
    assert.equal(permissions.filter((value) => value.granted).length, 1);
    await call("releasePermit", { workerId, token: job.token });
    const denied = await call("permit", {
      jobId: job._id,
      workerId,
      token: job.token,
      now: now() + 86400000,
    });
    assert.equal(
      denied.granted,
      false,
      "caller clock must not skip global rate interval",
    );
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketRefreshJobs").collect()))
        .length,
      1,
    );
  });

  test(`${model}: expired workers cannot heartbeat or commit after another claim`, async (t) => {
    const { db, call, claim, publish, advance, now } = setup(t);
    await call("ensure", input());
    const original = await claim();
    const stored = await db.run((ctx) => ctx.db.get(original._id));
    advance(stored!.leaseUntil! - now() + 1);
    assert.deepEqual(
      await call("heartbeat", {
        jobId: original._id,
        workerId: "worker-a",
        token: original.token,
      }),
      { ok: false },
    );
    const replacement = await call("claim", { workerId: "worker-b" });
    assert.ok(replacement);
    assert.notEqual(replacement.token, original.token);
    assert.equal((await publish(original)).committed, false);
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketCurrentOffers").collect()))
        .length,
      0,
    );
  });

  test(`${model}: current cache replaces arrays and daily history stores only latest price`, async (t) => {
    const { db, call, claim, publish, advance, now } = setup(t);
    const target = await call("ensure", input());
    const first = await claim();
    assert.equal((await publish(first)).committed, true);
    assert.equal(
      (await publish(first)).committed,
      true,
      "same completed job must replay idempotently",
    );
    assert.equal(
      (await call("ensure", input())).jobId,
      undefined,
      "fresh cache must not queue work",
    );
    advance(1000);
    await db.run(async (ctx) => {
      await ctx.db.patch(target.targetId, {
        nextRetryAt: 0,
        dueAt: 0,
        active: true,
      });
    });
    await call("plan", { limit: 10 });
    const second = await claim();
    assert.equal(
      (await publish(second, { offers: [offer(4900)] })).committed,
      true,
    );
    const points = await db.run((ctx) =>
      ctx.db.query("marketPriceDaily").collect(),
    );
    assert.equal(points.length, 1);
    assert.equal(
      points[0].firstPriceMinor,
      4900,
      "history is latest observation, not daily minimum",
    );
    assert.equal(points[0].observedAt, now());
    for (const field of ["offers", "sellerName", "comment", "listingId"])
      assert.equal(field in points[0], false);
    const current = await db.run((ctx) =>
      ctx.db.query("marketCurrentOffers").collect(),
    );
    assert.equal(current.length, 1);
    assert.equal(current[0].offers[0].priceMinor, 4900);
  });

  test(`${model}: partial empty and failures preserve previous data; partial valid quotes retain quality`, async (t) => {
    const { db, call, claim, publish, advance } = setup(t);
    const target = await call("ensure", input());
    await publish(await claim());
    advance(1000);
    await db.run(async (ctx) => {
      await ctx.db.patch(target.targetId, {
        nextRetryAt: 0,
        dueAt: 0,
        active: true,
      });
    });
    await call("plan");
    await publish(await claim(), {
      offers: [],
      coverage: "partial",
      firstPriceVerified: false,
    });
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketCurrentOffers").unique()))
        ?.offers[0].priceMinor,
      4100,
    );
    advance(6 * 3600000 + 1);
    await call("plan");
    await publish(await claim(), {
      offers: [offer(4400)],
      coverage: "partial",
      firstPriceVerified: false,
    });
    const point = await db.run((ctx) =>
      ctx.db.query("marketPriceDaily").unique(),
    );
    assert.equal(point?.firstPriceMinor, 4400);
    assert.equal(point?.firstPriceVerified, false);
    advance(6 * 3600000 + 1);
    await call("plan");
    assert.equal(
      await claim(),
      null,
      "two partial attempts must respect the 48-hour retry cap",
    );
    advance(48 * 3600000);
    await call("plan");
    const job = await claim();
    await call("fail", {
      jobId: job._id,
      workerId: "worker-a",
      token: job.token,
      errorCode: "challenge",
    });
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketCurrentOffers").unique()))
        ?.offers[0].priceMinor,
      4400,
    );
  });

  test(`${model}: stale demand refreshes at 24 hours and verified emptiness expires after 2 hours`, async (t) => {
    const { call, claim, publish, advance } = setup(t);
    await call("ensure", input());
    await publish(await claim());
    advance(25 * 3600000);
    assert.ok((await call("ensure", input())).jobId);
    await publish(await claim(), { offers: [], coverage: "exhausted" });
    advance(2 * 3600000 + 1);
    assert.ok(
      (await call("ensure", input())).jobId,
      "negative cache TTL must be 2h, not 24h",
    );
  });

  test(`${model}: planners advance past already queued targets`, async (t) => {
    const { db, call } = setup(t);
    for (let i = 0; i < 7; i++) await call("ensure", input(800000 + i));
    await db.run(async (ctx) => {
      for (const job of await ctx.db.query("marketRefreshJobs").collect())
        await ctx.db.delete(job._id);
      for (const target of await ctx.db.query("marketRefreshTargets").collect())
        await ctx.db.patch(target._id, {
          activeJobId: undefined,
          dueAt: 0,
          active: true,
        });
    });
    for (let i = 0; i < 4; i++) await call("plan", { limit: 3 });
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketRefreshJobs").collect()))
        .length,
      7,
    );
  });

  test(`${model}: a provider permit needs a live matching job`, async (t) => {
    const { call, claim, publish } = setup(t);
    await call("sessionState", { workerId: "worker-a", state: "ready" });
    assert.equal(
      (await call("permit", { workerId: "worker-a", token: "invented" }))
        .granted,
      false,
    );
    await call("ensure", input());
    const job = await claim();
    await publish(job);
    assert.equal(
      (
        await call("permit", {
          jobId: job._id,
          workerId: "worker-a",
          token: job.token,
        })
      ).granted,
      false,
    );
  });

  test(`${model}: partial completion replay is idempotent too`, async (t) => {
    const { db, call, claim, publish } = setup(t);
    await call("ensure", input());
    const job = await claim();
    const data = {
      coverage: "partial",
      offers: [offer()],
      firstPriceVerified: true,
    };
    assert.equal((await publish(job, data)).committed, true);
    assert.equal((await publish(job, data)).committed, true);
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketPriceDaily").collect()))
        .length,
      1,
    );
  });

  test(`${model}: malformed money and false top twenty claims cannot enter the cache`, async (t) => {
    const { db, call, claim, publish } = setup(t);
    await call("ensure", input());
    const job = await claim();
    await assert.rejects(
      () => publish(job, { offers: [offer(1.5)] }),
      /INVALID/,
    );
    await assert.rejects(
      () => publish(job, { offers: [offer()], coverage: "top_k_verified" }),
      /INVALID/,
    );
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketCurrentOffers").collect()))
        .length,
      0,
    );
  });

  test(`${model}: paginated stock enrollment shares API identity and preserves the first scan batch`, async (t) => {
    const { db, call, advance, now } = setup(t);
    const stocks = await db.run(async (ctx) => {
      await ctx.db.insert("catalogSources", {
        id: "pokemon",
        gameId: "pokemon",
        attribution: "test",
        languages: ["fr"],
        publishedGeneration: "g",
        publishedVersion: "v",
        updatedAt: now(),
      });
      await ctx.db.insert("catalogCards", {
        kind: "card",
        finish: "regular",
        id: "card-1",
        gameId: "pokemon",
        language: "fr",
        setId: "set-1",
        generation: "g",
        sourceId: "pokemon",
        digest: "d",
      });
      await ctx.db.insert("catalogExternalRefs", {
        kind: "externalRef",
        id: "ref-1",
        gameId: "pokemon",
        language: "fr",
        provider: "cardmarket",
        targetId: "card-1",
        targetKind: "card",
        externalId: "869837",
        generation: "g",
        sourceId: "pokemon",
        digest: "d",
      });
      const ref = {
        provider: "catalog",
        cardId: "card-1",
        setId: "set-1",
        printedLanguage: "fr",
        catalogueVersion: "v",
      };
      if (model === "legacy")
        return Promise.all(
          ["owner-a", "owner-b"].map((ownerId) =>
            ctx.db.insert("items", {
              ownerId,
              productType: "card",
              tcg: "pokemon",
              name: "Psyduck",
              status: "available",
              quantity: 3,
              catalogueReference: ref,
            }),
          ),
        );
      const productId = await ctx.db.insert("products", {
        type: "card",
        tcg: "pokemon",
        name: "Psyduck",
        createdBy: "owner-a",
        catalogue: ref,
      });
      return Promise.all(
        ["owner-a", "owner-b"].map((createdBy) =>
          ctx.db.insert("stockItems", {
            productId,
            createdBy,
            status: "available",
            quantity: 3,
          }),
        ),
      );
    });
    // Both records share the initial timestamp: neither is stale merely because time is equal.
    let done = false;
    for (let i = 0; i < 10 && !done; i++)
      done = (await call("reconcileStock", { model, limit: 1 })).done;
    assert.equal(done, true);
    const profiles = await db.run((ctx) =>
      ctx.db.query("marketRefreshProfiles").collect(),
    );
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].activeInterestCount, 2);
    assert.deepEqual(
      (await db.run((ctx) => ctx.db.query("marketStockInterests").collect()))
        .map((row) => row.ownerId)
        .sort(),
      ["owner-a", "owner-b"],
    );
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketRefreshTargets").collect()))
        .length,
      7,
    );
    await call("ensure", input());
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketRefreshProfiles").collect()))
        .length,
      1,
      "API must reuse cron profile",
    );
    advance(86_400_000);
    await db.run(async (ctx) => {
      for (const id of stocks) await ctx.db.patch(id, { status: "sold" });
    });
    done = false;
    for (let i = 0; i < 10 && !done; i++)
      done = (await call("reconcileStock", { model, limit: 1 })).done;
    assert.equal(done, true);
    assert.equal(
      (await db.run((ctx) => ctx.db.get(profiles[0]._id)))?.activeInterestCount,
      0,
      JSON.stringify(
        await db.run((ctx) => ctx.db.query("marketStockInterests").collect()),
      ),
    );
  });

  test(`${model}: convention demand remains visible behind a large scheduled backlog`, async (t) => {
    const { call } = setup(t);
    for (let i = 0; i < 101; i++)
      await call("ensure", { ...input(700000 + i), priority: 0 });
    const interactive = await call("ensure", input());
    const chosen = await call("claim", {
      workerId: "worker-a",
      schedulingMode: "convention",
    });
    assert.equal(chosen._id, interactive.jobId);
  });

  test(`${model}: crashed running jobs recover even while their queue has fresh work`, async (t) => {
    const { db, call, claim, advance, now } = setup(t);
    const first = await call("ensure", { ...input(), priority: 0 });
    await claim();
    const old = await db.run((ctx) => ctx.db.get(first.jobId));
    advance(old!.leaseUntil! - now() + 1);
    await call("ensure", { ...input(800000), priority: 0 });
    const recovered = await call("claim", { workerId: "worker-b" });
    assert.equal(recovered._id, first.jobId);
  });

  test(`${model}: balanced fairness honors the four-to-one boundary and expires old debt`, async (t) => {
    const { db, call, claim, publish, now } = setup(t);
    await call("ensure", { ...input(810001), priority: 0 });
    const demand = await call("ensure", input(810002));
    const controlId = await db.run((ctx) =>
      ctx.db.insert("marketProviderControl", {
        key: "cardmarket",
        nextRequestAt: 0,
        cooldownUntil: 0,
        sessionState: "unknown",
        windowStart: now(),
        windowCount: 0,
        fairnessWindowAt: now(),
        scheduledRequestCount: 4,
        interactiveRequestCount: 1,
      }),
    );
    const chosen = await claim();
    assert.equal(
      chosen._id,
      demand.jobId,
      "an exact 4:1 share gives interactive work the next turn",
    );
    await publish(chosen);
    const next = await call("ensure", input(810003));
    await db.run((ctx) =>
      ctx.db.patch(controlId, {
        fairnessWindowAt: now() - 3_600_001,
        scheduledRequestCount: 0,
        interactiveRequestCount: 1_000_000,
      }),
    );
    assert.equal(
      (await claim())._id,
      next.jobId,
      "yesterday’s convention debt cannot suppress new demand",
    );
    const control = await db.run((ctx) => ctx.db.get(controlId));
    assert.equal(control?.interactiveRequestCount, 0);
    assert.equal(control?.scheduledRequestCount, 0);
  });

  test(`${model}: session readiness is per worker but cooldown is shared`, async (t) => {
    const { call, advance, now } = setup(t);
    await call("sessionState", { workerId: "worker-a", state: "login_needed" });
    await call("ensure", input());
    assert.equal(await call("claim", { workerId: "worker-a" }), null);
    const job = await call("claim", { workerId: "worker-b" });
    const identity = { jobId: job._id, workerId: "worker-b", token: job.token };
    await call("configSet", { requestIntervalMs: 5000 });
    assert.equal(
      (await call("permit", { ...identity, requestIntervalMs: 5000 })).granted,
      true,
    );
    advance(5001);
    assert.equal(
      (await call("permit", { ...identity, requestIntervalMs: 1000 })).granted,
      true,
      "request payload cannot override the stored 5 second interval",
    );
    await call("cooldown", { until: now() + 600000 });
    await call("sessionState", { workerId: "worker-a", state: "ready" });
    assert.equal((await call("permit", identity)).granted, false);
  });

  test(`${model}: settings default in Convex and partial updates preserve cooldown state`, async (t) => {
    const { db, call, now } = setup(t);
    const defaults = await call("configGet");
    assert.equal(defaults.requestIntervalMs, 30000);
    assert.equal(defaults.schedulingMode, "balanced");
    assert.ok(defaults.updatedAt >= now());
    const cooldown = await call("cooldown", { until: now() + 600000 });
    await call("configSet", { schedulingMode: "convention" });
    const updated = await call("configGet");
    assert.equal(updated.requestIntervalMs, 30000);
    assert.equal(updated.schedulingMode, "convention");
    assert.ok(updated.updatedAt >= defaults.updatedAt);
    const control = await db.run((ctx) =>
      ctx.db.query("marketProviderControl").unique(),
    );
    assert.equal(control?.cooldownUntil, cooldown.cooldownUntil);
    assert.equal(control?.nextRequestAt, cooldown.cooldownUntil);
    await assert.rejects(
      call("configSet", { requestIntervalMs: 999 }),
      /INVALID_REQUEST_INTERVAL/,
    );
    await assert.rejects(
      call("configSet", { ignoreInterval: true }),
      /INVALID_CONFIG_UPDATE/,
    );
  });

  test(`${model}: credentials are worker-pool CAS envelopes and absent pool means anonymous`, async (t) => {
    const { db, call, now } = setup(t);
    const accountId = "f".repeat(64);
    assert.deepEqual(await call("credentialsGet"), {
      revision: 0,
      accounts: [],
    });
    assert.equal(
      await call("accountClaim", {
        workerId: "worker-a",
        accountIds: [accountId],
        credentialsRevision: 0,
      }),
      null,
    );
    await db.run(async (ctx) => {
      await ctx.db.insert("marketWorkerAccounts", {
        accountId,
        leaseOwner: "worker-a",
        leaseToken: "old-env-token",
        leaseUntil: now() + 180_000,
        fence: 1,
        blockedState: "login_needed",
        updatedAt: now(),
      });
      await ctx.db.insert("marketWorkerAccountAssignments", {
        workerId: "worker-a",
        accountId,
        assignedAt: now(),
      });
      const session = await ctx.db
        .query("marketWorkerSessions")
        .withIndex("by_worker", (q) => q.eq("workerId", "worker-a"))
        .unique();
      assert.ok(session);
      await ctx.db.patch(session._id, {
        accountId,
        accountToken: "old-env-token",
        state: "login_needed",
        updatedAt: now(),
      });
    });
    const record = encryptedAccount(accountId);
    assert.deepEqual(
      await call("credentialsSet", { expectedRevision: 0, accounts: [record] }),
      { revision: 1 },
    );
    assert.equal(
      (
        await call("accountHeartbeat", {
          workerId: "worker-a",
          accountId,
          token: "old-env-token",
        })
      ).ok,
      false,
    );
    assert.equal(
      (await call("sessionGet", { workerId: "worker-a" })).state,
      "unknown",
    );
    const migratedAccount = await db.run((ctx) =>
      ctx.db
        .query("marketWorkerAccounts")
        .withIndex("by_account", (q) => q.eq("accountId", accountId))
        .unique(),
    );
    assert.equal(migratedAccount?.blockedState, undefined);
    assert.equal(
      (
        await db.run((ctx) =>
          ctx.db.query("marketWorkerAccountAssignments").collect(),
        )
      ).length,
      1,
    );
    assert.deepEqual(await call("credentialsGet"), {
      revision: 1,
      accounts: [record],
    });
    assert.equal(
      await call("accountClaim", {
        workerId: "worker-a",
        accountIds: [accountId],
        credentialsRevision: 0,
      }),
      null,
      "a worker must not lease from an older decrypted pool snapshot",
    );
    await assert.rejects(
      call("credentialsSet", { expectedRevision: 0, accounts: [record] }),
      /CREDENTIALS_REVISION_CONFLICT/,
    );
    await assert.rejects(
      call("credentialsSet", {
        expectedRevision: 1,
        accounts: [
          {
            ...record,
            username: "plaintext-user",
            password: "plaintext-password",
          },
        ],
      }),
      /INVALID_ENCRYPTED_ACCOUNTS/,
    );
    await assert.rejects(
      call("credentialsSet", {
        expectedRevision: 1,
        accounts: [record, record],
      }),
      /DUPLICATE_CREDENTIAL_ACCOUNT/,
    );
    await assert.rejects(
      call("credentialsSet", {
        expectedRevision: 1,
        accounts: [{ ...record, iv: "AAAA" }],
      }),
      /INVALID_ENCRYPTED_ACCOUNTS/,
    );
    await assert.rejects(
      call("credentialsSet", {
        expectedRevision: 1,
        accounts: [
          encryptedAccount("1".repeat(64)),
          encryptedAccount("2".repeat(64)),
          encryptedAccount("3".repeat(64)),
        ],
      }),
      /INVALID_ENCRYPTED_ACCOUNTS/,
    );
  });

  test(`${model}: replacing or removing encrypted accounts invalidates leases but preserves challenge tombstones`, async (t) => {
    const { call } = setup(t);
    const accountId = "9".repeat(64),
      removedAccountId = "8".repeat(64);
    await call("credentialsSet", {
      expectedRevision: 0,
      accounts: [
        encryptedAccount(accountId),
        encryptedAccount(removedAccountId),
      ],
    });
    const lease = await call("accountClaim", {
      workerId: "worker-a",
      accountIds: [accountId, removedAccountId],
      credentialsRevision: 1,
    });
    const removedLease = await call("accountClaim", {
      workerId: "worker-b",
      accountIds: [accountId, removedAccountId],
      credentialsRevision: 1,
    });
    assert.equal(removedLease.accountId, removedAccountId);
    await call("sessionState", {
      workerId: "worker-a",
      state: "login_needed",
      accountId: lease.accountId,
      accountToken: lease.token,
    });
    await call("credentialsSet", {
      expectedRevision: 1,
      accounts: [encryptedAccount(accountId, "Ag==")],
    });
    assert.equal(
      (await call("accountHeartbeat", { workerId: "worker-a", ...lease })).ok,
      false,
    );
    assert.equal(
      (
        await call("accountHeartbeat", {
          workerId: "worker-b",
          ...removedLease,
        })
      ).ok,
      false,
    );
    const session = await call("sessionGet", { workerId: "worker-a" });
    assert.equal(session.state, "unknown");
    assert.equal(session.accountId, null);
    const replacement = await call("accountClaim", {
      workerId: "worker-a",
      accountIds: [accountId],
      credentialsRevision: 2,
    });
    assert.notEqual(replacement.token, lease.token);
    assert.equal(
      await call("accountClaim", {
        workerId: "worker-b",
        accountIds: [removedAccountId],
        credentialsRevision: 2,
      }),
      null,
    );
    await call("sessionState", {
      workerId: "worker-a",
      state: "challenge",
      accountId,
      accountToken: replacement.token,
    });
    await call("credentialsSet", {
      expectedRevision: 2,
      accounts: [encryptedAccount(accountId, "Aw==")],
    });
    assert.equal(
      await call("accountClaim", {
        workerId: "worker-a",
        accountIds: [accountId],
        credentialsRevision: 3,
      }),
      null,
      "updating the credential envelope must not clear a challenge block",
    );
  });

  test(`${model}: interval increases apply to the next grant and decreases preserve its reservation`, async (t) => {
    const { call, claim, advance } = setup(t);
    await call("ensure", input(820001));
    const job = await claim();
    const identity = { jobId: job._id, workerId: "worker-a", token: job.token };
    assert.equal((await call("permit", identity)).granted, true);
    await call("configSet", { requestIntervalMs: 60000 });
    advance(30001);
    assert.equal((await call("permit", identity)).granted, false);
    advance(30000);
    assert.equal((await call("permit", identity)).granted, true);
    await call("configSet", { requestIntervalMs: 1000 });
    assert.equal((await call("heartbeat", identity)).ok, true);
    advance(1001);
    assert.equal((await call("permit", identity)).granted, false);
    advance(59002);
    assert.equal((await call("permit", identity)).granted, true);
  });

  test(`${model}: accounts are leased to distinct workers and fenced after expiry`, async (t) => {
    const { call, advance } = setup(t);
    const accountA = "a".repeat(64),
      accountB = "b".repeat(64);
    await call("credentialsSet", {
      expectedRevision: 0,
      accounts: [encryptedAccount(accountA), encryptedAccount(accountB)],
    });
    const [leaseA, leaseB] = await Promise.all([
      call("accountClaim", {
        workerId: "worker-a",
        accountIds: [accountA, accountB],
        credentialsRevision: 1,
      }),
      call("accountClaim", {
        workerId: "worker-b",
        accountIds: [accountA, accountB],
        credentialsRevision: 1,
      }),
    ]);
    assert.notEqual(leaseA.accountId, leaseB.accountId);
    assert.equal(
      (await call("accountHeartbeat", { workerId: "worker-a", ...leaseA })).ok,
      true,
    );
    advance(180001);
    assert.equal(
      (await call("accountHeartbeat", { workerId: "worker-a", ...leaseA })).ok,
      false,
    );
    const reclaimed = await call("accountClaim", {
      workerId: "worker-a",
      accountIds: [leaseA.accountId],
      credentialsRevision: 1,
    });
    assert.notEqual(reclaimed.token, leaseA.token);
    assert.equal(
      (await call("accountRelease", { workerId: "worker-a", ...leaseA }))
        .released,
      false,
    );
  });

  test(`${model}: bound account lease gates claim, permit and job heartbeat`, async (t) => {
    const { call, advance } = setup(t);
    const accountId = "d".repeat(64);
    await call("credentialsSet", {
      expectedRevision: 0,
      accounts: [encryptedAccount(accountId)],
    });
    const lease = await call("accountClaim", {
      workerId: "worker-a",
      accountIds: [accountId],
      credentialsRevision: 1,
    });
    const binding = { accountId, accountToken: lease.token };
    await call("sessionState", {
      workerId: "worker-a",
      state: "ready",
      ...binding,
    });
    await call("ensure", input(890002));
    const job = await call("claim", { workerId: "worker-a", ...binding });
    const identity = {
      jobId: job._id,
      workerId: "worker-a",
      token: job.token,
      ...binding,
    };
    assert.equal((await call("permit", identity)).granted, true);
    advance(60_000);
    assert.equal((await call("heartbeat", identity)).ok, true);
    advance(60_000);
    assert.equal((await call("heartbeat", identity)).ok, true);
    advance(60_001);
    assert.equal((await call("heartbeat", identity)).ok, false);
    assert.equal((await call("permit", identity)).granted, false);
    assert.equal(
      await call("claim", { workerId: "worker-a", ...binding }),
      null,
    );
  });

  test(`${model}: bootstrap permits work anonymously and account challenges block reuse until reset`, async (t) => {
    const { call, advance } = setup(t);
    await call("sessionState", { workerId: "worker-a", state: "anonymous" });
    await call("ensure", input(890001));
    assert.ok(
      await call("claim", { workerId: "worker-a" }),
      "anonymous worker without an account lease can claim after an unknown bootstrap session",
    );
    const anonymous = await call("sessionPermit", {
      workerId: "worker-a",
      token: "bootstrap-a",
    });
    assert.equal(anonymous.granted, true);
    assert.equal(
      (
        await call("releasePermit", {
          workerId: "worker-a",
          token: anonymous.permitToken,
        })
      ).released,
      true,
    );
    advance(30001);
    const secondBootstrap = await call("sessionPermit", {
      workerId: "worker-a",
      token: anonymous.permitToken,
    });
    assert.equal(secondBootstrap.granted, true);
    assert.equal(secondBootstrap.permitToken, anonymous.permitToken);
    await call("releasePermit", {
      workerId: "worker-a",
      token: secondBootstrap.permitToken,
    });
    advance(30001);

    const accountId = "c".repeat(64),
      alternateAccountId = "e".repeat(64);
    await call("credentialsSet", {
      expectedRevision: 0,
      accounts: [
        encryptedAccount(accountId),
        encryptedAccount(alternateAccountId),
      ],
    });
    const lease = await call("accountClaim", {
      workerId: "worker-a",
      accountIds: [accountId],
      credentialsRevision: 1,
    });
    await call("sessionState", {
      workerId: "worker-a",
      state: "ready",
      accountId,
      accountToken: lease.token,
    });
    await call("sessionState", {
      workerId: "worker-a",
      state: "challenge",
      accountId,
      accountToken: lease.token,
    });
    assert.equal(
      (
        await call("sessionPermit", {
          workerId: "worker-a",
          token: "bootstrap-b",
          accountId,
          accountToken: lease.token,
        })
      ).granted,
      false,
    );
    assert.equal(
      await call("accountClaim", {
        workerId: "worker-a",
        accountIds: [accountId, alternateAccountId],
        credentialsRevision: 1,
      }),
      null,
      "a challenge blocks the assigned account without rotating to another supplied account",
    );
    const otherWorkerLease = await call("accountClaim", {
      workerId: "worker-b",
      accountIds: [accountId, alternateAccountId],
      credentialsRevision: 1,
    });
    assert.equal(otherWorkerLease.accountId, alternateAccountId);
    assert.equal(
      await call("accountReset", {
        workerId: "worker-a",
        accountId,
        credentialsRevision: 0,
      }),
      null,
      "stale credential snapshots cannot reset account leases",
    );
    const recovery = await call("accountReset", {
      workerId: "worker-a",
      accountId,
      credentialsRevision: 1,
    });
    await call("sessionState", {
      workerId: "worker-a",
      state: "unknown",
      accountId,
      accountToken: recovery.token,
    });
    advance(30001);
    assert.equal(
      (
        await call("sessionPermit", {
          workerId: "worker-a",
          token: "bootstrap-c",
          accountId,
          accountToken: recovery.token,
        })
      ).granted,
      true,
    );
  });

  test(`${model}: new on-demand targets have a durable per-owner quota`, async (t) => {
    const { db, call } = setup(t);
    const demand = (id: number, ownerId = "owner-a") =>
      call("ensure", { ...input(id), ownerId, dailyQuota: 2 });
    assert.ok((await demand(900001)).targetId);
    assert.ok(
      (await demand(900001)).targetId,
      "reusing a target must not consume another quota slot",
    );
    assert.ok((await demand(900002)).targetId);
    assert.equal((await demand(900003)).quotaExceeded, true);
    assert.equal(
      (await db.run((ctx) => ctx.db.query("marketRefreshTargets").collect()))
        .length,
      2,
    );
    assert.ok((await demand(900004, "owner-b")).targetId);
  });

  test(`${model}: bounded diagnostics deduplicate, claim once, and preserve per-mode summaries`, async (t) => {
    const { call } = setup(t);
    await assert.rejects(
      call("diagnosticStart", {
        mode: "anonymous",
        productUrl: "https://example.invalid/",
      }),
      /INVALID_DIAGNOSTIC_REQUEST/,
    );
    const started = await call("diagnosticStart", { mode: "anonymous" });
    assert.equal(started.sampleCount, 5);
    assert.equal(
      (await call("diagnosticStart", { mode: "authenticated" })).busy,
      true,
    );
    const [claimed, duplicate] = await Promise.all([
      call("diagnosticClaim", { workerId: "worker-a" }),
      call("diagnosticClaim", { workerId: "worker-b" }),
    ]);
    assert.ok(claimed?.token);
    assert.equal(duplicate, null);
    assert.equal(
      claimed.productUrl,
      "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
    );
    assert.equal(
      (
        await call("diagnosticHeartbeat", {
          workerId: "worker-a",
          generation: claimed.generation,
          token: claimed.token,
        })
      ).ok,
      true,
    );
    assert.deepEqual(
      await call("diagnosticFinish", {
        workerId: "worker-a",
        generation: claimed.generation,
        token: claimed.token,
        result: {
          outcome: "completed",
          requests: 5,
          successful: 5,
          elapsedMs: 120000,
          observedIntervalMs: 30000,
        },
      }),
      { finished: true, generation: claimed.generation },
    );
    const status = await call("diagnosticGet");
    assert.equal(status.lastAnonymous.outcome, "completed");
    assert.equal(status.lastAnonymous.requestIntervalMs, 30000);
    assert.equal(status.lastAnonymous.token, undefined);
    assert.equal(status.accountId, undefined);

    const accountId = "a".repeat(64);
    await call("credentialsSet", {
      expectedRevision: 0,
      accounts: [encryptedAccount(accountId)],
    });
    const lease = await call("accountClaim", {
      workerId: "worker-a",
      accountIds: [accountId],
      credentialsRevision: 1,
    });
    assert.ok(lease?.token);
    const authStart = await call("diagnosticStart", {
      mode: "authenticated",
      sampleCount: 2,
    });
    const authJob = await call("diagnosticClaim", {
      workerId: "worker-a",
      credentialsRevision: 1,
      accountId,
      accountToken: lease.token,
    });
    assert.equal(authJob.generation, authStart.generation);
    assert.equal(
      (
        await call("diagnosticFinish", {
          workerId: "worker-a",
          generation: authJob.generation,
          token: authJob.token,
          accountId,
          accountToken: lease.token,
          result: {
            outcome: "login_needed",
            requests: 0,
            successful: 0,
            elapsedMs: 0,
          },
        })
      ).finished,
      true,
    );
    const finalStatus = await call("diagnosticGet");
    assert.equal(finalStatus.lastAnonymous.outcome, "completed");
    assert.equal(finalStatus.lastAuthenticated.outcome, "login_needed");
    assert.equal(finalStatus.accountToken, undefined);
  });

  test(`${model}: an expired diagnostic lease is fenced and never reclaimed`, async (t) => {
    const { call, advance } = setup(t);
    const started = await call("diagnosticStart", { mode: "anonymous" });
    const claim = await call("diagnosticClaim", { workerId: "worker-a" });
    assert.equal(claim.generation, started.generation);
    advance(120_001);
    const expired = await call("diagnosticGet");
    assert.equal(expired.state, "expired");
    assert.equal(expired.outcome, "lease_lost");
    assert.equal(await call("diagnosticClaim", { workerId: "worker-b" }), null);
    assert.equal(
      (
        await call("diagnosticFinish", {
          workerId: "worker-a",
          generation: claim.generation,
          token: claim.token,
          result: {
            outcome: "completed",
            requests: 1,
            successful: 1,
            elapsedMs: 1,
          },
        })
      ).finished,
      false,
    );
    const next = await call("diagnosticStart", {
      mode: "anonymous",
      sampleCount: 1,
    });
    assert.equal(next.generation, started.generation + 1);
  });
}
