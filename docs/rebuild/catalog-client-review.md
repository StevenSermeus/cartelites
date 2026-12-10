# Independent catalog client and linkage review

Review scope: new web/mobile catalog clients and browsing, acquisition transport, scanner marketplace resolution, Hono catalog contract, and root-owned product-link consistency calls. Reviewed by `/root/catalog_backend`, independently of the client implementer. The reviewer implemented the underlying catalog backend and stock/backfill wrappers; those components require a different reviewer for an independent implementation audit.

## Findings sent to root

1. **P1 — Empty intermediate search pages strand acquisition search.** The initial web `PurchaseCardsStep.tsx` and mobile `PurchaseCards.tsx` rendered their pagination controls only when the current result array was nonempty. Backend intersection search intentionally scans bounded candidates and may return `items: [], nextCursor: ...`. A combined query whose matching result lies later in the candidate index could never reach it. Render continuation whenever the current response has a cursor, and retain previous-page navigation on empty later pages. Root began fixing both guards during this review; add regression verification for the empty-intermediate case.

2. **P1 — Scanner language conversion collapsed new Chinese stock records.** Initially `scannerLanguages.ts` mapped both Chinese scripts into business language `zh`. Scanner confirmation feeds that value directly into purchase and consignment drafts. This loses the distinction needed for stock filtering and deliberately conservative backfill. Retain `zh` compatibility for existing records, but emit exact `zh-Hans`/`zh-Hant` for new selections. Root changed this during review. At the verification checkpoint, mobile draft types and old scanner expectations had not caught up: mobile typecheck and three scanner tests failed (details below).

3. **P1 — Purchase corrections bypass catalog link consistency checks.** Both legacy and canonical `purchaseEditing.ts` inherit or accept `catalogueReference`, then call only `productCatalogue`. That validates shape/language but not the existence of the selected card/printing or their relationship. A correction can introduce a nonexistent card or a printing belonging to another card despite checks on new acquisitions. Call `assertCatalogLink` after resolving the inherited reference, and test a forged reference through actual correction mutations. Keep historical snapshots unchanged.

4. **P2 — Imported marketplace mappings lose explicit reverse-holo semantics.** The source variant mapping can include `cardmarket.reverseHolo`; the initial importer/schema/query persisted and returned only product ID and scope. The previous scanner resolver retained the flag; `CardmarketButton` uses it for the specific reverse-holo warning. Preserve the explicit flag through ingestion and local lookup. Correction to an early review message: the button does **not** currently apply a reverse-holo URL filter, and HEAD did not either; the demonstrated regression is loss of the specific warning/metadata, not removal of an existing filter.

5. **P2 — Linked Riftbound edits incorrectly default omitted game to Pokémon.** Both `inventory:updateProduct` implementations validate using optional update `tcg`, while the subsequent write preserves existing `tcg` when omitted. `assertCatalogLink` defaults missing `tcg` to Pokémon, rejecting otherwise-valid partial edits of a linked Riftbound item. Pass `args.tcg ?? stored.tcg` consistently to validation.

6. **P2 — Remaining four-language DTOs/selectors conflict with the expanded catalog.** At the verification checkpoint, `apiRepository.ts` PurchaseDraft and ConsignmentScreen Draft still allowed only four languages. Mobile InventoryManager/PurchaseEditor and web PurchaseCorrectionEditor also retained four-language selectors. Preserve all supported language values in draft types and editing controls, including current existing values; do not hide the mismatch with casts. Root was updating these after the scanner change.

## Verified strengths and limits

- New catalog transports call only the configured Hono `/card-catalog` routes. Repository search found no remaining web/mobile call sites of the old TCGdex search adapter. Legacy helper exports and an operator demo script remain, but are not the new runtime search path.
- Scanner Cardmarket resolution now calls the configured local API, with exact printed language/variant and no upstream metadata fallback. Recognition pack delivery is separate existing infrastructure.
- Hono validates bounded page sizes/queries and differentiates invalid requests from unavailable service; database empty/unsupported responses are preserved. Public routes are mounted without requiring a staff session.
- Browsing and stock components expose next-cursor navigation independently of row count. The acquisition search guards were the exceptions described above.
- New acquisition choices currently link **cards**, not selected printings. This is safe optional linkage: do not claim that a default image proves a particular finish or that acquisition printing selection is implemented. Mobile browsing displays printings and permits stock filtering, but its add action applies at card level.
- Web uses native image elements; mobile uses React Native Image. Both have visible error placeholders. Fixture tests verify imported URL-template/image-ID handling. This is **not** real-browser or device AVIF decoding verification. Root was adding non-Pokémon image support during review; the reviewed initial helper accepted only AVIF and therefore rendered Riftbound WebP references as placeholders.
- Stock rendering consumes explicit public DTO fields, not private records. The existing stock tests check private notes/cost exclusion and hidden prices. Since this reviewer implemented the wrappers, those tests are corroborating evidence, not an independent security approval of that implementation.

## Exact verification checkpoint

Executed:

```sh
node --import ./apps/api/node_modules/tsx/dist/loader.mjs --test apps/web/tests/localCatalog.test.ts apps/api/tests/cardCatalog.test.ts apps/mobile/tests/cardmarketLink.test.ts apps/mobile/tests/scanSelection.test.ts packages/domain/tests/scannerLanguages.test.ts packages/domain/tests/cardCatalogue.test.ts convex/tests/catalogLinks.test.ts
pnpm --filter @tcg-marge/web typecheck && pnpm --filter @tcg-marge/mobile typecheck
```

Result at that checkpoint: **21 tests, 18 passed, 3 failed**. Failures were scanSelection tests expecting Chinese to become `zh`, Korean to be rejected, and explicit Korean confirmation to remain unsupported; these expectations conflict with root's in-progress all-language fix. Web typecheck passed. Mobile typecheck failed on PurchaseCards and ConsignmentScreen because scanner BusinessLanguage had expanded while draft types had not.

No browser/native-device test, deployment, live catalog import, or historical document mutation was performed for this review. Root must repair the findings and rerun affected checks; this checkpoint is not final acceptance.

## Final affected-scope recheck — 2026-12-10

Root requested a fresh recheck after repairs. All six findings above are resolved in the inspected implementation:

- Both acquisition search screens retain pagination on empty intermediate/later pages.
- Scanner confirmation emits exact supported languages, including distinct Chinese scripts; draft types and manual/edit selectors use the expanded shared language definitions.
- Both purchase-correction mutations call `assertCatalogLink` after inheriting the existing reference. The legacy correction regression proves forged links fail atomically without changing the existing stock record.
- Explicit reverse-holo metadata now survives source adapter → external-reference schema → local marketplace-link response, with a regression assertion. A contradictory printing/card combination is rejected.
- Both inventory update paths validate the effective stored game when the optional update field is omitted.
- Product-link validation additionally rejects unrecognized/unpublished catalog versions while permitting recorded published versions and validating current stable card/printing identity.

The browsing client forwards category filters to the indexed backend and clears stale navigation filters. Separate card/printing counts remain visible. The image helper now recognizes the exact imported OpenRift WebP template alongside CardCorpus AVIF templates; missing or failed images retain placeholders.

Fresh commands:

```sh
node --import ./apps/api/node_modules/tsx/dist/loader.mjs --test apps/web/tests/localCatalog.test.ts apps/api/tests/cardCatalog.test.ts apps/api/tests/catalogImport.test.ts apps/mobile/tests/cardmarketLink.test.ts apps/mobile/tests/scanSelection.test.ts convex/tests/catalogLinks.test.ts convex/tests/purchaseEditing.test.ts convex/tests/scannerCatalogue.test.ts convex/rebuild/tests/scannerCatalogue.test.ts apps/web/tests/purchaseCorrection.test.ts packages/domain/tests/cardcorpusCatalogue.test.ts
pnpm --filter @tcg-marge/web typecheck && pnpm --filter @tcg-marge/mobile typecheck && pnpm --filter @tcg-marge/backend typecheck && pnpm --filter @tcg-marge/canonical-backend typecheck
```

Result: **54 tests passed, zero failures or skips**; all four typechecks passed. The test log is `/tmp/catalog-client-recheck-tests.log` (ephemeral local evidence).

**Affected-scope acceptance:** no remaining blocker found in these six fixes or the inspected client/Hono/product-link integration. This is code and local fixture acceptance only. It does not assert live deployed catalog coverage, browser/native AVIF decoding, or production availability. Acquisition selection remains intentionally card-level unless a separate exact printing reference is supplied; this review does not certify a printing-selection UI. Independent backend/import/security review remains separate because this reviewer authored portions of that implementation.
