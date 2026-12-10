# Published catalogs and observed offer history

Convex remains the only database. The existing Hono process, VPS deployment, web application and mobile application are reused. Both legacy and canonical Convex schemas expose the same additive catalog/capture functions. Existing stock ledgers, accounting, manual entry and historical document snapshots remain authoritative. There is no PostgreSQL service, image mirror, or catalog image upload to R2.

## Data responsibilities

- `catalogGames`, `catalogSeries`, `catalogSets`: game, era/group and language/region-specific release metadata. A multilingual regional release has a separate set identity for each printed language present.
- `catalogCards`: checklist identities, localized names and collector numbers. `catalogPrintings`: exact finishes, editions and source variants. Checklist counts and printing counts are computed separately during validation. Condition, grading and quantity remain on stock.
- `catalogAssets`: image IDs, imported URL templates, widths, attribution and borrowed-image owners; reference metadata only. Pokémon uses the pinned CardCorpus index's HTTPS `img.cardcorpus.com` template and 240/480/960 AVIF. The selected display picture does not silently select a printing for purchase. Missing images render placeholders. CardCorpus CC BY 4.0 covers dataset authors’ work, not Pokémon pictures/text; image copyright attribution is retained separately as stated in the pinned NOTICE. Riftbound uses source image IDs and the OpenRift media reference convention.
- `catalogExternalRefs` and `catalogRelations`: explicit verified source mappings only. CardCorpus marketplace IDs, original/counterpart/reprint relationships come from pinned metadata. Indirect counterpart links (`via`) are not asserted as direct equivalence. No name/number matching creates a link. Ambiguous marketplace identities remain ambiguous.
- `catalogSources` is the published generation pointer; `catalogImports` tracks immutable plan identity, counts, cursors, change counts and state. Auxiliary batch/record tables make retries idempotent; search terms provide bounded indexed lookup.

All 16 CardCorpus catalog languages are supported, including distinct `zh-Hans`, `zh-Hant`, and `es-419`. Historical `zh` stays readable; new scanner selections preserve their printed script. A catalog reference is optional. Exact card/set/language and printing-parent consistency is checked on new acquisitions, corrections and metadata edits. A card-level link makes no claim about a particular printing. Existing TCGdex and CardCorpus provenance remains readable; manual records remain valid.

## Initial loading: mutation or native JSONL

Local initializers import Pokémon then Riftbound by default. Select one game with `pnpm catalog:init --game pokemon` or `pnpm catalog:init --game riftbound`. Native equivalents: `pnpm catalog:init:native --game pokemon` and `pnpm catalog:init:native --game riftbound`. `--game=pokemon` / `--game=riftbound` also work. The unselected game is not downloaded, planned, imported or published. Existing per-game receipts and resumability are preserved; the initializer lock still prevents concurrent initializers.

Both initializers and standalone staging/publication commands show one updating terminal progress bar with phase, percentage, throughput and estimated remaining phase time when measurable. ETA uses work observed during this invocation, excluding already completed resumed work. Discovery, plan building and native upload/indexing can be indeterminate; no whole-import ETA is fabricated. Native child CLI success logs are suppressed in progress mode; failures retain a bounded redacted diagnostic. Redirected output uses sparse plain progress lines without terminal escape codes. Already-running import processes keep their previous display until the next invocation; do not interrupt a native append merely to change its display.

The existing `pnpm catalog:init` remains the default local initializer (Pokémon, then Riftbound). Run `pnpm dev` separately. The optional `pnpm catalog:init:native` uses Convex's native JSONL import for the first published generation of each game, reusing the same pinned metadata cache. Do not run both initializers concurrently. Neither mode downloads images or changes stock, accounting or historical documents.

Native loading is **bootstrap-only per source**. Once a game has a published catalog, use the existing mutation importer for updates: its carry-forward preserves source records missing from a later snapshot. Native loading refuses to replace an already published source. Native append adds a hidden generation to the catalog entity tables and search postings, never uses `--replace` or `--replace-all`, and does not import business tables. Server-side bounded audit checks the imported counts, content digests and duplicates before reference/count validation and publication. Existing public readers use only the published generation.

For an explicitly selected production target, after deploying the new functions/schema, reuse the private target environment described below:

```sh
node --max-old-space-size=8192 --env-file=/private/catalog-target.env --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts native-stage /private/catalog/pokemon
# Inspect the reports before switching the publication pointer.
node --max-old-space-size=8192 --env-file=/private/catalog-target.env --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts native-publish /private/catalog/pokemon
```

Riftbound uses the equivalent `riftbound-native-stage FILE SHA256` and `riftbound-native-publish FILE SHA256` commands. The native CLI receives the explicit target through its child environment, not secret command-line arguments. Reports and receipt files never contain the admin key.

Keep the `native-run` directory beside the source snapshot: it records the target, attempt and completed table uploads. Successful uploads are skipped on retry; audit, validation and publication resume. **An interrupted/uncertain append is never automatically repeated**, because native `--append` is not idempotent. Convex can continue an accepted import in the background after the CLI is interrupted; stopping the local process does not cancel that server job. Inspect the error and retain the old receipt. To start a fresh hidden attempt with the standalone importer, set `CATALOG_NATIVE_RUN_DIR` to a new empty directory. Any partially loaded old generation remains unpublished; no history is deleted. Clear a stale lock only after confirming its owning process has stopped. A new attempt consumes additional storage.

Native import removes the per-record mutation upload path; it still has JSONL preparation, Convex indexing, bounded content audit and reference validation costs. No full-catalog speedup or duration is claimed until measured on the intended deployment. See [Convex data import](https://docs.convex.dev/database/import-export/import) for native import semantics.

## Metadata import and publication

Run from the repository root with Node and the installed tsx loader. Downloading is an operator import step; search never performs these calls.

```sh
node --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts snapshot /private/catalog/pokemon 28ee9506f4c291c3f219600c0231a0724744f6b3
node --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts plan /private/catalog/pokemon
```

The full commit pin is mandatory. The downloader fetches JSON metadata, LICENSE and NOTICE, with six concurrent requests; it never downloads images. It includes every catalog in the pinned index, every set's variants, marketplace files listed by the source, and referenced painting files. Each completed chunk writes an atomic checksum manifest. Repeating the same command verifies cached files and resumes missing files. Do not run two downloaders against one directory. A missing file, altered checksum, invalid schema/identity, missing image owner or failed download prevents staging. Partial download manifests cannot be loaded as complete snapshots. Card totals are reconciled against the pinned index; differing index-versus-per-set printing totals are explicit report warnings, and checklist/printing counts always use actual validated records. Source JSON is validated by the adapter and references by Convex before publication; only imported fields are retained.

`plan-report.json` records source coverage, languages, record counts, warnings, transformed plan digest and immutable version. Version includes the source pin, adapter version and transformed-plan digest; a corrected adapter at the same pin creates a new run rather than mutating an existing plan. Stable entity IDs depend on source identity/language, not display names or import date. Inspect report and source attribution before staging.

Set `CATALOG_CONVEX_URL` and `CATALOG_CONVEX_ADMIN_KEY` through a private environment file for the intended deployment. Do not put keys in command arguments, browser storage or version control. These are explicit dedicated catalog variables, not an implicit reuse of whichever application deployment is configured.

```sh
node --env-file=/private/catalog-target.env --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts stage /private/catalog/pokemon
node --env-file=/private/catalog-target.env --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts publish /private/catalog/pokemon
```

Stage carries the prior published snapshot forward in bounded transactions, applies batches of at most eight records/64 KiB, checks exact submitted record/batch totals and the SHA-256 chain over canonical batch contents, validates every reference, and recomputes counts. It leaves the run `ready` without publication. `publish` repeats/resumes the same work and atomically switches the pointer only after validation. Inspect `import-report.json` inserted/updated/unchanged/carried counts before publication. Missing source records are retained; they are not automatically deleted. Failed imports leave the old published generation usable. Concurrent publications use an optimistic base-generation check; a stale plan cannot overwrite a newer publication.

The server is the resume checkpoint. A lost CLI response can be retried: already committed batch keys/content are compared rather than inserted again. Never edit a pinned manifest to bypass integrity errors. A new source or transform needs a new plan/version. There is no destructive reset or automatic generation pruning.

This is deliberately conservative about transaction sizes. A complete catalog involves many batches and search-term writes; allow a long-running import and measure your deployment before scheduling frequent refreshes. Do not treat fixture runtimes as a full-dataset cost benchmark.

### Riftbound

Obtain the OpenRift JSON metadata response separately, retain its exact bytes and record its SHA-256. The adapter does not fetch at runtime:

```sh
node --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts riftbound-plan /private/catalog/riftbound.json SHA256
node --env-file=/private/catalog-target.env --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts riftbound-stage /private/catalog/riftbound.json SHA256
node --env-file=/private/catalog-target.env --import ./apps/api/node_modules/tsx/dist/loader.mjs apps/api/scripts/catalog/import.ts riftbound-publish /private/catalog/riftbound.json SHA256
```

Known source codes EN/FR/KR/SC/TC map to en/fr/ko/zh-Hans/zh-Hant. Unknown codes fail closed instead of being relabeled. Availability means present in the pinned response, not a promise of complete official worldwide coverage. Promo collector numbers stay distinct. Attribution: OpenRift; Riftbound assets belong to Riot Games, which does not endorse this project. Check source licensing/attribution when changing providers; no image copying is performed.

## Species and multilingual Pokémon search

The pinned/checksummed CardCorpus `pokemon.json` dictionary is imported as `catalogSpecies` in the same generation. Each species uses its stable dex number (`pokemon:species:25`) and available localized names; `zh-Hans` and `zh-Hant` remain distinct. Cards preserve explicit source `speciesIds` (including multiple species) and `englishName`. No species is guessed from a card title. The adapter2 snapshot currently contains1,025 species and178,811 explicitly linked cards; unchanged card/printing identities preserve business references.

Search resolves exact species aliases before prefixes, then conservative Latin spelling corrections (including transpositions). Multiple plausible species return up to8 choices; for example `pikchu` can mean Pikachu or Pichu. Exact Mew never becomes Mewtwo. Approximate aliases do not intercept arbitrary set titles such as Roaring Skies or Dragon Vault. Collector numbers are not fuzzily corrected; separator variants such as203-XYP are indexed explicitly. Explicit species selections retain residual number/code filters.

The dictionary query is bounded at2,049 rows (maximum2,048 supported); card reads remain indexed/paginated through a species posting per explicit species link, without copying every translation into each card. Search-only `language=all` supports all printed languages by merging bounded slices from the existing per-language indexes (at most100 ×49 postings at maximum page size48); it adds no global index to existing large tables. Its cursor binds the query, filters and published generation. Browse/detail retain actual language and selection uses each returned card's printed language. Public response `speciesMatch` explains resolved/corrected names; `suggestions` requires an explicit choice when ambiguous. Names and aliases are imported offline; no runtime metadata request occurs.

Interrupted pre-species native runs with nine-table manifests cannot be resumed as ten-table runs. Local init uses `native-run-<plan-checksum-prefix>` to isolate changed plans; old receipts/data stay retained and unpublished. Standalone commands with an old receipt require a fresh `CATALOG_NATIVE_RUN_DIR`. Never reappend an uncertain old table.

## Runtime APIs and browsing

Public Hono prefix `/api/v1/card-catalog`: `games`, `series`, `sets`, `search`, `detail`, `resolve`, `market-links`, `stock`. Search takes game/language/name/set code/set name/collector-number tokens, optional set/category, opaque cursor, and size at most 48. Japanese and Chinese are Unicode-tokenized; no upstream fallback exists. `empty`, `unavailable`, and `unsupported` remain distinct. Bounded filtering may produce an empty intermediate page with `nextCursor`; clients must offer continuation. Cursors are not durable bookmarks across publication changes.

Web `/sets` (with `/collections` retained as an alias) and mobile purchase collection browsing provide game/language, eras, release dates/logos, category filters, checklist search and variants. Public stock returns only eligible visible stock, quantity, condition, grading display and visible asking price. It excludes acquisition costs, seller/customer information, private notes and document data. Canonical stock pagination has a product-discovery phase; an empty intermediate page is valid.

Existing stock is linked manually by the user in the web stock detail screen. Search the local catalogue, explicitly select a card and optionally its printing, review the selection, then confirm. Leaving the printing unspecified creates only a card-level association. No automatic migration or bulk matching is scheduled or run. The old internal `catalogLinks:backfill` is not part of this workflow and must not be used for this rollout. Existing manual/legacy entries remain valid until the user chooses to associate them. Historical sales, receipts and document snapshots remain unchanged.

## Offer observations and future daily price analytics

See [market-capture.md](market-capture.md) for installing the explicit-click extension, issuing/revoking credentials and bounded ingestion. The extension sends only the visited page's visible offer rows and source/page/filter evidence; cookies remain in the browser. CAPTCHA/challenge pages fail explicitly. A DOM parser fixture is not proof of compatibility with the current live marketplace.

`marketProducts` records marketplace identity. `marketProductMappings` keeps unknown/verified/ambiguous mapping evidence without inventing catalog identity. `marketCaptures` retains immutable product URL/name/external ID, actor, parser version, observation/receipt timestamps, filter selections, page and coverage. `marketListings` maintains first/last seen. `marketListingObservations` retains every accepted sighting's price/currency/quantity/condition/language/shipping. Identical request retries do not duplicate observations; a new request for a changed sighting creates another immutable observation. Later receipt of an older observation cannot move last-seen backwards. Missing offers are not sales; minima and trends are not offers.

Future daily price queries can use `by_dimensions_time` over product + condition + language + currency + observedAt, with explicit `[dayStart, nextDayStart)` UTC boundaries derived from a chosen reporting timezone. Join only verified mapping evidence for card/printing aggregation. Do not combine grades, finishes, Chinese scripts, currencies or shipping assumptions silently. Unknown shipping/quantity/language remains unknown, not zero. Record page/filter coverage alongside any statistic; a sampled page minimum is not a market-wide minimum. Repeated sightings of one listing must not become independent offers in a daily count. Decide whether a day's measure uses last sighting, all sightings, or time-weighting before implementing aggregates. No daily summary table or retention deletion is introduced now.

## Measurements and verification boundaries

Hono catalog logs only operation, result status and duration milliseconds; query text and credentials are excluded. Import reports provide counts and state; capture records provide accepted offers, parser version, skipped-row/coverage and receipt lag evidence. Aggregate operational failure/latency rates from these observations only when needed. Never log scoped tokens, cookies or customer data.

Local checks:

```sh
pnpm typecheck
./apps/api/node_modules/.bin/tsc -p apps/api/scripts/catalog/tsconfig.json
pnpm test
pnpm build
```

Independent review reports and exact evolving verification are recorded in `catalog-checkpoint.md`, `catalog-import-review.md`, `catalog-client-review.md`, and `market-capture-review.md`. Unit/Convex-test checks and offline real-source transforms are distinguished from deployed acceptance. No production schema deployment/import/publication, real Cardmarket browser capture, or native-device AVIF rendering is implied by these checks. Keep old generations and raw observations until an explicit retention decision; no history is deleted by this feature.

Full source verification on 2026-12-10 is recorded in [catalog-source-verification.json](catalog-source-verification.json): 3,708,664 normalized Pokémon records and 8,680,150 indexed term postings. This is a substantial one-time import; run the importer close to the Convex VPS to avoid per-batch network latency, allow sufficient memory (the full offline plan was checked with `node --max-old-space-size=8192`), and retain its reports. These are offline transformation/index counts, not a measured deployed import duration or storage bill.
