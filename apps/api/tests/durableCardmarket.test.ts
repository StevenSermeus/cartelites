import assert from "node:assert/strict";
import test from "node:test";
import type { MarketPriceQuery } from "../src/generated/marketPrices.js";

Object.assign(process.env, {
  CONVEX_URL: "https://example.convex.cloud",
  CONVEX_AUTH_SECRET: "x".repeat(32),
  R2_ENDPOINT: "https://storage.example.test",
  R2_BUCKET: "test",
  R2_ACCESS_KEY_ID: "test",
  R2_SECRET_ACCESS_KEY: "test",
  JWT_ISSUER: "https://api.example.test",
  JWT_AUDIENCE: "test",
  JWT_PRIVATE_KEY_PEM: "test",
  JWT_PUBLIC_KEY_PEM: "test",
  WEB_ORIGIN: "https://example.test",
  CARDMARKET_API_SERVICE_SECRET: "s".repeat(32),
});
const { createDurableCardmarketService } =
  await import("../src/marketPrices/durableCardmarket.js");

const now = Date.parse("2026-12-22T12:00:00.000Z");
const query: MarketPriceQuery = {
  source: "cardmarket",
  query: "Psyduck",
  mode: "active",
  page: 1,
  productUrl: "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837",
  language: "fr",
  condition: "MT",
  finish: "regular",
  variantFlags: ["firstEdition", "altered", "altered"],
};
const offer = {
  listingId: "listing-1",
  priceMinor: 1250,
  sellerName: "Dealer",
  sellerCountry: "BE",
  sellerSalesCount: 2466,
  sellerSalesDisplay: "2466 Sales",
  comment: "Good condition",
  commentTruncated: false,
  quantity: 2,
};

function makeService(
  current: any,
  options: { ownerId?: string; job?: any; lastJobState?: string } = {},
) {
  const calls: Array<{
    operation: string;
    payload: Record<string, unknown>;
    secret: string;
  }> = [];
  const service = createDurableCardmarketService({
    secret: "test-secret",
    now: () => now,
    invoke: async (operation, payload, secret) => {
      calls.push({ operation, payload, secret });
      if (operation === "ensure")
        return {
          targetId: "target-1",
          jobId: options.job ? "job-1" : undefined,
          job: options.job ? { id: "job-1", state: options.job } : null,
          lastJobId: options.job ? "job-1" : "job-old",
          lastJobState: options.lastJobState ?? "succeeded",
          nextRetryAt: now + 60_000,
          current,
        };
      if (operation === "history")
        return {
          points: [
            {
              observedAt: now - 60_000,
              firstPriceMinor: 1250,
              sampleCount: 20,
              coverage: "top_k_verified",
              firstPriceVerified: true,
            },
          ],
          continueCursor: null,
          isDone: true,
        };
      return null;
    },
  });
  return { service, calls };
}

test("fresh durable offers return seller metadata and forward authenticated owner identity", async () => {
  const current = {
    observedAt: now - 3600_000,
    receivedAt: now - 3500_000,
    offers: [offer],
    coverage: "top_k_verified",
    firstPriceVerified: true,
    limitation: null,
  };
  const { service, calls } = makeService(current);
  const result = await service.result(query, "owner-42");
  assert.equal(result.status, "ready");
  assert.equal(result.stale, false);
  assert.equal(result.firstPriceVerified, true);
  assert.equal(result.listings[0]?.sellerCountry, "BE");
  assert.equal(result.listings[0]?.sellerSalesCount, 2466);
  assert.equal(result.listings[0]?.sellerComment, "Good condition");
  assert.equal(calls[0]?.payload.ownerId, "owner-42");
  assert.deepEqual(calls[0]?.payload.flags, ["altered", "firstEdition"]);
  assert.equal(calls[0]?.secret, "test-secret");
});

test("stale but usable data is flagged and still carries its refresh job", async () => {
  const current = {
    observedAt: now - 30 * 3600_000,
    receivedAt: now - 30 * 3600_000,
    offers: [offer],
    coverage: "partial",
    firstPriceVerified: false,
    limitation: "partial",
  };
  const { service } = makeService(current, {
    job: "queued",
    lastJobState: "queued",
  });
  const result = await service.result(query, "owner-42");
  assert.equal(result.status, "ready");
  assert.equal(result.stale, true);
  assert.equal(result.refreshState, "queued");
  assert.equal(result.refreshJobId, "job-1");
  assert.equal(result.firstPriceVerified, false);
});

test("hard-stale data does not leak old listings into the current quote response", async () => {
  const current = {
    observedAt: now - 8 * 86_400_000,
    receivedAt: now - 8 * 86_400_000,
    offers: [offer],
    coverage: "top_k_verified",
    firstPriceVerified: true,
    limitation: null,
  };
  const { service } = makeService(current, {
    job: "queued",
    lastJobState: "queued",
  });
  const result = await service.result(query, "owner-42");
  assert.equal(result.status, "pending");
  assert.deepEqual(result.listings, []);
  assert.equal(result.stale, true);
  assert.equal(result.refreshState, "queued");
});

test("verified empty market expires after its short negative cache interval", async () => {
  const current = {
    observedAt: now - 3600_000,
    receivedAt: now - 3500_000,
    offers: [],
    coverage: "exhausted",
    firstPriceVerified: true,
    limitation: null,
  };
  const { service, calls } = makeService(current);
  const result = await service.result(query, "owner-42");
  assert.equal(result.status, "empty");
  assert.equal(result.firstPriceVerified, true);
  assert.equal(calls[0]?.operation, "ensure");
});

test("history forwards owner identity and returns price-only points", async () => {
  const { service, calls } = makeService(null);
  const result = await service.history(
    { ...query, cursor: "page-2" },
    "owner-42",
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.operation, "ensure");
  assert.equal(calls[0]?.payload.ownerId, "owner-42");
  assert.equal(calls[1]?.operation, "history");
  assert.deepEqual(calls[1]?.payload, {
    targetId: "target-1",
    cursor: "page-2",
    limit: 100,
  });
  assert.deepEqual(result?.priceHistory[0], {
    observedAt: new Date(now - 60_000).toISOString(),
    firstPrice: { amountMinor: 1250, currency: "EUR" },
    sampleCount: 20,
    coverage: "top_k_verified",
    firstPriceVerified: true,
  });
});
