# Mobile acceleration validation

The native bridge exposes `configureExecution('cpu' | 'accelerated' | 'auto')`
and `getExecutionDiagnostics()`. Provider selection is separate from the pack
format: the same float32 models and fixtures are used for each comparison.
Do not enable a hardware backend by default solely because session creation works.

## Comparison procedure

1. Run each of the six models against the existing reference fixtures on CPU.
2. Repeat in accelerated mode. Check output names, shapes, finite values and
   numerical agreement, including the detector and the readers' multiple outputs.
3. Record session creation separately from inference. Repeat inference with the
   same model and shape to measure the benefit of session reuse.
4. Inspect the provider that actually executed operators. Registering NNAPI or
   Core ML alone is not proof of hardware execution. Core ML may itself choose
   CPU, GPU or Neural Engine; report unknown placement as unknown.
5. Run the photo pipeline on the same input in both modes and compare candidate
   identities, ranking, language decision and verification result. A fast model
   does not establish a faster complete scan.
6. Exercise unavailable-provider and failing-provider paths. CPU fallback must
   remain usable; include fallback reasons in diagnostics rather than labelling
   these measurements as accelerated.

Use the same device, input and pack for timing comparisons. Emulator/simulator
measurements validate functionality and fallback; they do not establish physical
phone GPU/NPU performance. Keep CPU as the default until the selected backend's
accuracy and performance have been validated on the target device/model path.

## Full photo development probe

`apps/mobile/native-validation.tsx` is a development-only entry point. Its input
folder is `Documents/scanner-validation` with `photo.png`, the initial `pack/`,
and optional `execution.json`:

```json
{"mode":"accelerated"}
```

Absent configuration selects CPU. `result.json` includes native execution
diagnostics and end-to-end timing; `error.json` retains diagnostics on failure.
Run CPU and accelerated cases separately and preserve each report. Restore
`apps/mobile/package.json` entry point to `index.ts` before building the app for
the user. Never ship this probe as the normal entry point.

Official provider configuration references:
- https://onnxruntime.ai/docs/execution-providers/CoreML-ExecutionProvider.html
- https://onnxruntime.ai/docs/execution-providers/NNAPI-ExecutionProvider
