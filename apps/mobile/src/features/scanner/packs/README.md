# Scanner packs

`scannerPacks` in `expo.ts` stores packs in the application's documents directory.
The scanner uses `withActive()` to hold a release for the entire asynchronous
recognition operation. Installations and rollbacks are serialized; a scan can
continue using its immutable release while an update is installed.

A configured HTTPS URL points directly to `manifest.json`. For local development,
a `file://` manifest works too, provided the whole directory is available inside
the app's accessible storage. Asset paths resolve relative to the manifest. No
production hosting URL is invented or enabled by default.

The manifest declares an exact engine/index version, catalogue version, supported
printed languages, reference completeness, and SHA-256/byte size for every file.
Downloads go into staging, native file digests verify their bytes without loading
the entire model into JavaScript memory, and an immutable activation record is
renamed into place only after all assets pass. An interrupted update leaves the
previous activation unchanged. Failed staging directories and unused releases
are removed on the next serialized operation. The active release, previous
release, and releases held by a running scan are retained.

Rollback verifies the previous release before activation. At the first scan in
each process, the active release is also reverified. Checksums detect corruption;
they are not a publisher signature. Authenticity depends on the configured HTTPS
source. The installer does not fetch files during recognition.

## Building an immutable release

Run `scripts/recognition/build_mobile_pack.py` with the research virtualenv
(numpy, safetensors, Pillow):

```sh
python scripts/recognition/build_mobile_pack.py \
  --weights /path/to/verified/upstream/weights \
  --models output/cardcorpus-native/models \
  --references /path/to/picture-cache \
  --output output/cardcorpus-native/my-pack \
  --id my-pack
```

The builder verifies upstream SHA256SUMS and the converted models' checksum
manifest. It exports little-endian float32 indexes, ordered row metadata,
source-exact picture-group stand-ins for view-only pictures, reader vocabularies, orientation
heads, pipeline configuration, and supplier notices. Reference files named by
picture handle (or `s1_960_<handle>.avif` cache names) are decoded into PNG for
consistent platform support. All sixteen languages are preserved unless the
builder's explicit `--languages` option is used.

Missing reference images remain listed in `missing-references.json` and set
`referencesComplete: false`; use `--require-references` to reject such a release.
This flag cannot substitute for the runtime reporting incomplete verification on
an individual card. No references are downloaded implicitly by the builder.

`runtime.json` is the native recognition contract. It maps model and reader names
to relative asset paths, exposes exact model input names, references the index
files, and maps available reference picture handles/print
identities to local PNGs. A printless view stands for the supplier's first printed metadata row in its
picture group; the original view handle is retained as `sourceHandle`. This
resolution happens before language filtering, exactly as in the source scanner.

Index format version `2` stores row metadata in 1,024-row JSON shards and a
one-byte-per-row language-code file. The runtime can mask languages before
retrieval without decoding the entire catalogue; only candidate shards need to
be loaded. `runtime.index.languages` maps codes to BCP47 printed languages, and
255 denotes an unknown language. The engine rejects older monolithic index packs
to avoid their excessive peak memory on phones.

## Validation

```sh
node --import ./apps/api/node_modules/tsx/dist/loader.mjs --test apps/mobile/tests/scannerPacks.test.ts
python scripts/recognition/test_build_mobile_pack.py
```

Tests cover corrupted updates, interruptions before activation, persistence across
restart, rollback integrity, incompatible/traversal manifests, free space,
concurrent installs, preservation of a release held by inference, filtered row/
vector alignment across shard boundaries, compact language masks, picture-group stand-in identity and language filtering, and missing reference rejection.

The generated all-language development pack `output/cardcorpus-native/pack-v4`
contains 256,216 matching rows and 67,428 picker rows. Its 1,143,431,413 bytes
include 114 cached reference files converted to PNG; 214,066 print references
remain unavailable. This is a development artifact, not a fully verified offline
catalogue. The float32 indexes and JSON catalogue still require device memory and
speed measurements; the builder does not claim production readiness.

## Publishing and delivering updates from R2

Scanner releases use a separate bucket from private business attachments. The
publisher refuses an absent `SCANNER_R2_BUCKET` or a bucket matching `R2_BUCKET`.
`SCANNER_R2_ENDPOINT`, `SCANNER_R2_ACCESS_KEY_ID` and
`SCANNER_R2_SECRET_ACCESS_KEY` can override the existing account configuration;
no credentials are included in mobile configuration or pack files.

From the repository root, with the real environment file kept on its existing
machine and scanner bucket/public domain configured in that environment:

```sh
node --env-file=/secure/production.env \
  --import ./apps/api/node_modules/tsx/dist/loader.mjs \
  apps/api/scripts/publish-scanner-pack.ts output/cardcorpus-native/pack-v4
```

Set `SCANNER_PACK_PUBLIC_BASE_URL` to the separate bucket's public HTTPS domain.
Objects are created once under `scanner/packs/<release-id>/` using conditional
writes. Every asset, including the immutable manifest, is streamed back through
the public domain and checked for SHA-256 and length before the publisher changes
`scanner/packs/latest.json`. An existing version with different bytes is refused.
The mutable pointer is updated using its previous ETag, so concurrent publishers
cannot silently overwrite each other's activation.

Versioned assets have a one-year immutable cache policy. The latest pointer has
`Cache-Control: no-store`; it contains the release ID, manifest SHA-256 and public
immutable manifest URL. Configure mobile `EXPO_PUBLIC_SCANNER_PACK_UPDATE_URL`
with the public `.../scanner/packs/latest.json` URL. Future data/model releases
compatible with this engine need only run the publisher; no app rebuild is needed.
A change to the native engine or index format still requires a compatible app.

The authenticated API endpoint `GET /api/v1/scanner/packs/latest` is also
available. With `SCANNER_PACK_PUBLIC_BASE_URL`, it returns public asset URLs;
otherwise it uses the separately configured scanner R2 bucket and returns
object-specific signed read URLs valid for two hours. The mobile installer checks
the published manifest hash and every asset hash. Its API session token is never
forwarded to R2. API responses use `private, no-store` and explicit not-configured,
not-published and unavailable errors.

The implementation follows Cloudflare's documented [conditional writes](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)
and [presigned URL](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
semantics. No bucket policy is changed by the publisher itself.
