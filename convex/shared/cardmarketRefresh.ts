import { marketLinksDefinition } from "./catalogLinks";
import { resolveDefinition } from "./catalog";
import {
  cardmarketProfileKey,
  canonicalCardmarketLanguage,
} from "../../packages/domain/src/cardmarketProfileKey";
import {
  cardmarketMappedFinish,
  cardmarketMappedVariantFlags,
} from "../../packages/domain/src/cardmarketLinks";

async function updateProfileInterest(
  ctx: any,
  profileId: any,
  count: number,
  now: number,
) {
  const profile = await ctx.db.get(profileId);
  if (!profile) return;
  const next = Math.max(0, count);
  await ctx.db.patch(profileId, { activeInterestCount: next });
  if (next === 0) {
    const targets = await ctx.db
      .query("marketRefreshTargets")
      .withIndex("by_profile_condition", (q: any) =>
        q.eq("profileId", profileId),
      )
      .take(7);
    for (const target of targets) {
      await ctx.db.patch(target._id, { active: false, activeJobId: undefined });
      if (target.activeJobId) {
        const job = await ctx.db.get(target.activeJobId);
        if (job && ["queued", "running"].includes(job.state))
          await ctx.db.patch(job._id, {
            state: "cancelled",
            completedAt: now,
            errorCode: "stock_interest_removed",
          });
      }
    }
  }
}

async function getProviderControl(ctx: any, now: number) {
  let control = await ctx.db
    .query("marketProviderControl")
    .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
    .unique();
  if (!control) {
    const id = await ctx.db.insert("marketProviderControl", {
      key: "cardmarket",
      nextRequestAt: 0,
      cooldownUntil: 0,
      sessionState: "unknown",
      windowStart: now,
      windowCount: 0,
      fairnessWindowAt: now,
      scheduledRequestCount: 0,
      interactiveRequestCount: 0,
      requestIntervalMs: 30_000,
      schedulingMode: "balanced",
      settingsUpdatedAt: now,
    });
    control = await ctx.db.get(id);
  } else {
    const requestIntervalMs =
      Number.isSafeInteger(control.requestIntervalMs) &&
      control.requestIntervalMs >= 1_000 &&
      control.requestIntervalMs <= 300_000
        ? control.requestIntervalMs
        : 30_000;
    const schedulingMode =
      control.schedulingMode === "convention" ||
      control.schedulingMode === "balanced"
        ? control.schedulingMode
        : "balanced";
    if (
      control.requestIntervalMs !== requestIntervalMs ||
      control.schedulingMode !== schedulingMode
    ) {
      await ctx.db.patch(control._id, {
        requestIntervalMs,
        schedulingMode,
        settingsUpdatedAt: now,
      });
      control = {
        ...control,
        requestIntervalMs,
        schedulingMode,
        settingsUpdatedAt: now,
      };
    }
  }
  return control;
}

async function accountLease(
  ctx: any,
  workerId: string,
  accountId: string,
  token: string,
  now: number,
) {
  const account = await ctx.db
    .query("marketWorkerAccounts")
    .withIndex("by_account", (q: any) => q.eq("accountId", accountId))
    .unique();
  const credentials = await ctx.db
    .query("marketWorkerCredentials")
    .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
    .unique();
  const configured =
    credentials?.accounts.some((entry: any) => entry.accountId === accountId) ??
    false;
  return configured &&
    account &&
    account.leaseOwner === workerId &&
    account.leaseToken === token &&
    (account.leaseUntil ?? 0) > now
    ? account
    : null;
}

async function validateSessionAccount(
  ctx: any,
  session: any,
  payload: any,
  now: number,
) {
  if (!session?.accountId && !session?.accountToken)
    return !payload?.accountId && !payload?.accountToken;
  if (
    !session.accountId ||
    !session.accountToken ||
    payload?.accountId !== session.accountId ||
    payload?.accountToken !== session.accountToken
  )
    return false;
  const account = await accountLease(
    ctx,
    session.workerId,
    session.accountId,
    session.accountToken,
    now,
  );
  return !!account && !account.blockedState;
}

function sessionUsableForJobs(session: any) {
  return (
    session?.state === "ready" ||
    (session?.state === "anonymous" &&
      !session.accountId &&
      !session.accountToken)
  );
}

const encryptedAccountKeys = [
  "accountId",
  "version",
  "keyId",
  "iv",
  "tag",
  "ciphertext",
].sort();
const base64Pattern =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
function base64ByteLength(value: string) {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return (value.length / 4) * 3 - padding;
}
function validEncryptedAccount(value: any) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (
    JSON.stringify(Object.keys(value).sort()) !==
    JSON.stringify(encryptedAccountKeys)
  )
    return false;
  if (
    typeof value.accountId !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.accountId)
  )
    return false;
  if (
    value.version !== 1 ||
    typeof value.keyId !== "string" ||
    !/^[a-f0-9]{16}$/.test(value.keyId)
  )
    return false;
  if (
    typeof value.iv !== "string" ||
    !base64Pattern.test(value.iv) ||
    base64ByteLength(value.iv) !== 12
  )
    return false;
  if (
    typeof value.tag !== "string" ||
    !base64Pattern.test(value.tag) ||
    base64ByteLength(value.tag) !== 16
  )
    return false;
  if (
    typeof value.ciphertext !== "string" ||
    !base64Pattern.test(value.ciphertext)
  )
    return false;
  const ciphertextBytes = base64ByteLength(value.ciphertext);
  return ciphertextBytes > 0 && ciphertextBytes <= 8192;
}
function encryptedRecordJson(value: any) {
  return JSON.stringify([
    value.accountId,
    value.version,
    value.keyId,
    value.iv,
    value.tag,
    value.ciphertext,
  ]);
}
const diagnosticOutcomes = [
  "completed",
  "rate_limited",
  "challenge",
  "login_needed",
  "session_mismatch",
  "unavailable",
  "timeout",
  "lease_lost",
] as const;
const diagnosticProductUrl =
  "https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837";
function diagnosticPublicStatus(row: any) {
  if (!row) return null;
  return {
    generation: row.generation,
    state: row.state,
    mode: row.mode,
    sampleCount: row.sampleCount,
    createdAt: row.createdAt,
    startedAt: row.startedAt ?? null,
    completedAt: row.completedAt ?? null,
    deadlineAt: row.deadlineAt ?? null,
    outcome: row.outcome ?? null,
    requests: row.requests ?? null,
    successful: row.successful ?? null,
    lastHttpStatus: row.lastHttpStatus ?? null,
    elapsedMs: row.elapsedMs ?? null,
    observedIntervalMs: row.observedIntervalMs ?? null,
    retryAt: row.retryAt ?? null,
    requestIntervalMs: row.requestIntervalMs ?? null,
    lastAnonymous: row.lastAnonymous ?? null,
    lastAuthenticated: row.lastAuthenticated ?? null,
  };
}

function diagnosticSummary(row: any) {
  return {
    generation: row.generation,
    mode: row.mode,
    sampleCount: row.sampleCount,
    createdAt: row.createdAt,
    startedAt: row.startedAt ?? null,
    completedAt: row.completedAt ?? null,
    state: row.state,
    outcome: row.outcome ?? null,
    requests: row.requests ?? null,
    successful: row.successful ?? null,
    lastHttpStatus: row.lastHttpStatus ?? null,
    elapsedMs: row.elapsedMs ?? null,
    observedIntervalMs: row.observedIntervalMs ?? null,
    retryAt: row.retryAt ?? null,
    requestIntervalMs: row.requestIntervalMs ?? null,
  };
}

async function expireDiagnosticIfNeeded(ctx: any, row: any, now: number) {
  if (!row) return row;
  const queuedExpired =
    row.state === "queued" && now - row.createdAt >= 600_000;
  const runningExpired =
    row.state === "running" &&
    ((row.deadlineAt ?? 0) <= now || (row.leaseUntil ?? 0) <= now);
  if (!queuedExpired && !runningExpired) return row;
  const outcome =
    queuedExpired || (row.deadlineAt ?? 0) <= now ? "timeout" : "lease_lost";
  const patch = {
    state: "expired" as const,
    outcome,
    completedAt: now,
    workerId: undefined,
    leaseToken: undefined,
    leaseUntil: undefined,
    accountId: undefined,
    accountToken: undefined,
  };
  const summary = {
    ...diagnosticSummary(row),
    completedAt: now,
    state: "expired",
    outcome,
  };
  Object.assign(
    patch as any,
    row.mode === "anonymous"
      ? { lastAnonymous: summary }
      : { lastAuthenticated: summary },
  );
  await ctx.db.patch(row._id, patch);
  return { ...row, ...patch };
}

/** Private dispatch used only by the secret-guarded Node action in each backend model. */
export const cardmarketDispatch = async (
  ctx: any,
  { operation, payload }: { operation: string; payload: any },
): Promise<unknown> => {
  const now = Date.now();
  if (operation === "diagnosticStart") {
    const mode = payload?.mode,
      sampleCount = payload?.sampleCount ?? 5;
    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload) ||
      Object.keys(payload).some((key) => !["mode", "sampleCount"].includes(key))
    )
      throw new Error("INVALID_DIAGNOSTIC_REQUEST");
    if (mode !== "anonymous" && mode !== "authenticated")
      throw new Error("INVALID_DIAGNOSTIC_MODE");
    if (
      !Number.isSafeInteger(sampleCount) ||
      sampleCount < 1 ||
      sampleCount > 20
    )
      throw new Error("INVALID_DIAGNOSTIC_SAMPLE_COUNT");
    let row = await ctx.db
      .query("marketCardmarketDiagnostic")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    row = await expireDiagnosticIfNeeded(ctx, row, now);
    if (row && (row.state === "queued" || row.state === "running"))
      return {
        ...diagnosticPublicStatus(row),
        active: true,
        busy: row.mode !== mode,
      };
    const generation = (row?.generation ?? 0) + 1,
      fence = (row?.fence ?? 0) + 1;
    const value = {
      key: "cardmarket" as const,
      generation,
      state: "queued" as const,
      mode,
      sampleCount,
      createdAt: now,
      fence,
      startedAt: undefined,
      completedAt: undefined,
      deadlineAt: undefined,
      workerId: undefined,
      leaseToken: undefined,
      leaseUntil: undefined,
      outcome: undefined,
      requests: undefined,
      successful: undefined,
      lastHttpStatus: undefined,
      elapsedMs: undefined,
      observedIntervalMs: undefined,
      retryAt: undefined,
      requestIntervalMs: undefined,
      accountId: undefined,
      accountToken: undefined,
    };
    if (row) await ctx.db.patch(row._id, value);
    else await ctx.db.insert("marketCardmarketDiagnostic", value);
    return {
      generation,
      state: "queued",
      mode,
      sampleCount,
      createdAt: now,
      active: true,
      busy: false,
    };
  }
  if (operation === "diagnosticGet") {
    let row = await ctx.db
      .query("marketCardmarketDiagnostic")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    row = await expireDiagnosticIfNeeded(ctx, row, now);
    return diagnosticPublicStatus(row);
  }
  if (operation === "diagnosticClaim") {
    const workerId = payload?.workerId;
    if (
      typeof workerId !== "string" ||
      workerId.length < 1 ||
      workerId.length > 100
    )
      throw new Error("INVALID_DIAGNOSTIC_CLAIM");
    let row = await ctx.db
      .query("marketCardmarketDiagnostic")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    row = await expireDiagnosticIfNeeded(ctx, row, now);
    if (!row || row.state !== "queued") return null;
    const accountId = payload?.accountId,
      accountToken = payload?.accountToken,
      credentialsRevision = payload?.credentialsRevision;
    if ((accountId === undefined) !== (accountToken === undefined)) return null;
    if (accountId !== undefined) {
      if (!Number.isSafeInteger(credentialsRevision)) return null;
      const credentials = await ctx.db
        .query("marketWorkerCredentials")
        .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
        .unique();
      if (!credentials || credentials.revision !== credentialsRevision)
        return null;
      if (!(await accountLease(ctx, workerId, accountId, accountToken, now)))
        return null;
    }
    const session = await ctx.db
      .query("marketWorkerSessions")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    const sessionState =
      session && accountId && session.accountId !== accountId
        ? "session_mismatch"
        : (session?.state ?? "unknown");
    if (row.mode === "authenticated" && !accountId) return null;
    const control = await getProviderControl(ctx, now),
      token = `${row.generation}:${row.fence + 1}:${now}:${workerId}`,
      deadlineAt = now + 600_000;
    await ctx.db.patch(row._id, {
      state: "running",
      workerId,
      leaseToken: token,
      leaseUntil: now + 120_000,
      startedAt: now,
      deadlineAt,
      fence: row.fence + 1,
      accountId,
      accountToken,
      requestIntervalMs: control?.requestIntervalMs ?? 30_000,
    });
    return {
      generation: row.generation,
      token,
      mode: row.mode,
      sampleCount: row.sampleCount,
      productUrl: diagnosticProductUrl,
      requestIntervalMs: control?.requestIntervalMs ?? 30_000,
      deadlineAt,
      sessionState,
      accountBlockedState:
        accountId && session?.accountId === accountId
          ? ((await accountLease(ctx, workerId, accountId, accountToken, now))
              ?.blockedState ?? null)
          : null,
    };
  }
  if (operation === "diagnosticHeartbeat") {
    const { workerId, generation, token } = payload;
    const row = await ctx.db
      .query("marketCardmarketDiagnostic")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    if (
      !row ||
      row.generation !== generation ||
      row.state !== "running" ||
      row.workerId !== workerId ||
      row.leaseToken !== token ||
      (row.leaseUntil ?? 0) <= now ||
      (row.deadlineAt ?? 0) <= now
    )
      return { ok: false };
    if (
      payload?.accountId !== row.accountId ||
      payload?.accountToken !== row.accountToken
    )
      return { ok: false };
    if (row.accountId !== undefined) {
      const account = await accountLease(
        ctx,
        workerId,
        row.accountId,
        row.accountToken,
        now,
      );
      if (!account) return { ok: false };
    }
    const leaseUntil = Math.min(now + 120_000, row.deadlineAt!);
    await ctx.db.patch(row._id, { leaseUntil });
    return { ok: true, leaseUntil };
  }
  if (operation === "diagnosticFinish") {
    const { workerId, generation, token, result } = payload;
    const row = await ctx.db
      .query("marketCardmarketDiagnostic")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    const deadlineTimeout =
      result?.outcome === "timeout" &&
      (row?.deadlineAt ?? Infinity) <= now &&
      row?.leaseUntil === row?.deadlineAt &&
      now <= (row?.deadlineAt ?? 0) + 60_000;
    if (
      !row ||
      row.generation !== generation ||
      row.state !== "running" ||
      row.workerId !== workerId ||
      row.leaseToken !== token ||
      ((row.leaseUntil ?? 0) <= now && !deadlineTimeout)
    )
      return { finished: false, reason: "fenced" };
    if (
      payload?.accountId !== row.accountId ||
      payload?.accountToken !== row.accountToken
    )
      return { finished: false, reason: "account_binding_invalid" };
    if (row.accountId !== undefined) {
      const account = await accountLease(
        ctx,
        workerId,
        row.accountId,
        row.accountToken,
        now,
      );
      if (!account) return { finished: false, reason: "account_lease_expired" };
    }
    if (
      !result ||
      typeof result !== "object" ||
      Array.isArray(result) ||
      Object.keys(result).some(
        (key) =>
          ![
            "outcome",
            "requests",
            "successful",
            "lastHttpStatus",
            "elapsedMs",
            "observedIntervalMs",
            "retryAt",
          ].includes(key),
      ) ||
      !diagnosticOutcomes.includes(result.outcome) ||
      !Number.isSafeInteger(result.requests) ||
      result.requests < 0 ||
      result.requests > row.sampleCount ||
      !Number.isSafeInteger(result.successful) ||
      result.successful < 0 ||
      result.successful > result.requests ||
      !Number.isSafeInteger(result.elapsedMs) ||
      result.elapsedMs < 0 ||
      result.elapsedMs > 600_000 ||
      (result.lastHttpStatus !== undefined &&
        (!Number.isSafeInteger(result.lastHttpStatus) ||
          result.lastHttpStatus < 100 ||
          result.lastHttpStatus > 599)) ||
      (result.observedIntervalMs !== undefined &&
        (!Number.isSafeInteger(result.observedIntervalMs) ||
          result.observedIntervalMs < 0 ||
          result.observedIntervalMs > 600_000)) ||
      (result.retryAt !== undefined &&
        (!Number.isSafeInteger(result.retryAt) ||
          result.retryAt < 0 ||
          result.retryAt > now + 86_400_000))
    )
      throw new Error("INVALID_DIAGNOSTIC_RESULT");
    if (result.outcome !== "timeout" && (row.deadlineAt ?? 0) <= now)
      return { finished: false, reason: "deadline_expired" };
    const summary = {
      generation: row.generation,
      mode: row.mode,
      sampleCount: row.sampleCount,
      createdAt: row.createdAt,
      startedAt: row.startedAt ?? null,
      completedAt: now,
      state: result.outcome === "timeout" ? "expired" : "completed",
      outcome: result.outcome,
      requests: result.requests,
      successful: result.successful,
      lastHttpStatus: result.lastHttpStatus ?? null,
      elapsedMs: result.elapsedMs,
      observedIntervalMs: result.observedIntervalMs ?? null,
      requestIntervalMs: row.requestIntervalMs ?? null,
      retryAt: result.retryAt ?? null,
    };
    await ctx.db.patch(row._id, {
      state: result.outcome === "timeout" ? "expired" : "completed",
      completedAt: now,
      outcome: result.outcome,
      requests: result.requests,
      successful: result.successful,
      lastHttpStatus: result.lastHttpStatus,
      elapsedMs: result.elapsedMs,
      observedIntervalMs: result.observedIntervalMs,
      retryAt: result.retryAt,
      ...(row.mode === "anonymous"
        ? { lastAnonymous: summary }
        : { lastAuthenticated: summary }),
      leaseToken: undefined,
      leaseUntil: undefined,
      accountId: undefined,
      accountToken: undefined,
    });
    return { finished: true, generation };
  }
  if (operation === "credentialsGet") {
    const stored = await ctx.db
      .query("marketWorkerCredentials")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    return {
      revision: stored?.revision ?? 0,
      accounts: stored?.accounts ?? [],
    };
  }
  if (operation === "credentialsSet") {
    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload) ||
      JSON.stringify(Object.keys(payload).sort()) !==
        JSON.stringify(["accounts", "expectedRevision"])
    )
      throw new Error("INVALID_CREDENTIALS_UPDATE");
    if (
      !Number.isSafeInteger(payload.expectedRevision) ||
      payload.expectedRevision < 0
    )
      throw new Error("INVALID_CREDENTIALS_REVISION");
    if (
      !Array.isArray(payload.accounts) ||
      payload.accounts.length > 2 ||
      payload.accounts.some((account: any) => !validEncryptedAccount(account))
    )
      throw new Error("INVALID_ENCRYPTED_ACCOUNTS");
    const accountIds = payload.accounts.map(
      (account: any) => account.accountId,
    );
    if (new Set(accountIds).size !== accountIds.length)
      throw new Error("DUPLICATE_CREDENTIAL_ACCOUNT");
    const stored = await ctx.db
      .query("marketWorkerCredentials")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    const currentRevision = stored?.revision ?? 0;
    if (payload.expectedRevision !== currentRevision)
      throw new Error("CREDENTIALS_REVISION_CONFLICT");
    const previous = new Map<string, any>(
      (stored?.accounts ?? []).map((account: any) => [
        account.accountId,
        account,
      ]),
    );
    const next = new Map<string, any>(
      payload.accounts.map((account: any) => [account.accountId, account]),
    );
    const changedOrRemoved: string[] = [];
    const removed: string[] = [];
    for (const [accountId, oldRecord] of previous) {
      const newRecord = next.get(accountId);
      if (
        !newRecord ||
        encryptedRecordJson(oldRecord) !== encryptedRecordJson(newRecord)
      ) {
        changedOrRemoved.push(accountId);
        if (!newRecord) removed.push(accountId);
      }
    }
    for (const accountId of next.keys())
      if (!previous.has(accountId)) changedOrRemoved.push(accountId);
    for (const accountId of changedOrRemoved) {
      const account = await ctx.db
        .query("marketWorkerAccounts")
        .withIndex("by_account", (q: any) => q.eq("accountId", accountId))
        .unique();
      if (account)
        await ctx.db.patch(account._id, {
          leaseOwner: undefined,
          leaseToken: undefined,
          leaseUntil: undefined,
          blockedState:
            !removed.includes(accountId) &&
            account.blockedState === "login_needed"
              ? undefined
              : account.blockedState,
          updatedAt: now,
        });
      const sessions = await ctx.db
        .query("marketWorkerSessions")
        .withIndex("by_account", (q: any) => q.eq("accountId", accountId))
        .collect();
      for (const session of sessions)
        await ctx.db.patch(session._id, {
          accountId: undefined,
          accountToken: undefined,
          state: "unknown",
          updatedAt: now,
        });
      if (removed.includes(accountId)) {
        const assignments = await ctx.db
          .query("marketWorkerAccountAssignments")
          .withIndex("by_account", (q: any) => q.eq("accountId", accountId))
          .collect();
        for (const assignment of assignments)
          await ctx.db.delete(assignment._id);
      }
    }
    const revision = currentRevision + 1;
    if (stored)
      await ctx.db.patch(stored._id, {
        revision,
        accounts: payload.accounts,
        updatedAt: now,
      });
    else
      await ctx.db.insert("marketWorkerCredentials", {
        key: "cardmarket",
        revision,
        accounts: payload.accounts,
        updatedAt: now,
      });
    return { revision };
  }
  if (operation === "configGet") {
    const control = await getProviderControl(ctx, now);
    return {
      requestIntervalMs: control?.requestIntervalMs ?? 30_000,
      schedulingMode: control?.schedulingMode ?? "balanced",
      updatedAt: control?.settingsUpdatedAt ?? now,
    };
  }
  if (operation === "configSet") {
    const requestIntervalMs = payload?.requestIntervalMs;
    const schedulingMode = payload?.schedulingMode;
    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload) ||
      Object.keys(payload).some(
        (key) => !["requestIntervalMs", "schedulingMode"].includes(key),
      ) ||
      Object.keys(payload).length === 0
    )
      throw new Error("INVALID_CONFIG_UPDATE");
    if (
      requestIntervalMs !== undefined &&
      (!Number.isSafeInteger(requestIntervalMs) ||
        requestIntervalMs < 1_000 ||
        requestIntervalMs > 300_000)
    )
      throw new Error("INVALID_REQUEST_INTERVAL");
    if (
      schedulingMode !== undefined &&
      schedulingMode !== "balanced" &&
      schedulingMode !== "convention"
    )
      throw new Error("INVALID_SCHEDULING_MODE");
    const control = await getProviderControl(ctx, now);
    if (!control) throw new Error("PROVIDER_CONTROL_UNAVAILABLE");
    const updatedInterval =
      requestIntervalMs ?? control.requestIntervalMs ?? 30_000;
    const updatedMode = schedulingMode ?? control.schedulingMode ?? "balanced";
    await ctx.db.patch(control._id, {
      requestIntervalMs: updatedInterval,
      schedulingMode: updatedMode,
      settingsUpdatedAt: now,
    });
    return {
      requestIntervalMs: updatedInterval,
      schedulingMode: updatedMode,
      updatedAt: now,
      cooldownUntil: control.cooldownUntil,
      nextRequestAt: control.nextRequestAt,
    };
  }
  if (operation === "sessionGet") {
    const workerId = payload?.workerId;
    if (
      typeof workerId !== "string" ||
      workerId.length < 1 ||
      workerId.length > 100
    )
      throw new Error("INVALID_WORKER_ID");
    const session = await ctx.db
      .query("marketWorkerSessions")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    return session
      ? {
          state: session.state,
          accountId: session.accountId ?? null,
          accountToken: session.accountToken ?? null,
        }
      : { state: "unknown", accountId: null, accountToken: null };
  }
  if (operation === "accountClaim") {
    const workerId = payload?.workerId,
      accountIds = payload?.accountIds,
      credentialsRevision = payload?.credentialsRevision;
    if (
      typeof workerId !== "string" ||
      workerId.length < 1 ||
      workerId.length > 100 ||
      !Array.isArray(accountIds) ||
      accountIds.length > 2 ||
      !Number.isSafeInteger(credentialsRevision) ||
      credentialsRevision < 0 ||
      accountIds.some(
        (id: unknown) => typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id),
      )
    )
      throw new Error("INVALID_ACCOUNT_CLAIM");
    const uniqueIds = [...new Set(accountIds as string[])];
    const credentials = await ctx.db
      .query("marketWorkerCredentials")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    if (
      !credentials ||
      credentials.revision !== credentialsRevision ||
      credentials.accounts.length === 0
    )
      return null;
    const configuredIds = credentials.accounts.map(
      (account: any) => account.accountId,
    );
    const assignment = await ctx.db
      .query("marketWorkerAccountAssignments")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    if (
      assignment &&
      (!uniqueIds.includes(assignment.accountId) ||
        !configuredIds.includes(assignment.accountId))
    )
      return null;
    const candidates = assignment
      ? [assignment.accountId]
      : configuredIds.filter((accountId: string) =>
          uniqueIds.includes(accountId),
        );
    for (const accountId of candidates) {
      const ownerAssignment = await ctx.db
        .query("marketWorkerAccountAssignments")
        .withIndex("by_account", (q: any) => q.eq("accountId", accountId))
        .unique();
      if (ownerAssignment && ownerAssignment.workerId !== workerId) {
        if (assignment) return null;
        continue;
      }
      let account = await ctx.db
        .query("marketWorkerAccounts")
        .withIndex("by_account", (q: any) => q.eq("accountId", accountId))
        .unique();
      if (account?.blockedState) return null;
      if (
        account?.leaseOwner === workerId &&
        (account.leaseUntil ?? 0) > now &&
        account.leaseToken
      )
        return {
          accountId,
          token: account.leaseToken,
          leaseUntil: account.leaseUntil,
        };
      if (account && (account.leaseUntil ?? 0) > now) {
        if (assignment) return null;
        continue;
      }
      const fence = (account?.fence ?? 0) + 1,
        token = `${accountId}:${fence}:${now}:${workerId}`;
      if (!assignment)
        await ctx.db.insert("marketWorkerAccountAssignments", {
          workerId,
          accountId,
          assignedAt: now,
        });
      if (account)
        await ctx.db.patch(account._id, {
          leaseOwner: workerId,
          leaseToken: token,
          leaseUntil: now + 180_000,
          fence,
          updatedAt: now,
        });
      else {
        const id = await ctx.db.insert("marketWorkerAccounts", {
          accountId,
          leaseOwner: workerId,
          leaseToken: token,
          leaseUntil: now + 180_000,
          fence,
          updatedAt: now,
        });
        account = await ctx.db.get(id);
      }
      return { accountId, token, leaseUntil: now + 180_000 };
    }
    return null;
  }
  if (operation === "accountHeartbeat") {
    const { workerId, accountId, token } = payload;
    const account = await accountLease(ctx, workerId, accountId, token, now);
    if (!account) return { ok: false };
    const leaseUntil = now + 180_000;
    await ctx.db.patch(account._id, { leaseUntil, updatedAt: now });
    return { ok: true, leaseUntil };
  }
  if (operation === "accountRelease") {
    const { workerId, accountId, token } = payload;
    const account = await accountLease(ctx, workerId, accountId, token, now);
    if (!account) return { released: false };
    await ctx.db.patch(account._id, {
      leaseOwner: undefined,
      leaseToken: undefined,
      leaseUntil: undefined,
      updatedAt: now,
    });
    const session = await ctx.db
      .query("marketWorkerSessions")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    if (session?.accountId === accountId && session.accountToken === token)
      await ctx.db.patch(session._id, {
        accountId: undefined,
        accountToken: undefined,
        state: "unknown",
        updatedAt: now,
      });
    return { released: true };
  }
  if (operation === "accountReset") {
    const { workerId, accountId, credentialsRevision } = payload;
    if (
      typeof workerId !== "string" ||
      workerId.length < 1 ||
      workerId.length > 100 ||
      typeof accountId !== "string" ||
      !/^[a-f0-9]{64}$/.test(accountId) ||
      !Number.isSafeInteger(credentialsRevision) ||
      credentialsRevision < 0
    )
      throw new Error("INVALID_ACCOUNT_RESET");
    const credentials = await ctx.db
      .query("marketWorkerCredentials")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    if (
      !credentials ||
      credentials.revision !== credentialsRevision ||
      !credentials.accounts.some((entry: any) => entry.accountId === accountId)
    )
      return null;
    let account = await ctx.db
      .query("marketWorkerAccounts")
      .withIndex("by_account", (q: any) => q.eq("accountId", accountId))
      .unique();
    const assignment = await ctx.db
      .query("marketWorkerAccountAssignments")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    if (assignment && assignment.accountId !== accountId) return null;
    const accountAssignment = await ctx.db
      .query("marketWorkerAccountAssignments")
      .withIndex("by_account", (q: any) => q.eq("accountId", accountId))
      .unique();
    if (accountAssignment && accountAssignment.workerId !== workerId)
      return null;
    if (
      account &&
      (account.leaseUntil ?? 0) > now &&
      account.leaseOwner !== workerId
    )
      return null;
    if (!assignment)
      await ctx.db.insert("marketWorkerAccountAssignments", {
        workerId,
        accountId,
        assignedAt: now,
      });
    const fence = (account?.fence ?? 0) + 1,
      token = `${accountId}:${fence}:${now}:${workerId}`;
    if (account)
      await ctx.db.patch(account._id, {
        leaseOwner: workerId,
        leaseToken: token,
        leaseUntil: now + 180_000,
        fence,
        blockedState: undefined,
        updatedAt: now,
      });
    else {
      const id = await ctx.db.insert("marketWorkerAccounts", {
        accountId,
        leaseOwner: workerId,
        leaseToken: token,
        leaseUntil: now + 180_000,
        fence,
        updatedAt: now,
      });
      account = await ctx.db.get(id);
    }
    return { accountId, token, leaseUntil: now + 180_000 };
  }
  if (operation === "ensure") {
    const {
      key,
      productUrl,
      cardName,
      language,
      finish,
      flags,
      condition,
      priority = 0,
    } = payload;
    const ownerId =
      typeof payload.ownerId === "string" && payload.ownerId.length <= 200
        ? payload.ownerId
        : "unknown";
    let profile = await ctx.db
      .query("marketRefreshProfiles")
      .withIndex("by_key", (q: any) => q.eq("key", key))
      .unique();
    let existingTarget = profile
      ? await ctx.db
          .query("marketRefreshTargets")
          .withIndex("by_profile_condition", (q: any) =>
            q.eq("profileId", profile!._id).eq("condition", condition),
          )
          .unique()
      : null;
    const requiresQuota =
      (!profile || profile.activeInterestCount === 0) && !existingTarget;
    const day = new Date(now).toISOString().slice(0, 10),
      quotaKey = `${ownerId}:${day}`;
    let quota = requiresQuota
      ? await ctx.db
          .query("marketOnDemandQuota")
          .withIndex("by_key", (q: any) => q.eq("key", quotaKey))
          .unique()
      : null;
    const dailyQuota = Math.max(
      1,
      Math.min(10_000, Number(payload.dailyQuota) || 1000),
    );
    if (requiresQuota && (quota?.targets ?? 0) >= dailyQuota)
      return {
        quotaExceeded: true,
        quotaLimit: dailyQuota,
        targetId: null,
        jobId: null,
        current: null,
        job: null,
      };
    const productKey = `cm:${productUrl}`;
    let product = await ctx.db
      .query("marketProducts")
      .withIndex("by_key", (q: any) => q.eq("key", productKey))
      .unique();
    if (!product) {
      const externalProductId = new URL(productUrl).searchParams.get(
        "idProduct",
      );
      const id = await ctx.db.insert("marketProducts", {
        source: "cardmarket",
        key: productKey,
        url: productUrl,
        name: cardName,
        externalProductId,
        firstSeenAt: now,
        lastSeenAt: now,
      });
      product = await ctx.db.get(id);
    }
    if (!product) throw new Error("PRODUCT_CREATE_FAILED");
    const policy = language.toLowerCase() === "fr" ? "be_fr" : "all";
    let finishEvidence: "unknown" | "catalogue_printing" = "unknown";
    let mappingState: "verified" | "mapping_required" = "mapping_required";
    const externalProductId = new URL(productUrl).searchParams.get("idProduct");
    if (externalProductId) {
      const catalogueLanguage =
        language === "zh-hans"
          ? "zh-Hans"
          : language === "zh-hant"
            ? "zh-Hant"
            : language;
      const mapping = await resolveDefinition.handler(ctx, {
        gameId: "pokemon",
        language: catalogueLanguage,
        provider: "cardmarket",
        externalId: externalProductId,
      });
      if (mapping.status === "ok") {
        const item = mapping.item,
          reference = mapping.reference;
        const mappedFinish = cardmarketMappedFinish(
          {
            finish: typeof item?.finish === "string" ? item.finish : undefined,
            reverseHolo: reference?.reverseHolo === true,
          },
          undefined,
        );
        const mappedFlags = cardmarketMappedVariantFlags({
          edition: item?.edition,
          variant: item?.variant,
        });
        if (
          mappedFinish === finish &&
          mappedFlags &&
          JSON.stringify(mappedFlags) === JSON.stringify(flags)
        ) {
          finishEvidence = "catalogue_printing";
          mappingState = "verified";
        }
      }
    }
    if (!profile) {
      const id = await ctx.db.insert("marketRefreshProfiles", {
        key,
        productId: product._id,
        productUrl,
        cardName,
        language,
        finish,
        flags,
        currency: "EUR",
        finishEvidence,
        countryPolicy: policy,
        policyVersion: 1,
        mappingState,
        activeInterestCount: 0,
        lastInterestAt: now,
      });
      profile = await ctx.db.get(id);
    }
    if (!profile) throw new Error("PROFILE_CREATE_FAILED");
    if (
      finishEvidence === "catalogue_printing" &&
      profile.finishEvidence === "unknown"
    )
      await ctx.db.patch(profile._id, {
        finishEvidence: "catalogue_printing",
        mappingState: "verified",
      });
    if (
      profile.countryPolicy !== policy ||
      profile.productUrl !== productUrl ||
      profile.finish !== finish ||
      JSON.stringify(profile.flags) !== JSON.stringify(flags)
    )
      throw new Error("PROFILE_POLICY_MISMATCH");
    let target = existingTarget;
    if (!target) {
      const id = await ctx.db.insert("marketRefreshTargets", {
        profileId: profile._id,
        condition,
        dueAt: now,
        nextRetryAt: now,
        fence: 0,
        lastUsedAt: now,
        active: profile.activeInterestCount > 0,
      });
      target = await ctx.db.get(id);
    }
    if (!target) throw new Error("TARGET_CREATE_FAILED");
    if (requiresQuota) {
      if (quota)
        await ctx.db.patch(quota._id, {
          targets: quota.targets + 1,
          updatedAt: now,
        });
      else
        await ctx.db.insert("marketOnDemandQuota", {
          key: quotaKey,
          ownerId,
          day,
          targets: 1,
          updatedAt: now,
        });
    }
    await ctx.db.patch(target._id, { lastUsedAt: now });
    const current = await ctx.db
      .query("marketCurrentOffers")
      .withIndex("by_target", (q: any) => q.eq("targetId", target!._id))
      .unique();
    const emptyExpired =
      current &&
      current.coverage === "exhausted" &&
      current.offers.length === 0 &&
      now - current.observedAt > 2 * 3600_000;
    const shouldRefresh =
      target.nextRetryAt <= now &&
      (!current ||
        emptyExpired ||
        now - current.observedAt > 24 * 3600_000 ||
        (current.coverage === "partial" &&
          now - current.receivedAt >= 6 * 3600_000));
    let job = target.activeJobId ? await ctx.db.get(target.activeJobId) : null;
    if (shouldRefresh && (!job || !["queued", "running"].includes(job.state))) {
      const id = await ctx.db.insert("marketRefreshJobs", {
        targetId: target._id,
        state: "queued",
        priority,
        createdAt: now,
        eligibleAt: now,
        attempts: 0,
      });
      await ctx.db.patch(target._id, {
        activeJobId: id,
        lastJobId: id,
        lastJobState: "queued",
      });
      job = await ctx.db.get(id);
    } else if (
      shouldRefresh &&
      job?.state === "queued" &&
      priority > job.priority
    )
      await ctx.db.patch(job._id, { priority });
    const liveJob = job ? await ctx.db.get(job._id) : null;
    return {
      targetId: target._id,
      jobId: liveJob?._id,
      job: liveJob ? { id: liveJob._id, state: liveJob.state } : null,
      current,
      lastJobId: target.lastJobId,
      lastJobState: target.lastJobState,
      lastJobCompletedAt: target.lastJobCompletedAt,
      nextRetryAt: target.nextRetryAt,
      lastError: target.lastError,
    };
  }
  if (operation === "history") {
    const target = await ctx.db.get(payload?.targetId);
    if (!target) return null;
    const limit = Math.max(1, Math.min(100, Number(payload?.limit) || 100));
    const page = await ctx.db
      .query("marketPriceDaily")
      .withIndex("by_target_day", (q: any) => q.eq("targetId", target._id))
      .order("desc")
      .paginate({ numItems: limit, cursor: payload?.cursor ?? null });
    return {
      points: page.page,
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  }
  if (operation === "plan") {
    const limit = Math.max(1, Math.min(200, Number(payload?.limit) || 100));
    let state = await ctx.db
      .query("marketRefreshMaintenance")
      .withIndex("by_key", (q: any) => q.eq("key", "plan"))
      .unique();
    if (!state) {
      const id = await ctx.db.insert("marketRefreshMaintenance", {
        key: "plan",
        cursor: null,
        phase: "scan",
        startedAt: now,
        updatedAt: now,
        processed: 0,
      });
      state = await ctx.db.get(id);
    }
    const page = await ctx.db
      .query("marketRefreshTargets")
      .withIndex("by_due", (q: any) => q.eq("active", true).lte("dueAt", now))
      .paginate({ numItems: limit, cursor: state?.cursor ?? null });
    let queued = 0;
    for (const target of page.page as any[]) {
      if (target.activeJobId) {
        const j = await ctx.db.get(target.activeJobId);
        if (j && ["queued", "running"].includes(j.state)) continue;
      }
      const id = await ctx.db.insert("marketRefreshJobs", {
        targetId: target._id,
        state: "queued",
        priority: 0,
        createdAt: now,
        eligibleAt: now,
        attempts: 0,
      });
      await ctx.db.patch(target._id, {
        activeJobId: id,
        lastJobId: id,
        lastJobState: "queued",
      });
      queued++;
    }
    await ctx.db.patch(state!._id, {
      cursor: page.isDone ? null : page.continueCursor,
      updatedAt: now,
      processed: state!.processed + page.page.length,
    });
    return { scanned: page.page.length, queued, done: page.isDone };
  }
  if (operation === "reconcileStock") {
    const model = payload?.model === "canonical" ? "canonical" : "legacy";
    const limit = Math.max(1, Math.min(100, Number(payload?.limit) || 100));
    const maintenanceKey = `reconcile:${model}`;
    let state = await ctx.db
      .query("marketRefreshMaintenance")
      .withIndex("by_key", (q: any) => q.eq("key", maintenanceKey))
      .unique();
    if (!state) {
      const id = await ctx.db.insert("marketRefreshMaintenance", {
        key: maintenanceKey,
        cursor: null,
        phase: "scan",
        generation: 1,
        startedAt: now - 1,
        updatedAt: now,
        processed: 0,
      });
      state = await ctx.db.get(id);
    }
    if (state?.phase === "deactivate") {
      const stalePage = await ctx.db
        .query("marketStockInterests")
        .withIndex("by_model_active_generation", (q: any) =>
          q
            .eq("sourceModel", model)
            .eq("active", true)
            .lt("reconcileGeneration", state!.generation ?? 1),
        )
        .paginate({ numItems: limit, cursor: state.cursor });
      for (const interest of stalePage.page as any[]) {
        await ctx.db.patch(interest._id, {
          active: false,
          quantity: 0,
          updatedAt: now,
        });
        const profile = await ctx.db.get(interest.profileId);
        if (profile) {
          const count = Math.max(0, profile.activeInterestCount - 1);
          await updateProfileInterest(ctx, profile._id, count, now);
        }
      }
      const finished = stalePage.isDone;
      await ctx.db.patch(state._id, {
        cursor: finished ? null : stalePage.continueCursor,
        phase: finished ? "scan" : "deactivate",
        generation: finished ? (state.generation ?? 1) + 1 : state.generation,
        startedAt: finished ? now : state.startedAt,
        updatedAt: now,
      });
      return {
        model,
        phase: finished ? "complete" : "deactivate",
        scanned: stalePage.page.length,
        done: finished,
        processed: state.processed,
      };
    }
    const query =
      model === "legacy"
        ? ctx.db
            .query("items")
            .withIndex("by_status", (q: any) => q.eq("status", "available"))
        : ctx.db
            .query("stockItems")
            .withIndex("by_status", (q: any) => q.eq("status", "available"));
    const page = await query.paginate({
      numItems: limit,
      cursor: state?.cursor ?? null,
    });
    let enrolled = 0,
      mappedRequired = 0;
    for (const stock of page.page as any[]) {
      let name = "",
        ownerId = "",
        quantity = 0,
        ref: any = null,
        game = "Pokemon",
        stockKey = String(stock._id),
        mappingInput: any = null;
      if (model === "legacy") {
        if (
          (stock.productType && stock.productType !== "card") ||
          stock.gradingCompany ||
          stock.removedPurchaseId ||
          (stock.quantity ?? 1) <= 0
        )
          continue;
        name = stock.name;
        ownerId = stock.ownerId;
        quantity = stock.quantity ?? 1;
        ref = stock.catalogueReference;
        if (ref?.provider === "catalog")
          mappingInput = {
            gameId: stock.tcg ?? "pokemon",
            language: ref.printedLanguage,
            provider: "catalog",
            cardId: ref.cardId,
            setId: ref.setId,
            printingId: ref.printingId,
          };
        if (ref?.provider === "cardcorpus")
          mappingInput = {
            gameId: stock.tcg ?? "pokemon",
            language: ref.printedLanguage,
            provider: "cardcorpus",
            cardId: ref.cardId,
            setId: ref.setId,
            variantId: ref.variantId,
          };
      } else {
        const product = await ctx.db.get(stock.productId);
        if (
          !product ||
          product.type !== "card" ||
          stock.status !== "available" ||
          stock.quantity <= 0
        )
          continue;
        const grades = await ctx.db
          .query("itemGradings")
          .withIndex("by_item", (q: any) =>
            q.eq("stockItemId", stock._id).eq("supersededAt", undefined),
          )
          .take(1);
        if (grades.length) continue;
        name = product.name;
        ownerId = stock.createdBy ?? "unknown";
        quantity = stock.quantity;
        ref = product.catalogue;
        if (ref?.provider === "catalog")
          mappingInput = {
            gameId: product.tcg,
            language: ref.printedLanguage,
            provider: "catalog",
            cardId: ref.cardId,
            setId: ref.setId,
            printingId: ref.printingId,
          };
        if (ref?.provider === "cardcorpus")
          mappingInput = {
            gameId: product.tcg,
            language: ref.printedLanguage,
            provider: "cardcorpus",
            cardId: ref.cardId,
            setId: ref.setId,
            variantId: ref.variantId,
          };
      }
      if (!ownerId || ownerId === "unknown") continue;
      const language =
        typeof ref?.printedLanguage === "string"
          ? canonicalCardmarketLanguage(ref.printedLanguage)
          : undefined;
      const requirementKey = `${model}:${stockKey}`;
      let mapped: any = null,
        reason:
          | "missing_language"
          | "unsupported_catalogue"
          | "unmapped"
          | "ambiguous"
          | "not_raw_card" = "unsupported_catalogue";
      if (!language) reason = "missing_language";
      else if (mappingInput) {
        const answer = await marketLinksDefinition.handler(ctx, mappingInput);
        if (answer.status === "ambiguous") reason = "ambiguous";
        else if (answer.status === "ok" && answer.items?.length === 1)
          mapped = answer.items[0];
        else reason = "unmapped";
      }
      if (
        !mapped ||
        !Number.isSafeInteger(mapped.product) ||
        mapped.product <= 0
      ) {
        const old = await ctx.db
          .query("marketMappingRequirements")
          .withIndex("by_key", (q: any) => q.eq("key", requirementKey))
          .unique();
        const value = {
          key: requirementKey,
          sourceModel: model,
          stockKey,
          ownerId,
          cardName: name.slice(0, 200),
          catalogueKey: String(ref?.cardId ?? ""),
          language: language ?? null,
          reason,
          updatedAt: now,
        };
        if (old) await ctx.db.replace(old._id, value);
        else await ctx.db.insert("marketMappingRequirements", value);
        mappedRequired++;
        continue;
      }
      if (!language) continue;
      const productUrl = `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${mapped.product}`;
      const finish = cardmarketMappedFinish(
        {
          finish: typeof mapped.finish === "string" ? mapped.finish : undefined,
          reverseHolo: mapped.reverseHolo === true,
        },
        undefined,
      );
      const edition = String(mapped.edition ?? "")
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, "-");
      const flags =
        edition === "first-edition" || edition === "1st-edition"
          ? ["firstEdition"]
          : ["", "unlimited", "regular", "normal"].includes(edition)
            ? []
            : null;
      const variant = String(mapped.variant ?? "")
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, "-");
      const variantKnown = [
        "",
        "regular",
        "normal",
        "standard",
        "reverse",
        "reverse-holo",
        "holo",
        "holofoil",
        "foil",
      ].includes(variant);
      if (!finish || !flags || !variantKnown) {
        const requirement = await ctx.db
          .query("marketMappingRequirements")
          .withIndex("by_key", (q: any) => q.eq("key", requirementKey))
          .unique();
        const value = {
          key: requirementKey,
          sourceModel: model,
          stockKey,
          ownerId,
          cardName: name.slice(0, 200),
          catalogueKey: String(ref?.cardId ?? ""),
          language,
          reason: "unsupported_catalogue",
          updatedAt: now,
        };
        if (requirement) await ctx.db.replace(requirement._id, value);
        else await ctx.db.insert("marketMappingRequirements", value);
        mappedRequired++;
        continue;
      }
      const countryPolicy = language === "fr" ? "be_fr" : "all";
      const key = cardmarketProfileKey({
        url: productUrl,
        language,
        finish,
        flags,
      });
      let cm = await ctx.db
        .query("marketProducts")
        .withIndex("by_key", (q: any) => q.eq("key", `cm:${productUrl}`))
        .unique();
      if (!cm) {
        const id = await ctx.db.insert("marketProducts", {
          source: "cardmarket",
          key: `cm:${productUrl}`,
          url: productUrl,
          name: name.slice(0, 200),
          externalProductId: String(mapped.product),
          firstSeenAt: now,
          lastSeenAt: now,
        });
        cm = await ctx.db.get(id);
      }
      if (!cm) continue;
      let profile = await ctx.db
        .query("marketRefreshProfiles")
        .withIndex("by_key", (q: any) => q.eq("key", key))
        .unique();
      if (!profile) {
        const id = await ctx.db.insert("marketRefreshProfiles", {
          key,
          productId: cm._id,
          productUrl,
          cardName: name.slice(0, 200),
          language,
          finish,
          flags,
          currency: "EUR",
          finishEvidence: "catalogue_printing",
          countryPolicy,
          policyVersion: 1,
          mappingState: "verified",
          activeInterestCount: 0,
          lastInterestAt: now,
        });
        profile = await ctx.db.get(id);
      }
      if (!profile) continue;
      if (
        profile.finishEvidence === "unknown" &&
        profile.finish === finish &&
        profile.productUrl === productUrl &&
        JSON.stringify(profile.flags) === JSON.stringify(flags)
      )
        await ctx.db.patch(profile._id, {
          finishEvidence: "catalogue_printing",
        });
      const oldInterest = await ctx.db
        .query("marketStockInterests")
        .withIndex("by_stock", (q: any) =>
          q.eq("sourceModel", model).eq("stockKey", stockKey),
        )
        .unique();
      if (
        !oldInterest ||
        !oldInterest.active ||
        oldInterest.profileId !== profile._id
      ) {
        if (oldInterest?.active && oldInterest.profileId !== profile._id) {
          const previousProfile = await ctx.db.get(oldInterest.profileId);
          if (previousProfile)
            await updateProfileInterest(
              ctx,
              previousProfile._id,
              previousProfile.activeInterestCount - 1,
              now,
            );
        }
        if (oldInterest)
          await ctx.db.patch(oldInterest._id, {
            profileId: profile._id,
            ownerId,
            quantity,
            active: true,
            reconcileGeneration: state!.generation ?? 1,
            updatedAt: now,
          });
        else
          await ctx.db.insert("marketStockInterests", {
            profileId: profile._id,
            ownerId,
            sourceModel: model,
            stockKey,
            quantity,
            active: true,
            reconcileGeneration: state!.generation ?? 1,
            updatedAt: now,
          });
        await ctx.db.patch(profile._id, {
          activeInterestCount: profile.activeInterestCount + 1,
          lastInterestAt: now,
        });
      } else
        await ctx.db.patch(oldInterest._id, {
          quantity,
          reconcileGeneration: state!.generation ?? 1,
          updatedAt: now,
        });
      for (const condition of ["MT", "NM", "EX", "GD", "LP", "PL", "PO"]) {
        const target = await ctx.db
          .query("marketRefreshTargets")
          .withIndex("by_profile_condition", (q: any) =>
            q.eq("profileId", profile!._id).eq("condition", condition),
          )
          .unique();
        if (!target)
          await ctx.db.insert("marketRefreshTargets", {
            profileId: profile._id,
            condition,
            dueAt: now,
            nextRetryAt: now,
            fence: 0,
            lastUsedAt: now,
            active: true,
          });
        else if (!target.active)
          await ctx.db.patch(target._id, {
            active: true,
            dueAt: now,
            nextRetryAt: now,
          });
      }
      const prior = await ctx.db
        .query("marketMappingRequirements")
        .withIndex("by_key", (q: any) => q.eq("key", requirementKey))
        .unique();
      if (prior) await ctx.db.delete(prior._id);
      enrolled++;
    }
    await ctx.db.patch(state!._id, {
      cursor: page.isDone ? null : page.continueCursor,
      phase: page.isDone ? "deactivate" : "scan",
      startedAt: state!.startedAt ?? now - 1,
      updatedAt: now,
      processed: state!.processed + page.page.length,
    });
    return {
      model,
      phase: page.isDone ? "deactivate" : "scan",
      scanned: page.page.length,
      enrolled,
      mappingRequired: mappedRequired,
      done: false,
      processed: state!.processed + page.page.length,
    };
  }
  if (operation === "claim") {
    const { workerId } = payload;
    const session = await ctx.db
      .query("marketWorkerSessions")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    if (
      !sessionUsableForJobs(session) ||
      !(await validateSessionAccount(ctx, session, payload, now))
    )
      return null;
    const scheduledQueued = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_priority_state_eligible", (q: any) =>
        q.eq("priority", 0).eq("state", "queued").lte("eligibleAt", now),
      )
      .order("asc")
      .take(50);
    const interactiveQueued = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_priority_state_eligible", (q: any) =>
        q.eq("priority", 10).eq("state", "queued").lte("eligibleAt", now),
      )
      .order("asc")
      .take(50);
    const scheduledExpired = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_priority_state_eligible", (q: any) =>
        q
          .eq("priority", 0)
          .eq("state", "running")
          .lte("eligibleAt", now - 90_000),
      )
      .order("asc")
      .take(50);
    const interactiveExpired = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_priority_state_eligible", (q: any) =>
        q
          .eq("priority", 10)
          .eq("state", "running")
          .lte("eligibleAt", now - 90_000),
      )
      .order("asc")
      .take(50);
    let control = await ctx.db
      .query("marketProviderControl")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    if (!control) {
      const id = await ctx.db.insert("marketProviderControl", {
        key: "cardmarket",
        nextRequestAt: 0,
        cooldownUntil: 0,
        sessionState: "unknown",
        windowStart: now,
        windowCount: 0,
        claimCount: 0,
        fairnessWindowAt: now,
        scheduledRequestCount: 0,
        interactiveRequestCount: 0,
      });
      control = await ctx.db.get(id);
    }
    if (control && now - (control.fairnessWindowAt ?? 0) >= 3600_000) {
      await ctx.db.patch(control._id, {
        fairnessWindowAt: now,
        scheduledRequestCount: 0,
        interactiveRequestCount: 0,
      });
      control = {
        ...control,
        fairnessWindowAt: now,
        scheduledRequestCount: 0,
        interactiveRequestCount: 0,
      };
    }
    const scheduledRequests = control?.scheduledRequestCount ?? 0,
      interactiveRequests = control?.interactiveRequestCount ?? 0;
    const convention = control?.schedulingMode === "convention";
    const scheduledTurn =
      !convention && scheduledRequests < interactiveRequests * 4;
    const scheduledJob =
      scheduledExpired.find((x: any) => (x.leaseUntil ?? 0) <= now) ??
      scheduledQueued[0];
    const interactiveJob =
      interactiveExpired.find((x: any) => (x.leaseUntil ?? 0) <= now) ??
      interactiveQueued[0];
    const job = convention
      ? (interactiveJob ?? scheduledJob)
      : scheduledTurn
        ? (scheduledJob ?? interactiveJob)
        : (interactiveJob ?? scheduledJob);
    if (!job) return null;
    const target = await ctx.db.get(job.targetId);
    if (!target || target.activeJobId !== job._id) {
      await ctx.db.patch(job._id, { state: "cancelled", completedAt: now });
      return null;
    }
    const token = `${job._id}:${target.fence + 1}:${now}`;
    await ctx.db.patch(target._id, {
      fence: target.fence + 1,
      lastAttemptAt: now,
    });
    await ctx.db.patch(job._id, {
      state: "running",
      workerId,
      token,
      leaseUntil: now + 90_000,
      startedAt: now,
      attempts: job.attempts + 1,
    });
    const profile = await ctx.db.get(target.profileId);
    return { ...job, token, target: { ...target, profile } };
  }
  if (operation === "permit" || operation === "sessionPermit") {
    const { workerId } = payload,
      requestedNow = now,
      bootstrap = operation === "sessionPermit";
    if (
      typeof workerId !== "string" ||
      workerId.length < 1 ||
      workerId.length > 100
    )
      throw new Error("INVALID_WORKER_ID");
    const session = await ctx.db
      .query("marketWorkerSessions")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    if (
      !session ||
      (bootstrap
        ? session.state === "challenge"
        : !sessionUsableForJobs(session))
    )
      return {
        granted: false,
        retryAt: requestedNow + 60_000,
        sessionState: session?.state ?? "unknown",
      };
    if (!(await validateSessionAccount(ctx, session, payload, requestedNow)))
      return {
        granted: false,
        retryAt: requestedNow + 60_000,
        sessionState: "account_lease_expired",
      };
    let control = await getProviderControl(ctx, requestedNow);
    if (!control) return { granted: false, retryAt: requestedNow + 30_000 };
    const suppliedToken = payload.token;
    const sessionTokenPrefix = `session:${workerId}:`;
    const token = bootstrap
      ? typeof suppliedToken === "string" &&
        suppliedToken.startsWith(sessionTokenPrefix)
        ? suppliedToken
        : `${sessionTokenPrefix}${typeof suppliedToken === "string" && suppliedToken.length ? suppliedToken : requestedNow}`
      : suppliedToken;
    if (typeof token !== "string" || token.length < 1 || token.length > 300)
      throw new Error("INVALID_PERMIT_TOKEN");
    const job = bootstrap
      ? null
      : payload.jobId
        ? await ctx.db.get(payload.jobId)
        : null;
    if (
      !bootstrap &&
      (!job ||
        job.state !== "running" ||
        job.workerId !== workerId ||
        job.token !== token ||
        (job.leaseUntil ?? 0) <= requestedNow)
    )
      return { granted: false, retryAt: requestedNow + 30_000 };
    const interval = control.requestIntervalMs ?? 30_000;
    const requestAt = Math.max(
      control.nextRequestAt,
      control.cooldownUntil,
      (control.lastRequestAt ?? 0) + interval,
    );
    const heldByCaller =
      control.leaseOwner === workerId &&
      control.leaseToken === token &&
      (control.leaseUntil ?? 0) > requestedNow;
    if (
      requestAt > requestedNow ||
      ((control.leaseUntil ?? 0) > requestedNow && !heldByCaller)
    )
      return {
        granted: false,
        retryAt: Math.max(
          requestAt,
          heldByCaller ? 0 : (control.leaseUntil ?? 0),
        ),
      };
    await ctx.db.patch(control._id, {
      leaseToken: token,
      leaseOwner: workerId,
      leaseUntil: requestedNow + Math.max(120_000, interval * 2),
      nextRequestAt: requestedNow + interval,
      lastRequestAt: requestedNow,
      windowStart: requestedNow,
      windowCount: 1,
    });
    if (job) {
      await ctx.db.patch(job._id, {
        requestCount: (job.requestCount ?? 0) + 1,
      });
      await ctx.db.patch(
        control._id,
        job.priority > 0
          ? {
              interactiveRequestCount:
                (control.interactiveRequestCount ?? 0) + 1,
            }
          : { scheduledRequestCount: (control.scheduledRequestCount ?? 0) + 1 },
      );
    }
    return { granted: true, permitToken: token };
  }
  if (operation === "releasePermit") {
    const { workerId, token } = payload,
      control = await ctx.db
        .query("marketProviderControl")
        .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
        .unique();
    if (
      !control ||
      control.leaseOwner !== workerId ||
      control.leaseToken !== token ||
      (control.leaseUntil ?? 0) <= now
    )
      return { released: false };
    await ctx.db.patch(control._id, {
      leaseOwner: undefined,
      leaseToken: undefined,
      leaseUntil: undefined,
    });
    return { released: true };
  }
  if (operation === "sessionState") {
    const state = payload?.state;
    const workerId = payload?.workerId;
    if (
      !["unknown", "anonymous", "ready", "login_needed", "challenge"].includes(
        state,
      )
    )
      throw new Error("INVALID_SESSION_STATE");
    if (
      typeof workerId !== "string" ||
      workerId.length < 1 ||
      workerId.length > 100
    )
      throw new Error("INVALID_WORKER_ID");
    const accountId = payload?.accountId;
    const accountToken = payload?.accountToken;
    if ((accountId === undefined) !== (accountToken === undefined))
      throw new Error("INVALID_SESSION_ACCOUNT");
    if (
      accountId !== undefined &&
      !(await accountLease(ctx, workerId, accountId, accountToken, now))
    )
      throw new Error("ACCOUNT_LEASE_REQUIRED");
    if (accountId !== undefined && state === "ready") {
      const account = await accountLease(
        ctx,
        workerId,
        accountId,
        accountToken,
        now,
      );
      if (account?.blockedState) throw new Error("ACCOUNT_RECOVERY_REQUIRED");
    }
    const existing = await ctx.db
      .query("marketWorkerSessions")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    if (existing)
      await ctx.db.patch(existing._id, {
        state,
        accountId,
        accountToken,
        updatedAt: now,
      });
    else
      await ctx.db.insert("marketWorkerSessions", {
        workerId,
        state,
        accountId,
        accountToken,
        updatedAt: now,
      });
    if (
      accountId !== undefined &&
      (state === "login_needed" || state === "challenge")
    ) {
      const account = await accountLease(
        ctx,
        workerId,
        accountId,
        accountToken,
        now,
      );
      if (account)
        await ctx.db.patch(account._id, {
          blockedState: state,
          updatedAt: now,
        });
    }
    return { state };
  }
  if (operation === "cooldown") {
    const requested = Number(payload?.until),
      until =
        Number.isSafeInteger(requested) && requested > now
          ? requested
          : now + 60_000;
    if (until > now + 365 * 86_400_000) throw new Error("INVALID_COOLDOWN");
    let control = await ctx.db
      .query("marketProviderControl")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    if (!control) {
      const id = await ctx.db.insert("marketProviderControl", {
        key: "cardmarket",
        nextRequestAt: until,
        cooldownUntil: until,
        sessionState: "unknown",
        windowStart: now,
        windowCount: 0,
      });
      control = await ctx.db.get(id);
    } else
      await ctx.db.patch(control._id, {
        cooldownUntil: Math.max(control.cooldownUntil, until),
        nextRequestAt: Math.max(control.nextRequestAt, until),
      });
    return { cooldownUntil: Math.max(control?.cooldownUntil ?? 0, until) };
  }
  if (operation === "prune") {
    const historyDays = Math.max(
        365,
        Math.min(3650, Number(payload?.historyDays) || 1095),
      ),
      historyBefore = new Date(now - historyDays * 86_400_000)
        .toISOString()
        .slice(0, 10),
      jobBefore = now - 30 * 86_400_000,
      inactiveBefore = now - 30 * 86_400_000,
      limit = 100;
    let history = await ctx.db
      .query("marketRefreshMaintenance")
      .withIndex("by_key", (q: any) => q.eq("key", "prune:history"))
      .unique();
    if (!history) {
      const id = await ctx.db.insert("marketRefreshMaintenance", {
        key: "prune:history",
        cursor: null,
        phase: "scan",
        startedAt: now,
        updatedAt: now,
        processed: 0,
      });
      history = await ctx.db.get(id);
    }
    const hp = await ctx.db
      .query("marketPriceDaily")
      .withIndex("by_day", (q: any) => q.lte("day", historyBefore))
      .paginate({ numItems: limit, cursor: history.cursor });
    for (const row of hp.page as any[]) await ctx.db.delete(row._id);
    await ctx.db.patch(history._id, {
      cursor: hp.isDone ? null : hp.continueCursor,
      updatedAt: now,
      processed: history.processed + hp.page.length,
    });
    let cache = await ctx.db
      .query("marketRefreshMaintenance")
      .withIndex("by_key", (q: any) => q.eq("key", "prune:current"))
      .unique();
    if (!cache) {
      const id = await ctx.db.insert("marketRefreshMaintenance", {
        key: "prune:current",
        cursor: null,
        phase: "scan",
        startedAt: now,
        updatedAt: now,
        processed: 0,
      });
      cache = await ctx.db.get(id);
    }
    const targets = await ctx.db
      .query("marketRefreshTargets")
      .withIndex("by_due", (q: any) => q.eq("active", false))
      .paginate({ numItems: limit, cursor: cache.cursor });
    let removedCurrent = 0;
    let removedTargets = 0,
      removedProfiles = 0;
    for (const target of targets.page as any[]) {
      if (target.lastUsedAt >= inactiveBefore) continue;
      const profile = await ctx.db.get(target.profileId);
      if (profile && profile.activeInterestCount > 0) continue;
      const current = await ctx.db
        .query("marketCurrentOffers")
        .withIndex("by_target", (q: any) => q.eq("targetId", target._id))
        .unique();
      if (current) {
        await ctx.db.delete(current._id);
        removedCurrent++;
      }
      const points = await ctx.db
        .query("marketPriceDaily")
        .withIndex("by_target_day", (q: any) => q.eq("targetId", target._id))
        .take(1);
      const jobsForTarget = await ctx.db
        .query("marketRefreshJobs")
        .withIndex("by_target_created", (q: any) =>
          q.eq("targetId", target._id),
        )
        .take(1);
      if (!points.length && !jobsForTarget.length && !target.activeJobId) {
        await ctx.db.delete(target._id);
        removedTargets++;
      }
      if (profile && profile.activeInterestCount === 0) {
        const remainingTargets = await ctx.db
          .query("marketRefreshTargets")
          .withIndex("by_profile_condition", (q: any) =>
            q.eq("profileId", profile._id),
          )
          .take(1);
        const activeInterests = await ctx.db
          .query("marketStockInterests")
          .withIndex("by_profile", (q: any) =>
            q.eq("profileId", profile._id).eq("active", true),
          )
          .take(1);
        if (!remainingTargets.length && !activeInterests.length) {
          await ctx.db.delete(profile._id);
          removedProfiles++;
          const product = await ctx.db.get(profile.productId);
          if (product) {
            const [otherProfiles, captures, mappings, listings, observations] =
              await Promise.all([
                ctx.db
                  .query("marketRefreshProfiles")
                  .withIndex("by_product", (q: any) =>
                    q.eq("productId", product._id),
                  )
                  .take(1),
                ctx.db
                  .query("marketCaptures")
                  .withIndex("by_product_time", (q: any) =>
                    q.eq("productId", product._id),
                  )
                  .take(1),
                ctx.db
                  .query("marketProductMappings")
                  .withIndex("by_product", (q: any) =>
                    q.eq("productId", product._id),
                  )
                  .take(1),
                ctx.db
                  .query("marketListings")
                  .withIndex("by_product", (q: any) =>
                    q.eq("productId", product._id),
                  )
                  .take(1),
                ctx.db
                  .query("marketListingObservations")
                  .withIndex("by_product_time", (q: any) =>
                    q.eq("productId", product._id),
                  )
                  .take(1),
              ]);
            if (
              !otherProfiles.length &&
              !captures.length &&
              !mappings.length &&
              !listings.length &&
              !observations.length &&
              product.lastSeenAt < inactiveBefore
            )
              await ctx.db.delete(product._id);
          }
        }
      }
    }
    await ctx.db.patch(cache._id, {
      cursor: targets.isDone ? null : targets.continueCursor,
      updatedAt: now,
      processed: cache.processed + targets.page.length,
    });
    const jobs = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_completed", (q: any) =>
        q.gte("completedAt", 0).lte("completedAt", jobBefore),
      )
      .take(limit);
    let removedJobs = 0;
    for (const job of jobs) {
      if (["queued", "running"].includes(job.state)) continue;
      await ctx.db.delete(job._id);
      removedJobs++;
    }
    const oldInterests = await ctx.db
      .query("marketStockInterests")
      .withIndex("by_active_updated", (q: any) =>
        q.eq("active", false).lte("updatedAt", inactiveBefore),
      )
      .take(limit);
    let removedInterests = 0;
    for (const row of oldInterests) {
      const current = await ctx.db.get(row._id);
      if (current && !current.active && current.updatedAt < inactiveBefore) {
        await ctx.db.delete(current._id);
        removedInterests++;
      }
    }
    const oldMappings = await ctx.db
      .query("marketMappingRequirements")
      .withIndex("by_updated", (q: any) => q.lte("updatedAt", inactiveBefore))
      .take(limit);
    let removedMappings = 0;
    for (const row of oldMappings) {
      const current = await ctx.db.get(row._id);
      if (current && current.updatedAt < inactiveBefore) {
        await ctx.db.delete(current._id);
        removedMappings++;
      }
    }
    const oldQuotas = await ctx.db
      .query("marketOnDemandQuota")
      .withIndex("by_updated", (q: any) => q.lt("updatedAt", inactiveBefore))
      .take(limit);
    let removedQuotas = 0;
    for (const row of oldQuotas) {
      const current = await ctx.db.get(row._id);
      if (current && current.updatedAt < inactiveBefore) {
        await ctx.db.delete(current._id);
        removedQuotas++;
      }
    }
    return {
      historyRemoved: hp.page.length,
      historyDone: hp.isDone,
      currentRemoved: removedCurrent,
      currentDone: targets.isDone,
      targetsRemoved: removedTargets,
      profilesRemoved: removedProfiles,
      targetsDone: targets.isDone,
      jobsRemoved: removedJobs,
      jobsDone: jobs.length < limit,
      inactiveInterestsRemoved: removedInterests,
      mappingRequirementsRemoved: removedMappings,
      quotaMetadataRemoved: removedQuotas,
      quotaDone: oldQuotas.length < limit,
      historyDays,
    };
  }
  if (operation === "jobStatus") {
    const job = await ctx.db.get(payload?.jobId);
    if (!job) return null;
    return {
      id: job._id,
      state: job.state,
      attempts: job.attempts,
      createdAt: job.createdAt,
      completedAt: job.completedAt ?? null,
      nextEligibleAt: job.eligibleAt,
      errorCode: job.errorCode ?? null,
      requestCount: job.requestCount ?? 0,
    };
  }
  if (operation === "status") {
    const targets = await ctx.db
      .query("marketRefreshTargets")
      .withIndex("by_due", (q: any) => q.eq("active", true))
      .take(1001);
    const queued = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_state_eligible", (q: any) => q.eq("state", "queued"))
      .take(1001);
    const running = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_state_eligible", (q: any) => q.eq("state", "running"))
      .take(1001);
    const blocked = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_state_eligible", (q: any) =>
        q.eq("state", "blocked_access"),
      )
      .take(1001);
    const profiles = await ctx.db
      .query("marketRefreshProfiles")
      .withIndex("by_interest", (q: any) => q.gt("activeInterestCount", 0))
      .take(1001);
    const recent = await ctx.db
      .query("marketRefreshJobs")
      .withIndex("by_completed", (q: any) =>
        q.gte("completedAt", now - 30 * 86_400_000),
      )
      .take(100);
    const costs = recent
        .filter((j: any) => j.state === "succeeded" || j.state === "partial")
        .map((j: any) => j.requestCount ?? 0),
      averagePages = costs.length
        ? costs.reduce((a: number, b: number) => a + b, 0) / costs.length
        : null;
    const due = targets.filter((t: any) => t.dueAt <= now),
      oldest = targets
        .filter((t: any) => t.lastAdequateAt !== undefined)
        .reduce(
          (min: number, t: any) => Math.min(min, t.lastAdequateAt),
          Infinity,
        );
    const control = await getProviderControl(ctx, now);
    const requestIntervalMs = control?.requestIntervalMs ?? 30_000,
      globalPageBudget = Math.floor(86_400_000 / requestIntervalMs),
      capacity48h =
        averagePages && averagePages > 0
          ? Math.floor((globalPageBudget * 2) / averagePages)
          : globalPageBudget * 2;
    const model = payload?.model === "canonical" ? "canonical" : "legacy",
      reconcile = await ctx.db
        .query("marketRefreshMaintenance")
        .withIndex("by_key", (q: any) => q.eq("key", `reconcile:${model}`))
        .unique();
    const mappings = await ctx.db
      .query("marketMappingRequirements")
      .withIndex("by_updated")
      .take(1001);
    return {
      generatedAt: now,
      activeProfilesSample: profiles.length,
      activeProfilesTruncated: profiles.length > 1000,
      activeTargetsSample: targets.length,
      activeTargetsTruncated: targets.length > 1000,
      overdueSample: due.length,
      oldestAdequateAt: Number.isFinite(oldest) ? oldest : null,
      queuedSample: queued.length,
      queuedTruncated: queued.length > 1000,
      runningSample: running.length,
      blockedSample: blocked.length,
      recentCompletedJobs: costs.length,
      averagePagesPerCompletedTarget: averagePages,
      requestIntervalMs,
      schedulingMode: control?.schedulingMode ?? "balanced",
      globalPageBudgetPerDay: globalPageBudget,
      provisional48HourTargetCapacity: capacity48h,
      capacityEstimate:
        "Hypothesis from the configured shared request interval and measured page cost; actual Cardmarket allowance is unverified.",
      stockReconciliation: {
        model,
        phase: reconcile?.phase ?? "not_started",
        generation: reconcile?.generation ?? 0,
        processed: reconcile?.processed ?? 0,
        cursorPending: !!reconcile?.cursor,
        lastAdvancedAt: reconcile?.updatedAt ?? null,
        lastFullPassStartedAt: reconcile?.startedAt ?? null,
        mappingRequirementsSample: mappings.length,
        mappingRequirementsTruncated: mappings.length > 1000,
      },
    };
  }
  if (operation === "heartbeat") {
    const { jobId, workerId, token } = payload,
      job = await ctx.db.get(jobId);
    const session = await ctx.db
      .query("marketWorkerSessions")
      .withIndex("by_worker", (q: any) => q.eq("workerId", workerId))
      .unique();
    if (
      !job ||
      job.state !== "running" ||
      job.workerId !== workerId ||
      job.token !== token ||
      (job.leaseUntil ?? 0) <= now ||
      !sessionUsableForJobs(session) ||
      !(await validateSessionAccount(ctx, session, payload, now))
    )
      return { ok: false };
    await ctx.db.patch(jobId, { leaseUntil: now + 90_000 });
    const control = await ctx.db
      .query("marketProviderControl")
      .withIndex("by_key", (q: any) => q.eq("key", "cardmarket"))
      .unique();
    if (
      control?.leaseOwner === workerId &&
      control.leaseToken === token &&
      (control.leaseUntil ?? 0) > now
    )
      await ctx.db.patch(control._id, { leaseUntil: now + 120_000 });
    return { ok: true };
  }
  if (operation === "defer") {
    const { jobId, workerId, token, eligibleAt } = payload,
      job = await ctx.db.get(jobId);
    if (
      !job ||
      job.state !== "running" ||
      job.workerId !== workerId ||
      job.token !== token ||
      (job.leaseUntil ?? 0) <= now
    )
      return { deferred: false };
    await ctx.db.patch(jobId, {
      state: "queued",
      workerId: undefined,
      token: undefined,
      leaseUntil: undefined,
      eligibleAt: Math.max(now, Number(eligibleAt) || now),
    });
    return { deferred: true };
  }
  if (operation === "commit") {
    const { jobId, workerId, token, data } = payload,
      job = await ctx.db.get(jobId);
    if (
      job &&
      ["succeeded", "partial"].includes(job.state) &&
      job.workerId === workerId &&
      job.token === token
    )
      return { committed: true, replay: true };
    if (
      !job ||
      job.state !== "running" ||
      job.workerId !== workerId ||
      job.token !== token ||
      (job.leaseUntil ?? 0) <= now
    )
      return { committed: false, reason: "fenced" };
    const parsed = data as {
      observedAt: number;
      offers: any[];
      coverage: "top_k_verified" | "exhausted" | "partial";
      firstPriceVerified: boolean;
      parserVersion: string;
      limitation: string | null;
    };
    if (
      !Number.isFinite(parsed.observedAt) ||
      parsed.observedAt > now + 60_000 ||
      parsed.observedAt < Math.max(0, (job.startedAt ?? now) - 60_000) ||
      !Array.isArray(parsed.offers) ||
      parsed.offers.length > 20 ||
      !["top_k_verified", "exhausted", "partial"].includes(parsed.coverage) ||
      typeof parsed.firstPriceVerified !== "boolean"
    )
      throw new Error("INVALID_REFRESH_RESULT");
    if (
      parsed.coverage === "top_k_verified" &&
      (parsed.offers.length < 20 || !parsed.firstPriceVerified)
    )
      throw new Error("INVALID_REFRESH_COVERAGE");
    if (
      parsed.offers.length === 0 &&
      parsed.coverage !== "exhausted" &&
      parsed.coverage !== "partial"
    )
      throw new Error("INVALID_REFRESH_EMPTY");
    for (const row of parsed.offers) {
      if (
        !row ||
        typeof row.listingId !== "string" ||
        row.listingId.length < 1 ||
        row.listingId.length > 40 ||
        !Number.isSafeInteger(row.priceMinor) ||
        row.priceMinor < 0 ||
        typeof row.sellerName !== "string" ||
        row.sellerName.length < 1 ||
        row.sellerName.length > 160 ||
        !(
          row.sellerCountry === null ||
          (typeof row.sellerCountry === "string" &&
            /^[A-Z]{2}$/.test(row.sellerCountry))
        ) ||
        !(
          row.sellerSalesCount === null ||
          (Number.isSafeInteger(row.sellerSalesCount) &&
            row.sellerSalesCount >= 0)
        ) ||
        !(
          row.sellerSalesDisplay === null ||
          (typeof row.sellerSalesDisplay === "string" &&
            row.sellerSalesDisplay.length <= 40)
        ) ||
        !(
          row.comment === null ||
          (typeof row.comment === "string" &&
            new TextEncoder().encode(row.comment).length <= 2048)
        ) ||
        typeof row.commentTruncated !== "boolean" ||
        !(
          row.quantity === null ||
          (Number.isSafeInteger(row.quantity) && row.quantity > 0)
        )
      )
        throw new Error("INVALID_REFRESH_OFFER");
    }
    if (
      new TextEncoder().encode(JSON.stringify(parsed.offers)).length >
      64 * 1024
    )
      throw new Error("REFRESH_PAYLOAD_TOO_LARGE");
    const target = await ctx.db.get(job.targetId),
      profile = target ? await ctx.db.get(target.profileId) : null;
    if (!target || !profile)
      return { committed: false, reason: "missing_target" };
    if (target.activeJobId !== jobId)
      return { committed: false, reason: "fenced_target" };
    const offers = [...parsed.offers]
      .filter(
        (x) =>
          x.priceMinor >= 0 &&
          x.sellerName.length <= 160 &&
          (profile.countryPolicy !== "be_fr" ||
            x.sellerCountry === "BE" ||
            x.sellerCountry === "FR"),
      )
      .sort(
        (a, b) =>
          a.priceMinor - b.priceMinor || a.listingId.localeCompare(b.listingId),
      )
      .slice(0, 20);
    const existing = await ctx.db
      .query("marketCurrentOffers")
      .withIndex("by_target", (q: any) => q.eq("targetId", target._id))
      .unique();
    if (
      (parsed.coverage !== "partial" || offers.length > 0) &&
      (!existing || parsed.observedAt >= existing.observedAt)
    ) {
      const body = {
        targetId: target._id,
        offers,
        observedAt: parsed.observedAt,
        receivedAt: now,
        coverage: parsed.coverage,
        firstPriceVerified: parsed.firstPriceVerified,
        parserVersion: parsed.parserVersion,
        limitation: parsed.limitation,
      };
      if (existing) await ctx.db.replace(existing._id, body);
      else await ctx.db.insert("marketCurrentOffers", body);
    }
    if (parsed.coverage !== "partial" || offers.length > 0) {
      const day = new Date(parsed.observedAt).toISOString().slice(0, 10),
        point = await ctx.db
          .query("marketPriceDaily")
          .withIndex("by_target_day", (q: any) =>
            q.eq("targetId", target._id).eq("day", day),
          )
          .unique();
      if (!point || parsed.observedAt >= point.observedAt) {
        const value = {
          targetId: target._id,
          day,
          observedAt: parsed.observedAt,
          firstPriceMinor: offers[0]?.priceMinor ?? null,
          sampleCount: offers.length,
          coverage: parsed.coverage,
          firstPriceVerified:
            parsed.firstPriceVerified || parsed.coverage === "exhausted",
        };
        if (point) await ctx.db.replace(point._id, value);
        else await ctx.db.insert("marketPriceDaily", value);
      }
    }
    const adequate = parsed.coverage !== "partial";
    const coverageWindow =
      target.partialWindowAt && now - target.partialWindowAt < 48 * 3600_000
        ? target.partialWindowAt
        : now;
    const coverageRetries = adequate
      ? 0
      : target.partialWindowAt && coverageWindow === target.partialWindowAt
        ? Math.min(2, (target.partialRetryCount ?? 0) + 1)
        : 0;
    const partialDelay =
      coverageRetries >= 2
        ? Math.max(0, coverageWindow + 48 * 3600_000 - now)
        : 6 * 3600_000;
    const completionState =
      parsed.coverage === "partial" ? "partial" : "succeeded";
    await ctx.db.patch(target._id, {
      activeJobId: undefined,
      lastJobId: jobId,
      lastJobState: completionState,
      lastJobCompletedAt: now,
      retryCount: adequate ? 0 : target.retryCount,
      partialRetryCount: coverageRetries,
      partialWindowAt: coverageWindow,
      lastAdequateAt: adequate ? parsed.observedAt : target.lastAdequateAt,
      dueAt: now + (adequate ? 42 * 3600_000 : partialDelay),
      nextRetryAt: adequate ? now : now + partialDelay,
      lastError: parsed.limitation ?? undefined,
    });
    await ctx.db.patch(jobId, {
      state: completionState,
      completedAt: now,
      receipt: JSON.stringify({
        observedAt: parsed.observedAt,
        count: offers.length,
        coverage: parsed.coverage,
      }),
    });
    return { committed: true, count: offers.length };
  }
  if (operation === "fail") {
    const { jobId, workerId, token, errorCode } = payload,
      job = await ctx.db.get(jobId);
    if (
      !job ||
      job.state !== "running" ||
      job.workerId !== workerId ||
      job.token !== token ||
      (job.leaseUntil ?? 0) <= now
    )
      return { committed: false };
    const target = await ctx.db.get(job.targetId),
      retryCount = (target?.retryCount ?? 0) + 1,
      retry = retryCount <= 3;
    const failureState =
      errorCode === "challenge" || errorCode === "login_needed"
        ? "blocked_access"
        : "failed";
    if (target && target.activeJobId === jobId) {
      const delay = retry
        ? [300_000, 900_000, 3_600_000][Math.min(retryCount - 1, 2)]
        : 42 * 3600_000;
      await ctx.db.patch(target._id, {
        activeJobId: undefined,
        lastJobId: jobId,
        lastJobState: failureState,
        lastJobCompletedAt: now,
        retryCount,
        lastError: errorCode,
        dueAt: now + delay,
        nextRetryAt: now + delay,
      });
    }
    await ctx.db.patch(jobId, {
      state: failureState,
      completedAt: now,
      errorCode,
    });
    return { committed: true };
  }
  throw new Error("UNKNOWN_CARDMARKET_OPERATION");
};
