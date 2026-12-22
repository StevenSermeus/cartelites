import { defineTable } from 'convex/server';
import { v } from 'convex/values';
const nullableText = v.union(v.string(), v.null());
const diagnosticSummaryValidator = v.object({
  generation: v.number(),
  mode: v.union(v.literal('anonymous'), v.literal('authenticated')),
  sampleCount: v.number(),
  createdAt: v.number(),
  startedAt: v.union(v.number(), v.null()),
  completedAt: v.union(v.number(), v.null()),
  state: v.union(v.literal('completed'), v.literal('expired')),
  outcome: v.union(
    v.literal('completed'),
    v.literal('rate_limited'),
    v.literal('challenge'),
    v.literal('login_needed'),
    v.literal('session_mismatch'),
    v.literal('unavailable'),
    v.literal('timeout'),
    v.literal('lease_lost'),
    v.null(),
  ),
  requests: v.union(v.number(), v.null()),
  successful: v.union(v.number(), v.null()),
  lastHttpStatus: v.union(v.number(), v.null()),
  elapsedMs: v.union(v.number(), v.null()),
  observedIntervalMs: v.union(v.number(), v.null()),
  requestIntervalMs: v.union(v.number(), v.null()),
  retryAt: v.union(v.number(), v.null()),
});
export const offerValidator = v.object({
  listingId: v.string(),
  priceMinor: v.number(),
  currency: v.string(),
  quantity: v.union(v.number(), v.null()),
  condition: nullableText,
  language: nullableText,
  shippingMinor: v.union(v.number(), v.null()),
  seller: nullableText,
});
export const captureValidator = v.object({
  requestId: v.string(),
  productUrl: v.string(),
  productName: v.string(),
  externalProductId: nullableText,
  observedAt: v.number(),
  parserVersion: v.string(),
  page: v.number(),
  hasNextPage: v.union(v.boolean(), v.null()),
  coverage: v.union(v.literal('visible-page'), v.literal('partial-page')),
  filters: v.array(v.object({ name: v.string(), value: v.string() })),
  rowsSeen: v.number(),
  rowsSkipped: v.number(),
  offers: v.array(offerValidator),
});
export type Capture = {
  requestId: string;
  productUrl: string;
  productName: string;
  externalProductId: string | null;
  observedAt: number;
  parserVersion: string;
  page: number;
  hasNextPage: boolean | null;
  coverage: 'visible-page' | 'partial-page';
  filters: { name: string; value: string }[];
  rowsSeen: number;
  rowsSkipped: number;
  offers: Offer[];
};
export type Offer = {
  listingId: string;
  priceMinor: number;
  currency: string;
  quantity: number | null;
  condition: string | null;
  language: string | null;
  shippingMinor: number | null;
  seller: string | null;
};
export const marketTables = {
  marketCredentials: defineTable({
    actor: v.string(),
    tokenHash: v.string(),
    label: v.string(),
    scope: v.literal('market:capture'),
    sessionVersion: v.number(),
    createdAt: v.number(),
    expiresAt: v.union(v.number(), v.null()),
    deletedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    windowAt: v.number(),
    windowCount: v.number(),
  })
    .index('by_hash', ['tokenHash'])
    .index('by_actor', ['actor'])
    .index('by_actor_active', [
      'actor',
      'sessionVersion',
      'revokedAt',
      'expiresAt',
    ]),
  marketProducts: defineTable({
    source: v.literal('cardmarket'),
    key: v.string(),
    url: v.string(),
    name: v.string(),
    externalProductId: nullableText,
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
  }).index('by_key', ['key']),
  marketProductMappings: defineTable({
    productId: v.id('marketProducts'),
    catalogCardId: v.optional(v.string()),
    catalogPrintingId: v.optional(v.string()),
    status: v.union(
      v.literal('unknown'),
      v.literal('verified'),
      v.literal('ambiguous'),
    ),
    evidence: v.string(),
    actor: v.string(),
    createdAt: v.number(),
    supersedesId: v.optional(v.id('marketProductMappings')),
  }).index('by_product', ['productId', 'createdAt']),
  marketCaptures: defineTable({
    productUrl: v.string(),
    productName: v.string(),
    externalProductId: nullableText,
    actor: v.string(),
    credentialId: v.id('marketCredentials'),
    requestId: v.string(),
    digest: v.string(),
    productId: v.id('marketProducts'),
    observedAt: v.number(),
    receivedAt: v.number(),
    parserVersion: v.string(),
    page: v.number(),
    hasNextPage: v.union(v.boolean(), v.null()),
    coverage: v.string(),
    filters: v.array(v.object({ name: v.string(), value: v.string() })),
    rowsSeen: v.number(),
    rowsSkipped: v.number(),
    offerCount: v.number(),
  })
    .index('by_actor_request', ['actor', 'requestId'])
    .index('by_product_time', ['productId', 'observedAt']),
  marketListings: defineTable({
    source: v.literal('cardmarket'),
    externalId: v.string(),
    productId: v.id('marketProducts'),
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
    lastReceivedAt: v.number(),
  })
    .index('by_external', ['source', 'externalId'])
    .index('by_product', ['productId', 'lastSeenAt']),
  marketListingObservations: defineTable({
    captureId: v.id('marketCaptures'),
    listingId: v.id('marketListings'),
    productId: v.id('marketProducts'),
    actor: v.string(),
    observedAt: v.number(),
    receivedAt: v.number(),
    priceMinor: v.number(),
    currency: v.string(),
    quantity: v.union(v.number(), v.null()),
    condition: nullableText,
    language: nullableText,
    shippingMinor: v.union(v.number(), v.null()),
    seller: nullableText,
  })
    .index('by_capture', ['captureId'])
    .index('by_listing_time', ['listingId', 'observedAt'])
    .index('by_product_time', ['productId', 'observedAt'])
    .index('by_dimensions_time', [
      'productId',
      'condition',
      'language',
      'currency',
      'observedAt',
    ]),
};

/** Durable Cardmarket cache/queue. Listing details exist only in the replaceable current set. */
const cmCoverage = v.union(
  v.literal('top_k_verified'),
  v.literal('exhausted'),
  v.literal('partial'),
);
export const cardmarketRefreshTables = {
  marketRefreshProfiles: defineTable({
    key: v.string(),
    productId: v.id('marketProducts'),
    productUrl: v.string(),
    cardName: v.string(),
    language: v.string(),
    finish: v.string(),
    flags: v.array(v.string()),
    currency: v.literal('EUR'),
    finishEvidence: v.union(
      v.literal('unknown'),
      v.literal('catalogue_printing'),
    ),
    countryPolicy: v.union(v.literal('be_fr'), v.literal('all')),
    policyVersion: v.literal(1),
    mappingState: v.union(v.literal('verified'), v.literal('mapping_required')),
    activeInterestCount: v.number(),
    lastInterestAt: v.number(),
  })
    .index('by_key', ['key'])
    .index('by_interest', ['activeInterestCount', 'lastInterestAt'])
    .index('by_product', ['productId']),
  marketStockInterests: defineTable({
    profileId: v.id('marketRefreshProfiles'),
    ownerId: v.string(),
    sourceModel: v.union(v.literal('legacy'), v.literal('canonical')),
    stockKey: v.string(),
    quantity: v.number(),
    updatedAt: v.number(),
    reconcileGeneration: v.optional(v.number()),
    active: v.boolean(),
  })
    .index('by_stock', ['sourceModel', 'stockKey'])
    .index('by_profile', ['profileId', 'active'])
    .index('by_owner', ['ownerId', 'active'])
    .index('by_active_updated', ['active', 'updatedAt'])
    .index('by_model_active_updated', ['sourceModel', 'active', 'updatedAt'])
    .index('by_model_active_generation', [
      'sourceModel',
      'active',
      'reconcileGeneration',
    ]),
  marketRefreshTargets: defineTable({
    profileId: v.id('marketRefreshProfiles'),
    condition: v.string(),
    dueAt: v.number(),
    nextRetryAt: v.number(),
    activeJobId: v.optional(v.id('marketRefreshJobs')),
    fence: v.number(),
    retryCount: v.optional(v.number()),
    partialRetryCount: v.optional(v.number()),
    partialWindowAt: v.optional(v.number()),
    lastAdequateAt: v.optional(v.number()),
    lastAttemptAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    lastJobId: v.optional(v.id('marketRefreshJobs')),
    lastJobState: v.optional(
      v.union(
        v.literal('queued'),
        v.literal('running'),
        v.literal('succeeded'),
        v.literal('partial'),
        v.literal('failed'),
        v.literal('blocked_access'),
        v.literal('cancelled'),
      ),
    ),
    lastJobCompletedAt: v.optional(v.number()),
    lastUsedAt: v.number(),
    active: v.boolean(),
  })
    .index('by_profile_condition', ['profileId', 'condition'])
    .index('by_due', ['active', 'dueAt'])
    .index('by_retry', ['active', 'nextRetryAt']),
  marketRefreshJobs: defineTable({
    targetId: v.id('marketRefreshTargets'),
    state: v.union(
      v.literal('queued'),
      v.literal('running'),
      v.literal('succeeded'),
      v.literal('partial'),
      v.literal('failed'),
      v.literal('blocked_access'),
      v.literal('cancelled'),
    ),
    priority: v.number(),
    createdAt: v.number(),
    eligibleAt: v.number(),
    attempts: v.number(),
    workerId: v.optional(v.string()),
    requestCount: v.optional(v.number()),
    token: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    errorCode: v.optional(v.string()),
    receipt: v.optional(v.string()),
  })
    .index('by_state_eligible', ['state', 'eligibleAt'])
    .index('by_target_created', ['targetId', 'createdAt'])
    .index('by_completed', ['completedAt'])
    .index('by_priority_state_eligible', ['priority', 'state', 'eligibleAt']),
  marketProviderControl: defineTable({
    key: v.literal('cardmarket'),
    leaseToken: v.optional(v.string()),
    leaseOwner: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    nextRequestAt: v.number(),
    cooldownUntil: v.number(),
    lastRequestAt: v.optional(v.number()),
    sessionState: v.union(
      v.literal('unknown'),
      v.literal('ready'),
      v.literal('login_needed'),
      v.literal('challenge'),
    ),
    windowStart: v.number(),
    windowCount: v.number(),
    claimCount: v.optional(v.number()),
    fairnessWindowAt: v.optional(v.number()),
    scheduledRequestCount: v.optional(v.number()),
    interactiveRequestCount: v.optional(v.number()),
    requestIntervalMs: v.optional(v.number()),
    settingsUpdatedAt: v.optional(v.number()),
    schedulingMode: v.optional(
      v.union(v.literal('balanced'), v.literal('convention')),
    ),
  }).index('by_key', ['key']),
  marketWorkerSessions: defineTable({
    workerId: v.string(),
    accountId: v.optional(v.string()),
    accountToken: v.optional(v.string()),
    state: v.union(
      v.literal('unknown'),
      v.literal('anonymous'),
      v.literal('ready'),
      v.literal('login_needed'),
      v.literal('challenge'),
    ),
    updatedAt: v.number(),
  })
    .index('by_worker', ['workerId'])
    .index('by_account', ['accountId', 'workerId']),
  marketWorkerAccounts: defineTable({
    accountId: v.string(),
    leaseOwner: v.optional(v.string()),
    leaseToken: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    fence: v.number(),
    blockedState: v.optional(
      v.union(v.literal('login_needed'), v.literal('challenge')),
    ),
    updatedAt: v.number(),
  })
    .index('by_account', ['accountId'])
    .index('by_lease', ['leaseUntil']),
  marketWorkerAccountAssignments: defineTable({
    workerId: v.string(),
    accountId: v.string(),
    assignedAt: v.number(),
  })
    .index('by_worker', ['workerId'])
    .index('by_account', ['accountId']),
  marketWorkerCredentials: defineTable({
    key: v.literal('cardmarket'),
    revision: v.number(),
    accounts: v.array(
      v.object({
        accountId: v.string(),
        version: v.literal(1),
        keyId: v.string(),
        iv: v.string(),
        tag: v.string(),
        ciphertext: v.string(),
      }),
    ),
    updatedAt: v.number(),
  }).index('by_key', ['key']),
  marketCardmarketDiagnostic: defineTable({
    key: v.literal('cardmarket'),
    generation: v.number(),
    state: v.union(
      v.literal('queued'),
      v.literal('running'),
      v.literal('completed'),
      v.literal('expired'),
    ),
    mode: v.union(v.literal('anonymous'), v.literal('authenticated')),
    sampleCount: v.number(),
    createdAt: v.number(),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    deadlineAt: v.optional(v.number()),
    workerId: v.optional(v.string()),
    accountId: v.optional(v.string()),
    accountToken: v.optional(v.string()),
    leaseToken: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    requestIntervalMs: v.optional(v.number()),
    fence: v.number(),
    outcome: v.optional(
      v.union(
        v.literal('completed'),
        v.literal('rate_limited'),
        v.literal('challenge'),
        v.literal('login_needed'),
        v.literal('session_mismatch'),
        v.literal('unavailable'),
        v.literal('timeout'),
        v.literal('lease_lost'),
      ),
    ),
    requests: v.optional(v.number()),
    successful: v.optional(v.number()),
    lastHttpStatus: v.optional(v.number()),
    elapsedMs: v.optional(v.number()),
    observedIntervalMs: v.optional(v.number()),
    retryAt: v.optional(v.number()),
    lastAnonymous: v.optional(diagnosticSummaryValidator),
    lastAuthenticated: v.optional(diagnosticSummaryValidator),
  }).index('by_key', ['key']),
  marketOnDemandQuota: defineTable({
    key: v.string(),
    ownerId: v.string(),
    day: v.string(),
    targets: v.number(),
    updatedAt: v.number(),
  })
    .index('by_key', ['key'])
    .index('by_updated', ['updatedAt']),
  marketCurrentOffers: defineTable({
    targetId: v.id('marketRefreshTargets'),
    offers: v.array(
      v.object({
        listingId: v.string(),
        priceMinor: v.number(),
        sellerName: v.string(),
        sellerCountry: v.union(v.string(), v.null()),
        sellerSalesCount: v.union(v.number(), v.null()),
        sellerSalesDisplay: v.union(v.string(), v.null()),
        comment: v.union(v.string(), v.null()),
        commentTruncated: v.boolean(),
        quantity: v.union(v.number(), v.null()),
      }),
    ),
    observedAt: v.number(),
    receivedAt: v.number(),
    coverage: cmCoverage,
    firstPriceVerified: v.boolean(),
    parserVersion: v.string(),
    limitation: v.union(v.string(), v.null()),
  }).index('by_target', ['targetId']),
  marketPriceDaily: defineTable({
    targetId: v.id('marketRefreshTargets'),
    day: v.string(),
    observedAt: v.number(),
    firstPriceMinor: v.union(v.number(), v.null()),
    sampleCount: v.number(),
    coverage: cmCoverage,
    firstPriceVerified: v.boolean(),
  })
    .index('by_target_day', ['targetId', 'day'])
    .index('by_day', ['day']),
  marketRefreshMaintenance: defineTable({
    key: v.string(),
    cursor: v.union(v.string(), v.null()),
    phase: v.optional(v.union(v.literal('scan'), v.literal('deactivate'))),
    generation: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    updatedAt: v.number(),
    processed: v.number(),
  }).index('by_key', ['key']),
  marketMappingRequirements: defineTable({
    key: v.string(),
    sourceModel: v.union(v.literal('legacy'), v.literal('canonical')),
    stockKey: v.string(),
    ownerId: v.string(),
    cardName: v.string(),
    catalogueKey: v.string(),
    language: v.union(v.string(), v.null()),
    reason: v.union(
      v.literal('missing_language'),
      v.literal('unsupported_catalogue'),
      v.literal('unmapped'),
      v.literal('ambiguous'),
      v.literal('not_raw_card'),
    ),
    updatedAt: v.number(),
  })
    .index('by_key', ['key'])
    .index('by_owner', ['ownerId'])
    .index('by_updated', ['updatedAt']),
};
const fail = () => {
  throw new Error('INVALID_MARKET_CAPTURE');
};
const text = (x: unknown, max: number) =>
  typeof x === 'string' &&
  x.length > 0 &&
  x.length <= max &&
  !/[\x00-\x1f]/.test(x);
const integer = (x: unknown, min: number, max: number) =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
function keys(value: unknown, expected: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join() !== expected.sort().join()
  )
    fail();
}
export function productKey(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return fail();
  }
  if (
    url.origin !== 'https://www.cardmarket.com' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/[a-z]{2}\/[A-Za-z][A-Za-z0-9]*\/Products\/(Singles|Cards)\/[^/]+\/[^/]+\/?$/.test(
      url.pathname,
    ) ||
    /%2f|%5c/i.test(url.pathname) ||
    value.length > 1000
  )
    fail();
  return url.pathname.replace(/^\/[a-z]{2}\//, '/').replace(/\/$/, '');
}
export function validateCapture(
  value: unknown,
  now: number,
): asserts value is Capture {
  keys(value, [
    'requestId',
    'productUrl',
    'productName',
    'externalProductId',
    'observedAt',
    'parserVersion',
    'page',
    'hasNextPage',
    'coverage',
    'filters',
    'rowsSeen',
    'rowsSkipped',
    'offers',
  ]);
  const c = value as Capture;
  if (
    !text(c.requestId, 100) ||
    !text(c.productName, 300) ||
    !text(c.parserVersion, 80) ||
    !/^cardmarket-dom\/\d+\.\d+\.\d+$/.test(c.parserVersion) ||
    !integer(c.observedAt, now - 7 * 86400000, now + 300000) ||
    !integer(c.page, 1, 10000) ||
    !['visible-page', 'partial-page'].includes(c.coverage) ||
    (c.hasNextPage !== null && typeof c.hasNextPage !== 'boolean') ||
    (c.externalProductId !== null && !/^\d{1,20}$/.test(c.externalProductId))
  )
    fail();
  productKey(c.productUrl);
  if (
    !Array.isArray(c.filters) ||
    c.filters.length > 30 ||
    !Array.isArray(c.offers) ||
    c.offers.length > 100 ||
    !integer(c.rowsSeen, 0, 10000) ||
    !integer(c.rowsSkipped, 0, 10000) ||
    c.rowsSeen !== c.rowsSkipped + c.offers.length ||
    (c.rowsSkipped > 0 && c.coverage !== 'partial-page')
  )
    fail();
  for (const f of c.filters) {
    keys(f, ['name', 'value']);
    if (
      !text(f.name, 80) ||
      typeof f.value !== 'string' ||
      f.value.length > 200 ||
      /[\x00-\x1f]/.test(f.value)
    )
      fail();
  }
  const ids = new Set<string>();
  for (const o of c.offers) {
    keys(o, [
      'listingId',
      'priceMinor',
      'currency',
      'quantity',
      'condition',
      'language',
      'shippingMinor',
      'seller',
    ]);
    if (
      !/^\d{1,30}$/.test(o.listingId) ||
      ids.has(o.listingId) ||
      !integer(o.priceMinor, 0, 1000000000) ||
      !['EUR', 'GBP', 'USD', 'CHF'].includes(o.currency) ||
      (o.quantity !== null && !integer(o.quantity, 1, 1000000)) ||
      (o.shippingMinor !== null && !integer(o.shippingMinor, 0, 1000000000))
    )
      fail();
    ids.add(o.listingId);
    for (const field of ['condition', 'language', 'seller'] as const)
      if (o[field] !== null && !text(o[field], 100)) fail();
  }
}
async function account(ctx: any, actor: string) {
  const id = ctx.db.normalizeId('accounts', actor),
    a = id ? await ctx.db.get(id) : null;
  if (!a || a.disabledAt !== undefined)
    throw new Error('INVALID_MARKET_CREDENTIAL');
  return a;
}
export async function issueCredential(
  ctx: any,
  args: {
    actor: string;
    tokenHash: string;
    label: string;
    expiresAt: number | null;
  },
) {
  const now = Date.now(),
    a = await account(ctx, args.actor);
  if (
    !/^[a-f0-9]{64}$/.test(args.tokenHash) ||
    !text(args.label, 80) ||
    (args.expiresAt !== null &&
      !integer(args.expiresAt, now + 1000, now + 90 * 86400000))
  )
    throw new Error('INVALID_MARKET_CREDENTIAL');
  const active = await ctx.db
    .query('marketCredentials')
    .withIndex('by_actor_active', (q: any) =>
      q
        .eq('actor', args.actor)
        .eq('sessionVersion', a.sessionVersion ?? 0)
        .eq('revokedAt', undefined)
        .gt('expiresAt', Date.now()),
    )
    .take(100);
  const lifetime = await ctx.db
    .query('marketCredentials')
    .withIndex('by_actor_active', (q: any) =>
      q
        .eq('actor', args.actor)
        .eq('sessionVersion', a.sessionVersion ?? 0)
        .eq('revokedAt', undefined)
        .eq('expiresAt', null),
    )
    .take(100);
  if (active.length + lifetime.length >= 100)
    throw new Error('MARKET_CREDENTIAL_LIMIT');
  return ctx.db.insert('marketCredentials', {
    ...args,
    scope: 'market:capture',
    sessionVersion: a.sessionVersion ?? 0,
    createdAt: now,
    windowAt: now,
    windowCount: 0,
  });
}
export async function revokeCredential(
  ctx: any,
  args: { actor: string; credentialId: string },
) {
  await account(ctx, args.actor);
  const id = ctx.db.normalizeId('marketCredentials', args.credentialId),
    row = id ? await ctx.db.get(id) : null;
  if (!row || row.actor !== args.actor)
    throw new Error('MARKET_CREDENTIAL_NOT_FOUND');
  if (!row.revokedAt) await ctx.db.patch(row._id, { revokedAt: Date.now() });
  return { revoked: true };
}
export async function listCredentials(
  ctx: any,
  args: { actor: string; cursor: string | null; limit: number },
) {
  const a = await account(ctx, args.actor);
  if (!integer(args.limit, 1, 50)) throw new Error('INVALID_MARKET_CREDENTIAL');
  const result = await ctx.db
    .query('marketCredentials')
    .withIndex('by_actor', (q: any) => q.eq('actor', args.actor))
    .order('desc')
    .paginate({ cursor: args.cursor, numItems: args.limit });
  return {
    items: result.page
      .filter((row: any) => row.deletedAt === undefined)
      .map((row: any) => ({
        credentialId: row._id,
        label: row.label,
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
        invalidated: row.sessionVersion !== (a.sessionVersion ?? 0),
      })),
    nextCursor: result.isDone ? null : result.continueCursor,
  };
}
export async function deleteCredential(
  ctx: any,
  args: { actor: string; credentialId: string },
) {
  await account(ctx, args.actor);
  const id = ctx.db.normalizeId('marketCredentials', args.credentialId),
    row = id ? await ctx.db.get(id) : null;
  if (!row || row.actor !== args.actor)
    throw new Error('MARKET_CREDENTIAL_NOT_FOUND');
  if (row.deletedAt === undefined)
    await ctx.db.patch(row._id, {
      deletedAt: Date.now(),
      revokedAt: row.revokedAt ?? Date.now(),
    });
  return { deleted: true };
}
export async function ingestCapture(
  ctx: any,
  args: { tokenHash: string; capture: Capture; digest: string },
) {
  const now = Date.now();
  validateCapture(args.capture, now);
  if (!/^[a-f0-9]{64}$/.test(args.digest)) fail();
  const credential = await ctx.db
    .query('marketCredentials')
    .withIndex('by_hash', (q: any) => q.eq('tokenHash', args.tokenHash))
    .unique();
  if (
    !credential ||
    credential.revokedAt !== undefined ||
    credential.deletedAt !== undefined ||
    (credential.expiresAt !== null && credential.expiresAt <= now) ||
    credential.scope !== 'market:capture'
  )
    throw new Error('INVALID_MARKET_CREDENTIAL');
  const a = await account(ctx, credential.actor);
  if ((a.sessionVersion ?? 0) !== credential.sessionVersion)
    throw new Error('INVALID_MARKET_CREDENTIAL');
  const c = args.capture,
    prior = await ctx.db
      .query('marketCaptures')
      .withIndex('by_actor_request', (q: any) =>
        q.eq('actor', credential.actor).eq('requestId', c.requestId),
      )
      .unique();
  if (prior) {
    if (prior.digest !== args.digest) throw new Error('MARKET_RETRY_CONFLICT');
    return {
      captureId: prior._id,
      replayed: true,
      observations: prior.offerCount,
    };
  }
  const count = now - credential.windowAt >= 60000 ? 0 : credential.windowCount;
  if (count >= 30) throw new Error('MARKET_RATE_LIMIT');
  await ctx.db.patch(credential._id, {
    windowAt: count === 0 ? now : credential.windowAt,
    windowCount: count + 1,
  });
  const key = productKey(c.productUrl);
  let product = await ctx.db
    .query('marketProducts')
    .withIndex('by_key', (q: any) => q.eq('key', key))
    .unique();
  if (!product) {
    const id = await ctx.db.insert('marketProducts', {
      source: 'cardmarket',
      key,
      url: c.productUrl,
      name: c.productName,
      externalProductId: c.externalProductId,
      firstSeenAt: c.observedAt,
      lastSeenAt: c.observedAt,
    });
    product = await ctx.db.get(id);
    await ctx.db.insert('marketProductMappings', {
      productId: id,
      status: 'unknown',
      evidence: 'Captured page; catalog identity has not been verified.',
      actor: credential.actor,
      createdAt: now,
    });
  } else {
    if (
      product.externalProductId &&
      c.externalProductId &&
      product.externalProductId !== c.externalProductId
    )
      throw new Error('MARKET_PRODUCT_CONFLICT');
    await ctx.db.patch(product._id, {
      externalProductId: product.externalProductId ?? c.externalProductId,
      firstSeenAt: Math.min(product.firstSeenAt, c.observedAt),
      lastSeenAt: Math.max(product.lastSeenAt, c.observedAt),
    });
  }
  const { offers, ...capture } = c;
  const captureId = await ctx.db.insert('marketCaptures', {
    ...capture,
    actor: credential.actor,
    credentialId: credential._id,
    digest: args.digest,
    productId: product._id,
    receivedAt: now,
    offerCount: offers.length,
  });
  for (const offer of offers) {
    let listing = await ctx.db
      .query('marketListings')
      .withIndex('by_external', (q: any) =>
        q.eq('source', 'cardmarket').eq('externalId', offer.listingId),
      )
      .unique();
    if (listing && listing.productId !== product._id)
      throw new Error('MARKET_LISTING_CONFLICT');
    if (!listing) {
      const id = await ctx.db.insert('marketListings', {
        source: 'cardmarket',
        externalId: offer.listingId,
        productId: product._id,
        firstSeenAt: c.observedAt,
        lastSeenAt: c.observedAt,
        lastReceivedAt: now,
      });
      listing = await ctx.db.get(id);
    } else
      await ctx.db.patch(listing._id, {
        firstSeenAt: Math.min(listing.firstSeenAt, c.observedAt),
        lastSeenAt: Math.max(listing.lastSeenAt, c.observedAt),
        lastReceivedAt: now,
      });
    const { listingId, ...attributes } = offer;
    await ctx.db.insert('marketListingObservations', {
      ...attributes,
      captureId,
      listingId: listing._id,
      productId: product._id,
      actor: credential.actor,
      observedAt: c.observedAt,
      receivedAt: now,
    });
  }
  return { captureId, replayed: false, observations: offers.length };
}
