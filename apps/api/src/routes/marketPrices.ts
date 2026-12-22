import { OpenAPIHono } from "@hono/zod-openapi";
import { authMiddleware, type Variables } from "../auth/middleware.js";
import type { ConvexAccountRepository } from "../db/accountRepository.js";
import { env } from "../env.js";
import {
  createMarketPriceService,
  marketPriceQuerySchema,
} from "../marketPrices/index.js";
import {
  durableCardmarketHistory,
  durableCardmarketJobStatus,
  durableCardmarketResult,
} from "../marketPrices/durableCardmarket.js";

/** Authenticated research only: no pricing data or provider credentials in Convention. */
export function marketPriceRoutes(repo: ConvexAccountRepository) {
  const app = new OpenAPIHono<{ Variables: Variables }>();
  const service = createMarketPriceService();
  const requests = new Map<string, { start: number; count: number }>();
  const rateLimited = (owner: string, now: number) => {
    for (const [key, value] of requests)
      if (now - value.start >= 60_000) requests.delete(key);
    const window = requests.get(owner) ?? { start: now, count: 0 };
    if (window.count >= 30 || (!requests.has(owner) && requests.size >= 1000))
      return true;
    window.count++;
    requests.set(owner, window);
    return false;
  };
  app.use("/market-prices", authMiddleware(repo));
  app.use("/market-prices/*", authMiddleware(repo));
  app.get("/market-prices", async (c) => {
    c.header("Cache-Control", "private, no-store");
    if (Object.values(c.req.queries()).some((values) => values.length !== 1))
      return c.json({ error: "INVALID_MARKET_QUERY" }, 400);
    const parsed = marketPriceQuerySchema.safeParse(c.req.query());
    if (!parsed.success)
      return c.json(
        { error: "INVALID_MARKET_QUERY", details: parsed.error.flatten() },
        400,
      );
    // GET initiates an external marketplace request. A cross-site navigation carries
    // SameSite=Lax cookies, but cannot supply this CORS-gated application header.
    if (
      !c.req.header("authorization")?.match(/^Bearer\s+/i) &&
      ((c.req.header("origin") !== env.WEB_ORIGIN &&
        !(
          c.req.header("origin") === undefined &&
          c.req.header("sec-fetch-site") === "same-origin"
        )) ||
        c.req.header("x-market-research") !== "1")
    )
      return c.json({ error: "MARKET_ORIGIN_REQUIRED" }, 403);
    const now = Date.now(),
      owner = c.get("ownerId");
    if (rateLimited(owner, now)) {
      c.header("Retry-After", "60");
      return c.json(
        { error: "MARKET_RATE_LIMIT", message: "Réessayez dans une minute." },
        429,
      );
    }
    if (parsed.data.source === "cardmarket") {
      const result = await durableCardmarketResult(
        parsed.data,
        c.get("ownerId"),
      );
      return c.json(result, result.status === "pending" ? 202 : 200);
    }
    return c.json(await service.search(parsed.data));
  });
  app.get("/market-prices/history", async (c) => {
    c.header("Cache-Control", "private, no-store");
    if (Object.values(c.req.queries()).some((values) => values.length !== 1))
      return c.json({ error: "INVALID_MARKET_QUERY" }, 400);
    const parsed = marketPriceQuerySchema.safeParse(c.req.query());
    if (!parsed.success || parsed.data.source !== "cardmarket")
      return c.json({ error: "INVALID_MARKET_QUERY" }, 400);
    if (
      !c.req.header("authorization")?.match(/^Bearer\s+/i) &&
      ((c.req.header("origin") !== env.WEB_ORIGIN &&
        !(
          c.req.header("origin") === undefined &&
          c.req.header("sec-fetch-site") === "same-origin"
        )) ||
        c.req.header("x-market-research") !== "1")
    )
      return c.json({ error: "MARKET_ORIGIN_REQUIRED" }, 403);
    if (rateLimited(c.get("ownerId"), Date.now())) {
      c.header("Retry-After", "60");
      return c.json({ error: "MARKET_RATE_LIMIT" }, 429);
    }
    const result = await durableCardmarketHistory(
      parsed.data,
      c.get("ownerId"),
    );
    return result
      ? c.json(result)
      : c.json({ error: "MARKET_HISTORY_UNAVAILABLE" }, 503);
  });
  app.get("/market-prices/jobs/:id", async (c) => {
    c.header("Cache-Control", "private, no-store");
    if (
      !c.req.header("authorization")?.match(/^Bearer\s+/i) &&
      ((c.req.header("origin") !== env.WEB_ORIGIN &&
        !(
          c.req.header("origin") === undefined &&
          c.req.header("sec-fetch-site") === "same-origin"
        )) ||
        c.req.header("x-market-research") !== "1")
    )
      return c.json({ error: "MARKET_ORIGIN_REQUIRED" }, 403);
    if (!env.CARDMARKET_API_SERVICE_SECRET)
      return c.json({ error: "MARKET_WORKER_DISABLED" }, 503);
    if (rateLimited(c.get("ownerId"), Date.now())) {
      c.header("Retry-After", "60");
      return c.json({ error: "MARKET_RATE_LIMIT" }, 429);
    }
    const result = await durableCardmarketJobStatus(c.req.param("id"));
    return result
      ? c.json(result)
      : c.json({ error: "MARKET_JOB_NOT_FOUND" }, 404);
  });
  return app;
}
