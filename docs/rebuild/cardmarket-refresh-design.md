# Cardmarket listings: scheduled refresh, on-demand reads and price history

Status: implemented locally, 22 December 2026. Compose now includes the worker and independent scheduler; optional automatic login uses a DB-encrypted credential pool and DB-managed rate settings. Production activation, actual credentials and sustained capacity remain unverified. See the operating guide for the deployment contract.

## 1. Decision

Use **Convex as the shared source of truth**, with a separate **Node/Patchright worker** and an independent **scheduler container**. The API reads saved listings and requests refreshes through the same durable job queue used by cron. Chrome runs in the worker, outside Hono request handlers.

For every distinct card, printed language and finish present in active stock, keep the **20 lowest eligible offers for each condition in the current cache only**, including each seller's displayed sales count and country. **For French-language cards, accept only sellers located in France or Belgium; for every other card language, accept sellers from all countries.** Apply this rule before selecting offers or calculating the historical first price. For history, keep only the **first/cheapest observed asking price**, its observation time and minimal quality metadata. Proposed history resolution is one point per target per UTC day, using the latest valid observation that day. Historical listing arrays, seller details and comments are not retained by this new pipeline. Ten current offers is a useful smaller sample, not permission to invent missing offers or call incomplete coverage complete.

Plan background refreshes for **42 hours after the last adequate observation**, with a **48-hour freshness objective**. This provides six hours of recovery margin. Start with **one listing-page request every 30 seconds across the entire deployment**, then assess measured capacity. There is no verified Cardmarket rate allowance, and a login is not evidence of a higher allowance.

The stock size is unknown and expected to grow. Capacity measurement and backlog alerts are therefore required features, not later additions. Keeping every condition of an arbitrarily large catalogue fresh every two days is not achievable at a fixed request rate. The system must expose that conflict rather than quietly skip cards or multiply requests across servers.

## 2. What is already established

- The application has a Hono API, Convex business data and private R2 storage. Current market retrieval in `apps/api/src/marketPrices/index.ts` uses process-local caches and in-flight promises; those cannot coordinate two servers.
- `convex/shared/marketCapture.ts` already defines marketplace products, mappings, captures and listing observations. Its ingestion contract is tied to extension credentials and does not include seller comments or seller sales counts. Reuse product identity/mapping concepts, but introduce a worker ingestion contract, replaceable current listings and price-only history; do not make the new scheduler depend on the extension.
- Live testing retrieved 50 unfiltered offers and 50 French offers for Psyduck ASC226. A separate Patchright + installed Chrome reproduction succeeded after interacting with the visible Cloudflare checkbox. The existing Cardmarket normalizer read the French HTML successfully.
- Clicking “Show more results” anonymously produced “Log in to see more offers.” Authenticated pagination, condition coverage, unattended challenge recovery and the deployment browser environment still need acceptance testing. Desktop success is not proof of reliable server operation.
- A Cardmarket canonical-link element was absent on the successful product page. Verify final product identity using the expected URL, heading and available product metadata; an absent optional canonical tag is not itself a failure.

This proposal supersedes the older direct-HTTP-only/no-worker constraint for the new Cardmarket path. Other marketplace adapters and existing historical observations remain outside its implementation scope.

## 3. Components and deployment

```mermaid
flowchart LR
  UI[Web or mobile] --> API[Hono API]
  API -->|Read latest / ensure refresh job| DB[(Shared Convex deployment)]
  C1[Server A cron planner] -->|Ensure due jobs| DB
  C2[Server B cron planner] -->|Ensure due jobs| DB
  W1[Server A worker] <-->|Claim / heartbeat / commit| DB
  W2[Server B worker] <-->|Claim / heartbeat / commit| DB
  W1 -->|When holding provider lease| CM[Cardmarket via Chrome]
  W2 -->|When holding provider lease| CM
```

There are three independently runnable processes from the same repository/image family:

1. **API:** authenticates clients, resolves exact product identity, reads current data/history, and ensures a refresh job exists. It does not own Chrome or the refresh schedule.
2. **Planner CLI:** invoked every minute by the scheduler container on either or both servers. It reads indexed due targets and ensures jobs exist in bounded batches. It talks directly to Convex through a restricted service interface, never through an Hono HTTP endpoint. An API outage does not stop scheduled work.
3. **Worker:** a supervised long-running process on each server, polling eligible jobs every five seconds when idle. It maintains its own browser profile and executes Patchright work only after obtaining database leases and a request permit. Keeping this process warm avoids launching Chrome for every API request.

Compose includes a worker and a scheduler; their commands are:

```text
scheduler, every minute: pnpm --dir apps/api market-worker:plan
supervised process: pnpm --dir apps/api market-worker:run
daily maintenance: pnpm --dir apps/api market-worker:prune
optional enrollment catch-up: pnpm --dir apps/api market-worker:reconcile-stock
```

An optional local lock reduces overlapping planner processes on one host. Correctness comes from Convex transactions, so local locks are not required for cross-server deduplication. No Redis, Kafka or second business database is necessary initially.

Use pinned Patchright with installed Chrome, a headed browser with a virtual display on Linux, persistent local profiles, and a restricted operator access path for login/challenge recovery. Validate this exact container environment before enabling recurring collection.

## 4. Identity and scheduled scope

A **profile** identifies one comparable market:

```text
Cardmarket product identity
+ exact printed language
+ finish / variant / edition flags
+ currency (EUR initially)
+ seller-location policy (French cards: BE/FR; other languages: all countries)
+ eligibility-policy version
```

A **target** is one profile plus one exact condition. Conditions are `MT, NM, EX, GD, LP, PL, PO`; explicitly map the app's `M` to Cardmarket `MT`. Unknown conditions do not become NM. Ordinary, reverse-holo, first-edition and special-pattern cards must not be mixed because a product URL happens to be shared. Ambiguous mappings become `mapping_required` and consume no browser requests.

Seller country means the location explicitly reported on the listing by Cardmarket (the captured page labels it “Item location”), not the seller's citizenship. Normalize that value to an ISO country code. For printed language `fr`, the permitted set is `BE, FR`; a missing/unknown location is not eligible. For all other supported printed languages, apply no seller-country restriction and allow an unknown country as `null`. This rule depends on the **card's printed language**, not the website language, buyer location or seller name. An unknown card language must be resolved rather than treated as unrestricted.

Profile identity and eligibility policy are immutable. A corrected mapping or changed comparison policy creates a new profile/version and moves scheduling interests; it does not reinterpret existing history under new filters. Old queued work is cancelled or allowed to finish only into its original history scope.

Default scheduled scope is all seven conditions for mapped, raw single-card profiles with positive available stock. Duplicate copies, lots, purchase prices and stock owners do not multiply public listing requests. Selling the last available copy removes scheduling interest but preserves history. Newly stocked profiles become due when the incremental stock pass enrolls them. Unstocked acquisition research can use the on-demand path, without enrolling the entire catalogue in cron.

The planner advances a bounded, paginated stock reconciliation batch before it plans due targets; a separate command can run up to 20 batches to catch up faster. New stock enrollment latency is bounded by the current reconciliation pass and stock volume. An API or scan demand for a known mapped product creates its target/job immediately. There are no stock-write hooks in this change; adding mutation hooks is a future optimization. Aggregate across the application's applicable ownership boundaries; keep owner-to-stock interests private even when public price snapshots are shared. The legacy `items` model and canonical `products`/`stockItems`/`stockLots` model use separate adapters and their existing availability rules; configure only the adapter for the deployed model.

Graded cards, bundles and sealed products need separate comparable-market policies. Do not silently include them in raw-card condition samples or derive grading from seller comments.

## 5. Collecting 20 offers per condition honestly

Twenty globally cheapest offers are not twenty offers for each condition. In the verified sample, all 50 cheapest unfiltered offers were Italian; language must be applied upstream and verified on each returned row.

For a condition target:

1. Navigate to the exact product using the language/variant filters supported by the current UI. For French cards, also select France and Belgium as seller locations where the UI supports it; discover the actual country filter IDs instead of guessing them. For other languages, explicitly clear country restrictions, including any inherited browser-session preferences. Validate the selected controls, final product identity, currency and returned row attributes.
2. Use ascending price ordering and verify it. Use a condition filter as a narrowing aid only after checking its semantics. The observed `minCondition` control means minimum quality, not an exact condition filter.
3. Parse explicit condition codes and retain only the requested condition. Parse each row's seller/item location and enforce the country policy locally even when an upstream filter was applied. A French card from Germany, Italy or any country outside BE/FR is excluded; an English or other-language card from those countries remains eligible. Exclude signed/altered offers according to the profile policy where those flags can be established. Unsupported eligibility evidence produces a coverage limitation, not guessed comparability.
4. Deduplicate by listing ID, sort by integer price in cents, then listing ID for deterministic ties. Keep the first 20 eligible listings. Store quantity separately; a seller offering five copies is one listing, not five comparable observations.
5. Continue using the same browser session while additional pages can improve the requested sample. Initially cap a condition attempt at six offer-page requests and five minutes. Requests still need the shared rate permit. Reaching a cap produces partial coverage, not an empty market.

Coverage is stored independently from data age:

- `top_k_verified`: 20 eligible rows found in a verified ascending-price traversal, with sufficient pagination evidence to establish the cutoff. This describes the observed filtered sequence, not a simultaneous snapshot of the entire marketplace.
- `exhausted`: the eligible result set was demonstrably exhausted, possibly with fewer than 20 offers or zero offers.
- `partial`: login gate, page cap, unknown ordering, skipped rows, missing filter evidence or incomplete pagination prevented the claim. Keep useful observed rows and explain the limitation.

Reaching ten rows is a useful partial result, but does not by itself prove the ten cheapest. A verified exhausted set with only three rows is a valid result. If the site shows no exact-condition offers in the pages visited but more pages exist, the result is unknown/partial, not zero supply.

Reuse rows from a fetched page for other conditions when their identity and eligibility match. Only mark another target adequately refreshed when its own coverage requirement is established. This optimization must not stamp all seven conditions fresh from a page containing only NM cards.

Country filtering occurs **before** sorting/truncating to 20 and before choosing the historical first price. Filtering an already-truncated global top-20 can miss eligible offers and is not sufficient. If the site cannot apply the country filter, paginate and filter locally within the same request budget, then mark partial coverage when that budget prevents obtaining/proving the eligible sample. Unknown-country rows excluded from French results may make the minimum or top-20 unprovable if they occur before the cutoff; preserve that limitation. The earlier 50-row French-language proof did not establish the new BE/FR country restriction and must be revalidated during implementation.

Authenticated pagination may improve coverage. The exact number of accessible pages and any site-side cap must be established in the acceptance run; do not encode a promise of unlimited access.

## 6. API behavior and freshness

Implemented freshness defaults (independent of the background 42-hour cadence):

| Saved result | API behavior |
| --- | --- |
| Valid observation at most 24 hours old | Return immediately from Convex. Preserve coverage flags, including partial coverage. |
| Older than 24 hours, at most seven days old | Return saved offers marked stale and ensure one priority refresh job exists. |
| No observation, or older than seven days | Ensure a priority refresh and return `202` with status `pending` and a job reference. No browser work or wait occurs in the request. |
| Verified empty set | Cache the empty result for two hours for on-demand reads; do not repeatedly fetch on every click. |
| Partial sample with an earlier-than-normal retry due | Return it with its limitation; ensure at most one retry when permitted by the cooldown. |

“The API refreshes” means it requests work from the same worker pipeline. It does not spawn another browser inside the HTTP handler. This satisfies read-through behavior while keeping cron and browser execution independent from API availability. A cold refresh can take minutes under queueing or pagination, so the client must support a refreshing state instead of holding a connection until Chrome finishes.

Responses include `observedAt`, `ageSeconds`, `stale`, `coverage`, `firstPriceVerified`, `refreshState`, `refreshRetryAt`, `refreshJobId`, listings and limitations. Each request covers one exact condition; its observation time does not describe the other six buckets.

Failures retain the last good current data and its original timestamp. A challenge page, parser error or login gate cannot overwrite it with an empty list. Current offers older than seven days are not returned as the default quote; the history view exposes saved cheapest-price points, not historical listing details. Partial attempts that produce no trustworthy rows are attempt records only; a verified empty result is a separate successful observation.

Keep one replaceable current offer set per target, with `observedAt` and coverage, plus the separate scheduling timestamp `lastAdequateAt`. A newer trustworthy partial sample can replace current rows with its limitation clearly marked, but cannot advance `lastAdequateAt`. Do not retain an additional historical offer array merely to preserve the previous adequate result. Partial coverage retries follow their own six-hour cooldown, even if the partial rows themselves are younger than the normal 24-hour freshness threshold.

Existing staff authentication, origin checks and client quotas remain. Quotas become distributed where they protect the shared queue. A user-triggered refresh cannot bypass the provider budget or an existing job. Query evidence such as a user's stock description is not part of the shared offer payload.

Implemented HTTP contract (all routes require staff authentication):

| Route | Contract |
| --- | --- |
| `GET /api/v1/market-prices?source=cardmarket&...` | Read-through offers. Parameters include a verified numeric `productUrl`, printed `language`, `finish`, exact `condition`, optional `variantFlags`, query/card name and `mode=active`. |
| `GET /api/v1/market-prices/jobs/:id` | Job state and retry metadata; no worker credentials or listing payload. |
| `GET /api/v1/market-prices/history?source=cardmarket&...&cursor=...` | Same target identity, bounded daily price history (100 points per page), with quality flags and a cursor. |

Only supported language/finish/flag values and numeric Cardmarket product URLs enter the durable API. Cookie clients also require the existing application-origin header checks. An owner may create 1,000 previously untracked on-demand targets per UTC day by default, configurable through `CARDMARKET_ON_DEMAND_TARGETS_PER_DAY`; this is a shared queue quota, not an external request allowance. The HTTP routes retain a separate 30-requests-per-minute per-owner, per-process guard. Cache reads and polling consume that HTTP guard but do not inherently request Cardmarket pages.

The shared DTO contains seller name, sales count, country, comment, quantity, condition, timestamps and coverage. French-card BE/FR eligibility is derived server-side from printed language. Clients cannot remove it with a query flag.

### Scan and acquisition pricing

The newest scan candidate shows its Near Mint (`NM`) reference by default. Purchase forms request the first eligible offer for the selected condition and keep the listing panel accessible. Changing condition requests the corresponding reference. This fills the market-reference field; the existing acquisition discount still determines the buyback amount.

Automatic filling requires a fresh, verified EUR minimum for the exact mapped card, printed language, finish and edition. Unsupported mappings, incomplete price-order evidence, empty results and stale quotes do not become zero or a guessed price. A late response for an earlier card/condition cannot change the active form, and an in-flight response cannot overwrite a manual edit. The latest scan candidate remains provisional until the operator confirms the recognition.

## 7. Two-server coordination: leases, fencing and idempotency

Use short Convex mutations for coordination; perform all network/browser work outside transactions. Convex provides serializable mutations and atomic commits, making it suitable for claiming jobs and publishing current results with price history [1]. Indexes are lookup tools, not SQL unique constraints: enforce each natural key through the common transactional creation function.

### Job lifecycle

```text
queued -> running -> succeeded / partial
                  -> blocked_access / failed
                  -> cancelled

After the target retry deadline, ensure/plan may create a new job.
Unresolved catalogue mappings are tracked separately and are not scraped.
```

Each target has one `activeJobId`. `ensureRefresh(targetId)` atomically reads that target, returns the active job if present, or creates one and updates the pointer. Cron and API use this same mutation. An eligible priority promotion updates the existing job rather than creating a duplicate. A transaction conflict retries against the latest state.

The queue uses the target's durable `nextRetryAt`/`dueAt`; the request permit separately enforces provider cooldown. Ordinary API requests and repeated cron ticks cannot recreate a terminally failed job immediately or reset its retry budget. A new refresh episode begins only when that cooldown expires or an operator records a relevant recovery/configuration change.

An atomic claim records `workerId`, a monotonically increasing **fencing token**, `leaseUntil`, `startedAt` and attempt count. Implemented job lease: **90 seconds**, heartbeat every **20 seconds**, maximum attempt duration **five minutes**. All times used for lease decisions come from database-side execution, not independent host clocks.

A second lease in `marketProviderControl` allows only **one active Cardmarket browser executor deployment-wide** initially. This avoids simultaneous use of one account and provides active/passive failover between the servers. Each host has its own local browser profile; never mount one Chrome profile read/write on both machines. At most two accounts are encrypted in Convex with AES-256-GCM. One shared `CARDMARKET_CREDENTIALS_KEY` is injected into the API and worker containers on both servers; the browser, scheduler and deploy process never receive it. The API encrypts web submissions before sending them to Convex. A DB account lease assigns an available account to each worker; each host persists its generated identity and assignment. An empty pool means anonymous collection with partial pagination coverage. A blocked account stays assigned and is not rotated to evade a challenge.

The provider lease starts at at least 120 seconds (or twice the configured interval), with a 120-second heartbeat renewal. Renew both leases transactionally for an executing job. A health/control mutation must not preserve a provider lease indefinitely after its worker stops making progress.

Before each navigation or “load more,” a permit mutation verifies both lease tokens, checks cooldown/quota state, and reserves the next request slot. If a heartbeat or permit cannot be confirmed, the worker stops issuing requests. Late heartbeats cannot resurrect an expired lease. Heartbeat transactions do not reset rate counters.

Publishing results is one bounded transaction per condition target. It validates the current unexpired job lease and fencing token, checks `jobId` idempotency, replaces the current offer array, upserts the day's cheapest-price point and updates scheduling state. Only a newer valid observation may replace an existing daily point. Duplicate delivery with the same completed job token returns a replay acknowledgement without rewriting current data or history. The completion record retains only observation time, count and coverage; no historical listing payload is kept. After job retention expires, old commits are rejected rather than recreated.

If server A freezes, server B can claim the job after expiry and a conservative recovery delay. A's old token cannot publish or change B's lease. An outbound request already sent by A cannot be recalled: **exactly-once external HTTP execution is not guaranteed** after crashes or network partitions. The guarantees are one legitimate lease holder at a time, rejection of stale commits, and one committed result per job. This is the meaningful distributed guarantee; claiming that no duplicate website request can ever occur would be incorrect.

The worker supplies observation time, and Convex validates it against the server-side job-start time and receipt time with one minute of clock tolerance. Hosts require synchronized clocks. A multi-page sample spans an interval; receipt time is recorded separately and does not replace observation time.

## 8. Scheduling, throughput and growing stock

The planner reads indexed due targets in batches of 100. Each bounded transaction enqueues missing jobs and advances a shared durable cursor atomically. Both cron hosts use that cursor and per-target active-job deduplication.

Start with:

| Control | Proposed initial value |
| --- | --- |
| Global listing-page concurrency | 1 |
| Minimum gap between listing-page request starts | Default 30 seconds; DB `marketProviderControl.requestIntervalMs`, range 1–300 seconds |
| Planner cadence | Every minute |
| Planned adequate refresh interval | 42 hours |
| Maximum-age objective for stocked targets | 48 hours |
| Balanced mode when both queues have work | Approximate 80% scheduled / 20% interactive, by request cost at bounded job boundaries |
| Convention mode | `marketProviderControl.schedulingMode=convention`: interactive jobs first; background uses remaining capacity |
| Per-condition capture cap | Six listing requests / five minutes, including navigation and filter submission |

The interval is configurable independently of scheduling mode: enabling convention mode alone does not increase it. These are our starting limits, **not Cardmarket-approved limits**. Count product navigations, pagination and retries against the budget; don't count only successful jobs. Browser assets are additional traffic outside this listing-request counter; complete network telemetry is a deployment follow-up. Keep required challenge resources enabled. A login does not automatically increase any configured limit. Two workers share the same counters and do not double throughput. The `configure` CLI changes the shared DB settings atomically; environment values and request payload overrides cannot change them, and redeploys preserve them.

Prioritize by approaching deadline, then oldest adequately refreshed target, with an interactive queue sharing the explicit budget. Select between queues at bounded condition-job boundaries; interactive refresh is not guaranteed immediate execution. A refresh requested by the API also satisfies the scheduled target when its coverage is adequate, avoiding a second unnecessary capture.

Account for fairness in actual page permits over a bounded hourly window, not number of jobs: one six-page job costs more than a one-page job. Admission and page caps must preserve the reserved scheduled capacity while both queues have work. Retries are charged to the originating work class. A never-observed target has an enrollment-time deadline; successful attempts, not a bulk timestamp update, establish its initial freshness.

Capacity planning uses these quantities; current status reports bounded samples rather than an exhaustive inventory count:

```text
N = distinct active card/language/finish profiles
P = measured mean offer-page requests needed to refresh all scheduled conditions per profile
R = measured sustainable pages/hour, capped initially at 120

planned profile capacity at 42 hours <= 0.80 × R × 42 / P
required total pages/hour = N × P / (42 × 0.80)
```

The current collector needs at least a product navigation and a filter submission for each condition, and sometimes several pagination calls. Do not equate one profile with one request. `status` reports bounded queue/target samples, request cost and provisional capacity; this is not a two-day guarantee. Enrollment delay, unsupported mappings, challenges and incomplete coverage also count against that objective.

Future operating improvements include stable enrollment staggering, a complete coverage dashboard, and alerts at projected capacity or overdue thresholds. They are not deployed by this change. Current due dates follow successful adequate observations; failed attempts cannot advance `lastAdequateAt`.

## 9. Compact storage model

Use new shared schema helpers consumed by both Convex deployment layouts where required. Keep existing historical extension records readable; this design does not delete pre-existing records or fabricate their missing comments/seller counts. New worker ingestion uses the smaller model below.

| Table / record | Purpose and essential fields |
| --- | --- |
| Existing `marketProducts` / verified mappings | Product identity and one canonical card URL; avoid repeating URLs and product names in every offer. |
| `marketRefreshProfiles` | Unique market identity, product ID, language, finish/flags, currency, seller-country policy (`BE, FR` or unrestricted), policy version, lifecycle state. |
| `marketStockInterests` | Private stock-owner/product interest and reconciled availability; bounded rows, not an unbounded stock-ID array on one profile. |
| `marketRefreshTargets` | Profile + exact condition, active job pointer, fencing counter, current-record reference, due/retry times, last adequate observation. |
| `marketRefreshJobs` | Target, priority/deadline, state, attempts, worker lease/token, error code and small completion receipt/digest. |
| `marketProviderControl` | Provider execution lease, next permitted request time, shared rolling-budget counters, cooldown and session health. |
| `marketCurrentOffers` | One replaceable document per target: at most 20 current offers, observation interval, receipt time, coverage, parser version and count. |
| `marketPriceDaily` | One tiny target/UTC-day record: latest valid observation's cheapest price, actual observation time, sample count and quality flags. |

Each stored offer contains only:

```ts
{
  listingId: string;       // deduplication and link anchor
  priceMinor: number;      // integer EUR cents
  sellerName: string;
  sellerCountry: string | null;      // ISO country code from Cardmarket's displayed item location
  sellerSalesCount: number | null;   // exact count reported by Cardmarket
  sellerSalesDisplay: string | null; // fallback such as "2K" only if exact count is unavailable
  comment: string | null;
  commentTruncated: boolean;
  quantity: number | null;
}
```

Condition, language, currency and card link are inherited from the target/profile and returned explicitly to API consumers. Reconstruct the listing link from the saved product URL and listing ID where supported; it may later stop resolving to an active offer. The card link remains usable. Quantity and listing ID are small but necessary additions to the requested fields: they prevent duplicate rows and confusing available copies with distinct offers.

Read `sellerSalesCount` from the listing row's seller-sales badge/tooltip, using the exact number where present. The captured French page confirms that a visible `2K` badge has a tooltip reporting `2466 Sales | 1344 Available items`: save **2466**, not 2000 or 1344. This is the seller's overall count reported by Cardmarket at observation time, not sales of this particular card. It does not require opening every seller profile. Missing counts remain `null`, never zero; if only an abbreviated label is exposed, preserve it as a fallback display without inventing an exact count. Refresh these fields along with current offers; do not build a seller-profile history table.

Read `sellerCountry` from the dedicated location flag/label in that same row (for example `Item location: Belgium`), rather than from the card-language flag, username, comments or stock language. Store only the country code, not an address. The current cache records each listing's country; the numeric history inherits the BE/FR or unrestricted policy from its immutable profile and does not repeat seller-country data on each point.

Store visible comment text, not HTML. Preserve normal comments verbatim; cap exceptional comments at 2 KiB of UTF-8 and set `commentTruncated`. Treat comments as untrusted display text, never instructions. Cap each current-offer document at 64 KiB, comfortably below Convex's documented document limit [2]. Do not store screenshots, page markup, seller biographies, ratings, addresses or browser cookies with current offers. Optional failure screenshots/HTML belong in a restricted diagnostic store with a 24-hour TTL, disabled by default and with credentials excluded.

### Replace current details; retain only a small price point

On a valid refresh, update the single current document and discard its replaced offer array. Even an unchanged price gets its actual new observation time, but no second copy of the offer array is retained. The historical point contains no seller name, seller sales count, comment, quantity, listing ID or repeated card URL.

Current reads fetch one bounded document. Index current records by target, history by target/day, jobs by state/eligibility time and targets by scheduling time. Enforce one current record and one daily point through their transactional write functions; avoid indexes on offer arrays, comments and vendor metadata. All normal live reads use this current cache, not history scans.

## 10. History and retention

Historical meaning: **the cheapest eligible asking price observed in the latest valid refresh that day, for that exact card/language/finish/condition and seller-country policy**. French-card history therefore reflects only BE/FR offers; other-language history allows all seller countries. Do not mix earlier unrestricted French observations into this restricted series or rewrite them as if the restriction had applied. This is not a completed sale, a median, a market average or the lowest price seen at any moment during the day.

```ts
{
  targetId: Id<"marketRefreshTargets">; // inherits card, language, finish, condition and currency
  day: string;                       // UTC date of observation, not upload date
  observedAt: number;
  firstPriceMinor: number | null;     // null only for verified empty supply; never substitute zero
  sampleCount: number;
  coverage: "top_k_verified" | "exhausted" | "partial";
  firstPriceVerified: boolean;        // distinguishes proven first eligible price from sample minimum
}
```

One point per target/day is the proposed space-saving resolution. Several successful refreshes in a day update that same point to the newest valid observation, including its actual timestamp and quality flags. This deliberately does **not** preserve intraday movements. A date without a successful observation gets no fabricated point. Because the schedule runs about every two days, most inactive-on-demand targets will have fewer than one point per day.

A partial top-20 sample can still have a verified cheapest price if ascending order and the matching prefix establish it; otherwise `firstPriceVerified=false`. Preserve that distinction in the history response/chart rather than presenting an uncertain sample minimum as the market's cheapest offer. Collection/access failures write no price point and cannot erase a previous valid point. An older delayed result cannot replace a newer point for the same date.

Suggested retention policy for this new data:

- **Current listings:** one set of at most 20 offers per target, replaced on refresh. Keep the last usable set during outages with its original age. Remove current details after 30 days without stock interest or on-demand use.
- **Price-only history:** daily points in Convex for three years, configurable. No detailed listing history or marketplace R2 archive is created.
- **Transient job/error details:** 30 days. Completion receipts contain status/timing/digest only, not the listing payload.

Daily maintenance prunes expired daily points, inactive current caches and job metadata in bounded, idempotent batches. Check current stock interest/access time in the deletion transaction so a concurrent reactivation cannot lose a freshly used cache. Do not cascade these deletions into retained price history or delete pre-existing extension history as part of this feature.

Storage now grows with small numeric history points, while listing details stay bounded by currently retained targets. For example, 1,000 profiles × seven conditions × 15 observation days/month yields 105,000 small price points/month, with no seller/comment arrays attached. At most one daily point per target prevents heavy on-demand usage from accumulating a record for every refresh. Measure actual document/index bytes during the pilot; no offer-payload archive, content-addressed payload dictionary or archive manifest is needed.

## 11. Access, failures and operations

Do not request or place Cardmarket passwords in Compose environment values. Signed-in users can save accounts in web Settings → Cardmarket or submit a private account file through the worker CLI. Both paths encrypt the pool before making a worker-secret Convex call. The web routes authenticate sessions and retain CSRF protection. Read responses contain only account metadata, never passwords or encrypted envelopes. Pool updates use revision compare-and-set and retain untouched encrypted records. The worker polls encrypted pool revisions and decrypts with the shared runtime key. A missing/wrong key with an existing encrypted pool fails closed; no environment fallback is allowed. Losing or changing the key without re-encryption requires the old key or re-entering accounts. Operator recovery is needed for additional validation or a persistent block. Keep session material only in restricted worker storage/secrets, outside snapshots, API responses, logs and Git. Give the worker narrowly scoped Convex service operations rather than a production deployment key. The worker may log in and read listings; it has no purchase, cart, account-editing or selling workflow.

Persistent cookies can expire, and challenge clearance can depend on browser/IP. Do not copy one live profile across machines or assume a session transfers between hosts. Track which worker/session is ready, which needs login, and which needs challenge intervention. Resume through an operator-controlled browser if automatic handling fails; repeatedly clicking or relaunching is not a recovery strategy.

Failure policy:

- **429:** respect `Retry-After`, pause the shared provider gate and reduce the effective rate. No second-server bypass.
- **Transient timeout/5xx:** retry at increasing delays, initially 5, 15 and 60 minutes, with at most three retries per refresh episode. Every attempt consumes budget.
- **403/challenge:** one bounded normal browser verification attempt, then `blocked_access` and a shared cooldown/intervention signal. Pause new jobs until session health is restored or a bounded probe is allowed.
- **Login expired / pagination needs login:** retain partial offers where valid and expose the access limitation; don't hammer login or pagination.
- **Unknown DOM, identity mismatch, parser regression:** fail closed, preserve previous data and alert. Do not store an empty-price event.
- **Valid but capped partial sample:** keep usable evidence, schedule no sooner than six hours unless an access/configuration change explicitly unblocks it. Use at most two such coverage retries per 48-hour window; avoid starving other stock on impossible buckets.
- **Worker crash:** let leases expire, then resume with a new token. Reload the product when session-bound pagination cannot be continued safely.

Operational metrics: unique active profiles/targets, age per condition, overdue count, adequate/partial/empty/blocked counts, queue delay, pages per adequately refreshed profile, request/error/challenge rates, lease expirations, rejected stale commits, worker/session health, current/history bytes and pruning lag. Expose backlog and capacity in an internal status view without exposing stock ownership or credentials publicly.

## 12. Implementation sequence and acceptance

1. **Live collector contract:** pin browser versions; verify the deployed headed environment, optional login, exact condition/variant filters, French-card BE/FR location filtering, unrestricted other-language filtering, ordering and pagination on a representative small sample. Establish measured request cost per profile after eligibility filtering. No recurring schedule until this works.
2. **Shared data and queue:** add profiles, interests, targets, one current offer set per target, daily cheapest-price points, transactional ensure/claim/heartbeat/permit/commit operations and service authorization. Preserve legacy history.
3. **Worker:** browser lifecycle, bounded collection, explicit coverage, session-health state, global throttling, retry behavior and fail-closed parsing.
4. **API integration:** database-first reads, stale-data metadata, durable priority refresh, bounded waiting/polling and per-condition history responses. Replace only the Cardmarket direct-fetch path.
5. **Independent cron:** incremental stock enrollment, paginated reconciliation, staggered due planning, two-server coordination and capacity alerts. Run a small stock cohort before full enrollment.
6. **Retention:** bounded daily-point and inactive-cache pruning, then widen scope based on measured throughput and storage.

Required acceptance scenarios:

- Two planners and multiple API calls request the same target simultaneously: one active job.
- Two workers claim the same job: one valid claimant; an expired worker cannot publish after failover.
- Crash after sending a request, after parsing and after committing: retry cannot duplicate daily price points or roll current listings back to an older result.
- Heartbeat/database outage: no new unpermitted outbound requests; no expired lease resurrection.
- Global quota/cooldown applies across both servers and to both cron and on-demand requests.
- Slow or blocked jobs do not starve scheduled deadlines; cold API requests return a bounded refreshing response.
- French/Italian, finish variants, MT/app-M and other exact conditions remain separate. Mixed minimum-condition pages cannot masquerade as exact-condition top-20 results.
- French cards retain only explicitly located BE/FR offers; all other languages retain all seller countries. Verify local enforcement, unknown-country exclusion for French, and clearing a prior French country filter when the next job is for another language.
- Excluded-country offers do not consume the retained 20 slots or affect the historical minimum. A changed country policy creates a separate history scope rather than mixing incompatible price points.
- Exhausted zero offers, fewer than ten offers, ten partial offers, valid top-20 and access failures remain distinguishable.
- Repeated refreshes replace one current array and update at most one point per target/day; same-job replay changes neither. Historical records contain no seller/comment/listing payloads.
- Exact seller-sales tooltip counts take precedence over abbreviated badges; available-items counts cannot be mistaken for sales. Unknown counts stay null and need no extra seller-page requests.
- Verified empty supply, unknown sample minimum and verified cheapest price remain distinguishable; failures do not erase a valid daily point.
- Pruning is safe during worker retries and concurrent stock reactivation, and respects the separate current-cache and price-history retention periods.
- A sustained pilot reports actual two-day coverage and projected capacity. A miss remains visible; it is not erased by recording an unsuccessful attempt.

The initial settings above are the proposed defaults. Stock counts are discovered automatically. The main implementation gate is verified collection coverage and sustained capacity in the actual deployment environment, not simply having a working desktop demonstration.

## References

1. [Convex: optimistic concurrency and atomicity](https://docs.convex.dev/database/advanced/occ) and [mutation functions](https://docs.convex.dev/functions/mutation-functions). Database claims/publishing are atomic; external browser work must run outside mutations.
2. [Convex production limits](https://docs.convex.dev/production/state/limits). Keep snapshots and maintenance operations bounded; recheck limits against the deployed plan during implementation.
3. [Patchright Node project](https://github.com/Kaliiiiiiiiii-Vinyzu/patchright-nodejs). Use the tested persistent headed Chrome approach; the library itself is not a guarantee of future access.

## Web diagnostics

Settings also starts bounded anonymous or authenticated observations against the fixed Psyduck product. One Convex singleton coordinates the active generation, worker lease and fencing across both servers; it stores only the latest sanitized summary per mode. Queue and execution each expire after ten minutes. A lost worker does not cause automatic replay. The API only enqueues and reads results; Chrome remains in the worker.

The anonymous probe uses a fresh browser context with no account cookies; the authenticated probe checks session evidence on every product page. Every product navigation requires the existing shared request permit, with a default sample of five and a server maximum of twenty. The first challenge, login failure or rate limit stops the run, and 429 applies the shared cooldown. Reports distinguish tested cadence and successful page loads from an unknown provider quota. Login bootstrap and secondary page resources are outside the probe's page-load counter.
