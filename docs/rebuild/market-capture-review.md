# Independent market capture review

Reviewer: `/root/catalog_clients`, independent of `/root/market_capture`. Date: 2026-12-09. Scope: shared Convex tables/handlers, both wrappers/service actions, Hono route/auth integration, extension parser/popup/manifest, and targeted tests. No implementation files were edited by this reviewer.

This review does **not** establish deployed/browser acceptance. The initial focused suite passed, but additional fixture inspection found correctness gaps. Root received findings while this review was running and began repairs; repaired and pending findings are distinguished below.

## Findings requiring repair or explicit verification

1. **P2 — Hidden rows are ingested as visible offers.** `apps/cardmarket-extension/parser.js`, article-row loop: `querySelectorAll` includes DOM rows with `hidden`, hidden ancestors, or CSS filtering. A synthetic `<div class="article-row" id="articleRow123" hidden>` containing a valid price was accepted with `coverage:'visible-page'`. This can mix offers hidden by the page's active filters into the captured sample. Exclude provably hidden rows (including hidden ancestors/computed style in the browser), account for them consistently, and add fixtures. Off-screen rows in the current page need not be excluded merely for being outside the viewport.

2. **P2 — Currency must not be inferred from bare `$`.** The root's initial currency repair recognized bare `$` as USD. A symbol alone does not distinguish USD from other dollar currencies. Require `USD`/`US$` or explicit page currency evidence; otherwise skip/mark unknown rather than inventing the unit. This is a new issue identified during repair, not present in the original EUR-only parser.

3. **P2 — Known language matching is case-insensitive but code conversion is case-sensitive.** The original and initial repaired parser accepted `title="english"` as a known label but stored `language:'english'`; `title="English"` produced `en`. The dimensions index would split the same language across different keys. Normalize known label lookup consistently while preserving truly unknown values as unknown. Chinese script distinctions must remain intact.

4. **P2 — Later external product identity evidence is discarded.** In `convex/shared/marketCapture.ts`, existing products only update first/last timestamps, while the capture destructuring drops `productUrl`, `productName`, and `externalProductId`. If the first page observation has a null external product ID and a subsequent trusted capture supplies it, no stored row retains the new evidence. Preserve the observed source fields on the immutable capture, and/or safely fill a previously unknown product ID after conflict validation. Keeping an immutable per-capture source snapshot also makes the exact visited locale URL auditable.

## Findings repaired during review

- **Credential lifetime exhaustion:** original issuance counted all historical credential rows and permanently blocked a new credential after 100 expired/revoked rows. Root added `by_actor_active(actor,revokedAt,expiresAt)` and bounded active-only counting. An independent Convex-test repro with 100 expired/revoked credentials now permits issuance without deleting history. Session-version-invalid credentials may also need exclusion from the active limit if they are intended to be replaceable immediately after reset.
- **Unknown next-page evidence:** original parser returned false whenever `.pagination` existed without a recognized English/French next link. A localized `aria-label="Weiter"` link to `?site=2` reproduced false. Root changed unrecognized controls to null; the same fixture now returns null.
- **Shipping and currency coverage:** original parser always stored null shipping and skipped every non-EUR offer. Root added visible shipping extraction and explicit EUR/GBP/CHF/USD recognition. Independent synthetic EUR fixture now records shipping 200 minor units; GBP price now records GBP 150 minor units. Different-currency shipping remains null, which is conservative. Actual DOM coverage remains unverified.

## Positive checks

- Issuance/revocation reuse live session validation and cookie Origin/CSRF protection. Capture credentials do not authenticate ordinary shop operations. Ingest rechecks account disablement, expiry, revocation and session version before replay acceptance.
- Plaintext tokens are generated server-side, hashed for storage, and kept in trusted extension session storage. Parser code contains no cookie reading/network/crawling. Optional API host permission is explicitly requested by the popup.
- Hono and internal mutation validate bounded capture/offer/filter structures. Body limit is 128 KiB; offers are capped at 100. Ingestion uses indexed identity lookups and one atomic mutation, so identity conflicts roll back the capture.
- Observations append immutable prices and receipt/observation timestamps; retry identity/digest prevents duplicate observations. Missing offers make no listing-status change. A missing offer table cannot produce a search-minimum capture.
- Unknown catalog mapping is explicitly retained. Conditions, language, currency and observation timestamp have an index suitable for later defined daily asking-price queries, without premature aggregation.

## Exact verification

- `node --import ./apps/api/node_modules/tsx/dist/loader.mjs --test apps/api/tests/marketCapture.test.ts convex/tests/marketCapture.test.ts`: **10 passed, 0 failed** at initial review. Covers both wrapper targets, Hono auth/validation, and synthetic parser fixtures.
- `/tmp/market-review-repro.cjs`: additional independent Cheerio/VM fixture run demonstrated hidden-row capture, lowercase language inconsistency, original false next-page inference, and original missing shipping/non-EUR coverage. Repeated after root's initial repairs: shipping/GBP and unknown-next behavior corrected; hidden/language issues still present at that point.
- `node --import ./apps/api/node_modules/tsx/dist/loader.mjs /tmp/market-credential-review.cjs`: independent Convex-test repro with 100 expired/revoked credential rows; **replacement allowed** after active-index repair.

The temporary repro scripts are local review aids, not durable regression tests. Root should add regressions for repaired findings and rerun affected checks. Existing fixture coverage does not verify installed extension permissions, current Cardmarket selectors, live filter controls, or deployed authenticated ingestion. Final acceptance must keep these limitations explicit.

## Final independent recheck — 2026-12-10

**Accepted for the reviewed local implementation scope: no remaining blocking findings from this review.** This supersedes the pending statuses above, while preserving the original findings and evidence. It does not declare the overall catalog project complete or establish live extension/deployment acceptance.

Inspected root repairs:

- Active credential counting now uses `(actor, sessionVersion, revokedAt, expiresAt)` and a bounded indexed read. Revoked, expired and reset-invalid credentials no longer exhaust the active limit; historical rows are retained.
- Captures retain immutable `productUrl`, `productName` and `externalProductId`. Existing products may fill a previously unknown external ID; conflicting known IDs still reject atomically. Earlier captures keep their original null/known values.
- Explicit currencies are parsed with the matching unit. Bare `$` is skipped, rather than asserted to be USD. Same-currency visible shipping is preserved; unknown/mismatched shipping remains null.
- Known language labels use case-insensitive lookup and preserve distinct Chinese scripts. Unrecognized pagination evidence stays null.
- Initial hidden-row repair missed CSS/ancestor visibility. This was reported during the recheck and root added a bounded ancestor walk using explicit attributes, inline styles and `doc.defaultView.getComputedStyle`. An independent fixture with a CSS-hidden row now yields zero offers/one skipped row; a `display:none` ancestor also yields zero offers/one skipped row; a visible control yields one offer/zero skipped rows. Viewport clipping alone is not used to discard valid offers.
- Both wrappers continue to expose issuance/revocation/ingestion as internal mutations. The service action retains its server-secret guard; browser clients use scoped capture credentials through Hono rather than directly selecting an actor or supplying a trusted digest.

Executed after final visibility repair:

- `node --import ./apps/api/node_modules/tsx/dist/loader.mjs --test apps/api/tests/marketCapture.test.ts convex/tests/marketCapture.test.ts`: **12 passed, 0 failed**.
- `pnpm --filter @tcg-marge/backend typecheck`: **passed**.
- `pnpm --filter @tcg-marge/canonical-backend typecheck`: **passed**.
- `pnpm --filter @tcg-marge/api typecheck`: **passed**.
- `/tmp/market-review-repro.cjs`: lowercase English normalized to `en`; EUR shipping retained; GBP unit retained; hidden-attribute offer skipped; unrecognized next link null.
- `/tmp/market-visibility-review.cjs`: CSS-hidden row and hidden ancestor skipped; visible control retained. This uses a synthetic computed-style adapter, not a real browser.
- `/tmp/market-credential-review.cjs`: replacement allowed with 100 expired/revoked credential rows.

No unrelated UI checks were rerun. Real Cardmarket DOM compatibility, installed-extension permissions, page filter behavior, and deployed end-to-end ingestion remain unverified and must not be reported as passed.
