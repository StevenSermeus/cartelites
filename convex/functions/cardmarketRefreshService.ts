"use node";
import { timingSafeEqual } from "node:crypto";
import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { action } from "./_generated/server";
export const execute = action({
  args: { secret: v.string(), operation: v.string(), payload: v.any() },
  handler: async (ctx, args) => {
    const apiOps = new Set(["ensure", "history", "jobStatus"]);
    const workerOps = new Set([
      "plan",
      "reconcileStock",
      "claim",
      "permit",
      "sessionPermit",
      "releasePermit",
      "sessionState",
      "sessionGet",
      "configGet",
      "configSet",
      "accountClaim",
      "accountHeartbeat",
      "accountRelease",
      "accountReset",
      "credentialsGet",
      "credentialsSet",
      "diagnosticStart",
      "diagnosticGet",
      "diagnosticClaim",
      "diagnosticHeartbeat",
      "diagnosticFinish",
      "cooldown",
      "prune",
      "status",
      "heartbeat",
      "defer",
      "commit",
      "fail",
    ]);
    if (!apiOps.has(args.operation) && !workerOps.has(args.operation))
      throw new Error("UNAUTHORIZED_CARDMARKET_OPERATION");
    const expected = Buffer.from(
        (apiOps.has(args.operation)
          ? process.env.CARDMARKET_API_SERVICE_SECRET
          : process.env.CARDMARKET_WORKER_SERVICE_SECRET) ?? "",
      ),
      received = Buffer.from(args.secret);
    if (
      !expected.length ||
      expected.length !== received.length ||
      !timingSafeEqual(expected, received)
    )
      throw new Error("UNAUTHORIZED_CARDMARKET_SERVICE");
    const dailyQuota = Math.max(
      1,
      Math.min(
        10_000,
        Number(process.env.CARDMARKET_ON_DEMAND_TARGETS_PER_DAY) || 1000,
      ),
    );
    const payload = {
      ...args.payload,
      ...(["status"].includes(args.operation)
        ? {
            model:
              process.env.DATA_MODEL === "canonical" ? "canonical" : "legacy",
          }
        : {}),
      ...(args.operation === "ensure" ? { dailyQuota } : {}),
    };
    return ctx.runMutation(
      makeFunctionReference<"mutation">("cardmarketRefresh:dispatch"),
      { operation: args.operation, payload },
    );
  },
});
