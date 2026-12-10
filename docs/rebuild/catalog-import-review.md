# Independent catalog/import review — 2026-12-09

Reviewer: native agent `/root/market_capture`, independent of the catalog backend and root importer implementation. Read the shared schema/backend, CLI, Pokémon/Riftbound adapters, downloader, and catalog tests. Findings concern the files as read during this review; root is actively repairing them.

## Findings

### P1 — Real Riftbound source initially failed transformation (root reports repaired)

`apps/api/scripts/catalog/riftbound.ts` initially keyed checklist cards by set/card/language/shortCode but populated `number` with the printing's full publicCode. In the actual fetched `/tmp/cartelite-catalog-source/riftbound.json`, Flash has `OGS-011/024` and `OGS-011/024-P` under the same shortCode `OGS-011`; `riftboundPlan` threw `RIFTBOUND_ID_CONFLICT`. This was independently reproduced against those bytes, not inferred from a fixture.

Root subsequently reports using full publicCode in identity and transforming 10,043 printings into 33,464 records across five languages. This repair needs a permanent fixture distinguishing ordinary/promo checklist identities and a repeat stability test. The original conflict is no longer being presented as an unrepaired current defect.

### P1 — Correcting an adapter cannot create a new import for the same source pin

Pokémon uses the upstream revision as `version`; Riftbound uses the source-byte checksum. `catalog:begin` permanently binds source/version to the transformed plan checksum, attribution, language list and expected counts. Once any run exists, a transform correction or expanded snapshot scope at the same upstream pin raises `CATALOG_VERSION_CONFLICT`, even when the previous run failed validation. There is no CLI version override, failed-run abandonment/replacement, or adapter-version component.

This protects replay identity but leaves no normal recovery path for fixing an importer defect against immutable source bytes. Include a deterministic transform/schema version and plan digest in import identity while preserving the original source revision separately, or provide an explicit safe new-run mechanism. Exact repeat plans must remain idempotent and existing published generations must stay usable. Add a test where an initial plan fails reference validation, a corrected plan from the same source pin starts a new run, and the original published generation remains usable until the corrected run publishes.

### P2 — Unresolved borrowed-image owner is reported as a warning but produces an unstaggable plan

`pokemonPlan.picture` emits a borrowed asset with no `borrowedFromPrintingId` when its source printing lies outside the selected snapshot, then records only a warning. `catalog:batch` rejects this with `CATALOG_BORROWED_ORIGIN_REQUIRED`. Thus the reported partial plan is not valid for staging and errors only after import creation/possibly other batches.

Reject unresolved borrowed owners in plan validation before beginning an import, or explicitly model an unresolved external owner pointer without claiming a verified local reference. Never relabel a borrowed image as owned or fabricate the owner printing. Root acknowledged this and is adding an early failure.

### P2 — Manifest checksum is an identity label, not a verified final dataset digest

The backend validates the syntax of `checksum` and compares it when resuming, but `batch` and `validate` never establish that the submitted records match that checksum. Only distinct record counts and batch counts are reconciled. Existing tests deliberately use `'a'.repeat(64)` for all real record payloads, and they publish successfully. Local source-file checksums and CLI plan calculation do provide upstream-byte integrity; they are not a server-side manifest/content reconciliation.

Either enforce an expected batch-digest manifest / deterministic final content digest before ready/publication, or document this trust boundary explicitly rather than claiming the database verifies the plan checksum. For required validated import integrity, a regression should modify a record without changing the declared manifest and confirm publication fails. This is accidental-corruption protection, not an assertion that an administrator cannot bypass the system.

### P2 — Riftbound checklist cards expose no image despite known printing images

The adapter assigns assets only to printing records, while search returns hydrated card records. It never gives a Riftbound card `assetId` or `defaultPrintingId`. Every Riftbound search card therefore reports `imageStatus: missing` even when its source printings have images. Select a documented canonical printing only where justified (the source provides canonicalRank), or expose an explicit representative-image relationship and label it accurately. Do not silently use arbitrary art/finish as the selected printing. Test search hydration against a card with known images and multiple variants.

## Positive evidence

The checked backend uses generation-isolated writes and an atomic publication pointer. Missing rows are carried forward into the next generation; failed staging/validation does not switch publication. A stale concurrently staged run cannot publish over a changed base. Batches, query pages, term indexing, reference lookups and validation/carry-forward chunks are bounded. Import functions are internal. Search uses local Unicode terms, retains Chinese scripts in language filtering, and has no runtime upstream path. Existing business documents and accounting tables are not written by the importer.

## Exact verification

- `node --import ./apps/api/node_modules/tsx/dist/loader.mjs --test convex/tests/catalog.test.ts` — **8 passed, 0 failed** at review time.
- Direct invocation of the initial `riftboundPlan` against `/tmp/cartelite-catalog-source/riftbound.json` — **failed with `RIFTBOUND_ID_CONFLICT`**, independently isolated to `OGS-011/024` versus `OGS-011/024-P`.
- Read representative actual CardCorpus set/marketplace/painting files under `/tmp/cartelite-catalog-source`; source structures matched the broad adapter model. This was not a full-all-language import validation.

## Required acceptance still outstanding

Permanent importer/source-shape/checksum/resume fixtures and actual representative metadata-to-Convex staging are required; existing backend fixtures alone cannot verify adapter compatibility. Full 16-catalog coverage and borrowed-owner closure have not been independently demonstrated. Real deployed Convex limits, web/mobile images and real-browser behavior were not verified by this review. Findings repaired after this document require affected checks to run again. The overall goal is not approved complete.

## Independent repair recheck — 2026-12-10

Reviewed current `catalogDigest.ts`, backend digest writes/validation, updated adapters, shared linkage validation, both `catalogLinks` wrappers and backfill/stock tests. No implementation files changed by this reviewer.

The five initial findings are repaired in the reviewed code:

- Adapter versions now include source pin, adapter version and transformed-plan digest. Correcting transformed data produces a distinct immutable import identity; exact repeats retain identity.
- An atomic chained SHA-256 digest now advances with each new batch. Exact retry exits before advancing it. `validate` refuses to start/complete publication validation when the stream digest differs from the manifest. Carried records are deliberately not part of the submitted plan digest, preserving no-delete behavior.
- Unresolved borrowed-image owners now fail during plan construction before import creation.
- Riftbound includes full publicCode in checklist identity and derives `defaultPrintingId` / representative asset using canonicalRank and a stable tie break.
- Actual fetched Riftbound metadata transformed independently during this recheck: **10,043 printings, 6,763 checklist cards, 33,469 records, five languages (`en`, `fr`, `ko`, `zh-Hans`, `zh-Hant`)**. All checklist cards have a default printing; 4,592 have an asset for that selected printing. Missing default-printing images remain missing rather than being silently replaced with another variant.

Additional independent verification:

- `node --import ./apps/api/node_modules/tsx/dist/loader.mjs --test apps/api/tests/catalogImport.test.ts convex/tests/catalog.test.ts convex/tests/catalogLinks.test.ts` — **19 passed, 0 failed**.
- Compared `sha256Text` with Node crypto on **200 independently generated random/base64 + Unicode strings** of varying block lengths — all matched, in addition to permanent block-boundary test vectors.
- Executed `/tmp/catalog-review-adversarial.ts` against canonical convex-test: valid linked card accepted; wrong set, language and printing/card pairing rejected; a forged stock cursor naming another card's product rejected; a forged cursor naming a matching but hidden product returned no rows or private content.
- Inspected both backfills: writes are limited to catalog linkage/image/provenance and revision metadata on items/products. Manual, ambiguous and mismatched-language records are preserved; dry-run is default. No document, sale snapshot, stock quantity, cost, consignment term or accounting table write was introduced by backfill. Permanent tests verify unchanged skipped records and repeat stability. This is code/test evidence, not a byte-comparison of a production historical archive.

No new blocking publication, checksum or private-stock-row disclosure defect was found in this recheck. One small consistency issue remains: `marketLinksDefinition` prefers a supplied `printingId` without checking it belongs to the simultaneously supplied `cardId`; a contradictory request can receive a different public printing's marketplace link. It does not expose private stock, but should reject contradictory parent IDs rather than returning a misleading link. Root was notified.

Public stock cursors include internal product IDs as traversal state; eligibility is rechecked on every request and these IDs do not authorize a private row. Full Pokémon coverage, real Convex resource limits and browser/device/deployed acceptance remain outside this recheck and must not be inferred from these local passes.
