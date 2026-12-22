# Android execution modes

The existing four-argument `runTensor` API is unchanged. Before recognition,
`configureExecution('cpu' | 'accelerated' | 'auto')` selects the engine policy.
CPU is the shipping default. `accelerated` and `auto` both **prefer NNAPI and
allow ONNX Runtime CPU fallback**; auto is not a measured fastest-device selector.
An explicit mode change closes cached sessions.

The ORT 1.32 Android Java package provides `addNnapi(EnumSet<NNAPIFlags>)`.
We register `CPU_DISABLED`, without relaxed FP16. Android API levels below 29
use ORT CPU directly because Android ignores that NNAPI flag there. Models can
still run unsupported nodes with ORT CPU kernels. A provider initialization or
execution failure retries CPU; the resulting diagnostics retain the reason.

Sources: [ORT NNAPI provider and CPU_DISABLED behavior](https://onnxruntime.ai/docs/execution-providers/NNAPI-ExecutionProvider.html),
[ORT Java SessionOptions API](https://onnxruntime.ai/docs/api/java/ai/onnxruntime/OrtSession.SessionOptions.html).
The implementation was also checked against the actual 1.32.0 `classes.jar` APIs.

## Reuse and bounded memory

A shape-specific LRU retains at most eight sessions and at most 512 MiB of **source
model bytes**, so the six networks of a photo scan stay resident instead of being
recreated for every card. `warmModel` creates a session and runs one zero tensor
ahead of the first scan; trim-memory callbacks release sessions, the mapped index
and decoded photos. CPU sessions are no longer profiled; provider profiling only
runs when NNAPI was requested. This is not a bound on total native memory: optimizer buffers,
compiled drivers, tensors and allocator arenas also consume memory. A single
model larger than the budget runs uncached. Keys include canonical path, model
size/mtime, input shape/name and mode. Cache replacement closes native sessions.
The exported symbolic dimensions (`batch`, detector `height`/`width`) are fixed
for each session, on both CPU and NNAPI comparison paths.

## Diagnostics are evidence, not a GPU badge

`getExecutionDiagnostics()` returns the policy, compiled providers and per-model
load/run times, cache reuse, actual observed provider events, and fallback reason.
The first inference of each session is profiled, then profiling is stopped and its
file deleted. Kernel provider evidence remains available for subsequent warm runs.

`acceleratedProviderObserved` means the profile contains NNAPI kernel execution.
`effectiveProvider` distinguishes CPU, NNAPI, mixed graphs, and unknown profiling
results. `hardwareAccelerationObserved` remains false and `hardwarePlacement`
is `unverified`: this API does not expose the selected NNAPI device/driver type.
In particular, the Android emulator runs sample NNAPI drivers even with
CPU_DISABLED. Successful registration or NNAPI events do not prove physical GPU
or NPU execution. Physical-device speed and power must be measured separately.

## Validation

`ExecutionProviderTest` runs all six supplied real-photo tensors in CPU and
requested-NNAPI modes, cold and warm; checks shape, finite outputs and numerical
parity, warm session reuse, invalid configuration, model replacement invalidation,
and cleanup after failed model/provider creation. The test APK includes only
models and parity fixtures, not the catalogue packs.

```sh
ANDROID_HOME=/path/to/android-sdk apps/mobile/android/gradlew \
 -p native-tests/android connectedDebugAndroidTest \
 -Pandroid.testInstrumentationRunnerArguments.class=dev.cartelite.scanner.ExecutionProviderTest
```

The first inference includes profiling overhead, whereas the second is a warm
run. This small-sample development benchmark is not an end-to-end scanner latency
or a physical-phone performance claim. The generated `execution-provider-parity`
report records the device and each observed provider, so CPU fallback is never
reported as confirmed hardware acceleration.

### Low-memory physical devices

The all-model benchmark retains CPU and NNAPI comparison outputs and can be
terminated by Android's low-memory killer. The Samsung SM-A505FN run demonstrated
such a SIGKILL, so bounded validation uses **one model and one mode per fresh
instrumentation process**. `singleModelSingleMode` writes durable checkpoints
before each inference and compares outputs against the desktop golden files in
small chunks, retaining only one inference output list. This separates a
provider/driver compilation failure from a numerical mismatch and preserves
partial evidence if Android terminates the process.

```sh
adb -s SERIAL shell am instrument -w \
 -e class dev.cartelite.scanner.ExecutionProviderTest#singleModelSingleMode \
 -e fixture corner-reader -e executionMode cpu \
 dev.cartelite.scanner.probe.test/androidx.test.runner.AndroidJUnitRunner
adb -s SERIAL exec-out run-as dev.cartelite.scanner.probe \
 cat files/execution-corner-reader-cpu.json
```

Fixture prefixes are `corner-reader`, `detector`, `language-classifier`,
`matcher`, `number-reader`, `picker`. Repeat each process with `executionMode`
`accelerated`. A report's `status: running` with a last-started stage is an
interrupted test, never a successful benchmark. Cold/warm values are single
samples, and reader fixtures have batch 3 rather than production batches 90/180.
A six-model photo pipeline repeatedly changes models, so warm per-model results
alone do not justify enabling acceleration by default.

### Empirical Samsung detector guard

On SM-A505FN / Android 10 (SDK 29), the supplied detector
`detector-a6d67bdfd6ce774f-v1.onnx` at 1280x960 was terminated with SIGKILL even in
an isolated NNAPI process before its first output returned. The earlier full-suite
failure also logged Android's low-memory killer. This is evidence of an unsafe
execution path, not proof of a specific driver bug or a Java memory leak.
`AndroidExecutionPolicy` therefore selects CPU **before creating NNAPI** for that
exact model/device/OS and equal-or-larger canvas area, including both orientations.
Diagnostics explain the empirical reason. It does not retry the known failing
NNAPI path. CPU detector parity passed, and a requested-accelerated run with the
guard also passed cold/warm parity (`OK (1 test)`). Its JSON report was recovered
after USB reconnection and confirms CPU provider execution with the guard reason.

The consolidated physical report is
`output/cardcorpus-native/android-physical-execution-provider-parity.json`.
All six models passed CPU parity. Corner-reader, number-reader, language-classifier,
matcher and picker passed requested-NNAPI parity; the detector NNAPI path is guarded
as described above. The initial partial report remains as historical evidence.
CPU remains the default: reader warm-time improvements did not offset multi-second
NNAPI compilation, and the language classifier, matcher and picker were substantially
slower through NNAPI on this phone. Each timing is one sample; the user's pack
download may have been active during resumed tests, so these are not controlled
performance medians or end-to-end scanner latency measurements.

### Android input and index update (2026-12-09)

Tensor inputs now read directly into the ONNX direct buffer, removing a second
heap allocation of the full tensor. Shape limits, output checking, two-session /
128 MiB source-model cache limits and the NNAPI safety guard remain unchanged.
Diagnostics additionally separate inputReadMs, sessionLookupMs, profileMs and
totalMs. lastRunMs includes output extraction and finite checking; totalMs ends
before diagnostic retention and uncached-session cleanup, not at the JS boundary.

Exact index search reads/validates mask blocks first and skips vector I/O for
fully excluded blocks. It retains bounded buffers, scoring and tie order. Partial
blocks still read all their vectors. Cancellation remains at the existing JS stage
boundaries; no new native interruption mechanism is claimed.

See output/cardcorpus-native/android-optimization-report.json for same-phone
before/after CPU fixture measurements, parity, build and installation status.
These are not full-photo latency measurements. No hardware provider change was
made and no GPU/NPU placement is claimed.
