# Local photo recognition

`recognizePhoto({photoUri, packRootUri, languages, signal})` is the app entry point.
The pack must be installed and verified before invocation. It does not download assets.
A single operation is admitted at a time; cancellation takes effect between native
operations, and intermediate images/tensors are removed in `finally`.

The shared TypeScript engine runs detection and polygon containment, four
perspective/orientation hypotheses with the trained orientation head, masked
embedding retrieval, full-resolution crops, CTC number and corner readers,
constrained number likelihoods, print-picker gallery scoring, language
classification, evidence fusion, and local reference verification. The six neural
networks execute in ONNX Runtime on Android and iOS. Both embedding indexes are
streamed natively in bounded chunks rather than loaded into the JavaScript heap.
Metadata is split into 1024-row JSON files; a four-shard LRU loads only returned
neighbours. A compact per-row language byte map builds the retrieval mask. This
avoids loading the 100 MB catalogue as one string on Android. Picker metadata
and model heads still need device memory measurement.

## Warm start

`warmRecognizer` (called shortly after sign-in, on return to the foreground and when
the scanner gains focus) reads the pack metadata, writes the language mask, creates
and runs every network session once with zero tensors and faults both embedding
indexes into the page cache. Native work runs on a dedicated serial queue, never
Expo's shared one. The index is memory-mapped once and the four orientation
queries of a card are scored in a single pass (Accelerate `vDSP_mmul` on iOS,
four threads on Android). A scan decodes its photo once; the decoded image is
released when the scan ends. Memory warnings release sessions, mappings and
images; the next warm-up or scan reloads them. After a full hash verification on
the device, later launches only recheck pack file sizes.

A reference photograph missing from the installed pack yields an explicit
incomplete verification result. A candidate is never added automatically.
Simplified and traditional Chinese retain distinct printed-language identities.
The language classifier runs independently of the selected retrieval languages;
confident contradictory language evidence remains available for the UI to reject
an unsupported physical card. A classifier has 12 classes even though the
catalogue has 16 languages; an uncertain language is not asserted as certain.

## Differences from the pinned Python implementation

This is a mobile implementation, **not a claim of full PennySleeve parity**.
The native image paths use platform image resampling instead of OpenCV's exact
bicubic/antialias kernels. Camera decoding is bounded to a maximum 4096-pixel
side (Android power-of-two decoding can reduce it further). Corners in the result
refer to this decoded image. The verifier uses portable upright-gradient
features and RANSAC, not OpenCV SIFT/MAGSAC. It rejects insufficient alignment
instead of claiming verification. Expanded-photo second-pass realignment,
upstream `rules_out`/`verifier_yields`, OCR fallback, edition stamp and e-Reader
finish detection are not implemented. Those finish attributes must be selected
by the operator. Photos with more than 24 confident cards are rejected explicitly.

`verification: complete` only means all *submitted sibling references* were
available and aligned by this verifier; it does not promise a correct edition,
autonomous stock identity, calibrated confidence, or tested mobile performance.
All candidate confirmations remain explicit, and the engine reports `unsure`
(or `back`) until phone-level confidence calibration. Available local reference
images are also used for candidate thumbnails without network access.

## Validation

Pure math tests are in `apps/mobile/tests/recognitionCore.test.ts`. iOS geometry
checks in `native-tests/ios/PhotoGeometryTests.swift` test orientation, non-flipped
pixels and an identity warp. The full desktop orchestration harness is:

```sh
PYTHON=/path/to/scanner/venv/bin/python \
node --import ./apps/api/node_modules/tsx/dist/loader.mjs \
 scripts/recognition/validate_photo_engine.mts \
 /path/to/installed-pack /path/to/photo.jpg /path/to/results.json \
 en,fr,de,es,it,pt,ja,ko,zh-Hans,zh-Hant,th,id
```

This runs the production engine with CPU ONNX and a Pillow/OpenCV image adapter.
It validates the shared orchestration, not native image processing parity or
phone latency. Complete app builds, native bridge/photo checks and physical
Android/iPhone camera, accuracy, thermal and memory evaluation are separate gates.
