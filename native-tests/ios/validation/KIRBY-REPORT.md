# iOS validation completed

All six numerical parity tests PASS with official ONNX Runtime 1.32.0 on iPhone 18 Pro / iOS 27.2 Simulator. Eight output tensors were checked. The actual Expo bridge and shared inference source compile to arm64 iOS Simulator object files against ExpoModulesCore 58.1.0. No application checkout edits, commits, pushes or deployment.

## Environment and inputs

- Xcode 27.2 (27B52), Swift 6.4.2 (swiftlang-6.4.2.1.9), CocoaPods 1.17.0, xcodeproj 1.28.1.
- Simulator host local; device 0726519C-BF85-46F7-AC1E-13D733FAE6E5; iPhone 18 Pro, iOS 27.2. Opened through device_list/device_open and visually inspected with device_screenshot. Tests ran through xcodebuild; no direct simulator UI commands used.
- Original transfer verified: 211195414 bytes, SHA256 ddfb30825783599857fbb8cddedd6148f73098143e463843bfb756993591c072.
- Shared Swift runner retains original file-sandbox validation, tensor size checks, lock, ORT execution and output serialization. Inputs are supplied Python-preprocessed real-photo fixtures, little-endian float32.

## Trusted runtime source and dependency repair

CocoaPods does not publish onnxruntime-objc 1.32.0. The fallback 1.30.0 pod archive host has a TLS hostname mismatch. No TLS verification was disabled and no third-party binary mirror was used.

The working official source is Microsoft's NuGet package:
https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.32.0/microsoft.ml.onnxruntime.1.32.0.nupkg

Extracted member: runtimes/ios/native/onnxruntime.xcframework.zip, 63842678 bytes.
SHA256: 339162cb352a4220321548b8387bc753e1b845633106c8c9cb9791ef2668b65e.
Downloaded with verified HTTPS and HTTP byte ranges; ZIP uncompressed size and CRC were checked. Matching Objective-C bindings and license came from https://raw.githubusercontent.com/microsoft/onnxruntime/v1.32.0/ . Source/binary hashes are in vendor-sha256.json; Microsoft's and CardCorpus's notices are included.

Local podspecs supply onnxruntime-c and onnxruntime-objc 1.32.0. The local C pod exports the official framework headers and links c++, z, sqlite3, Foundation, CoreML, Accelerate, UIKit, Network, Security and SystemConfiguration. The harness uses static frameworks to expose the Swift module. This repairs the dependency route without changing the model/runtime version.

## Source changes for parent

Apply ios-source.patch against the transferred source, or copy its exact file contents from extracted/apps/mobile/modules/cardcorpus-runtime/ios/:

- CardCorpusRuntimeModule.swift: Expo AsyncFunction delegates to shared runner.
- CardCorpusTensorRunner.swift: extracted inference implementation, explicit Foundation import. This exact file was compiled by both the XCTest harness and Expo bridge compile.
- CardCorpusRuntime.podspec: original 1.32.0 dependency retained; no final diff. To install, supply the two local pod overrides from harness/Podfile, pointing at prepared vendor paths. A plain public-pod install of 1.32.0 remains unavailable.

No Android source changes. The implementation itself needed no Swift/ORT API correction; dependency packaging was the compile blocker. The parent still needs to integrate the local pod overrides into its app build. Full app linking and a JS invocation of the Expo bridge were not tested.

## Validation and results

XCTest reports 6 tests, 0 failures. Cases: corner reader, detector, language classifier, matcher, number reader, picker. Checks match output name sets, shapes and element counts, require finite actual/reference values, and enforce cosine > 0.9999 OR maxAbsError < 1e-5. All eight outputs pass cosine. Detector out1 has maxAbsError 1.055002212524414e-5 and passes the specified cosine alternative. Exact metrics: results/metrics.json.

Evidence:
- results/Parity-final.xcresult — native Xcode test result.
- results/test-summary.json — xcresulttool summary.
- results/xcodebuild-final.log — successful build/test log and all metrics.
- results/bridge-build-3.log — empty success log, compiler exit 0.
- results/bridge-command.txt — exact Swift compiler arguments.
- results/CardCorpusRuntimeModule.o and CardCorpusTensorRunner.o, CardCorpusRuntime.swiftmodule — compiled outputs.

Build iterations exposed missing local pod header exports, missing Swift module map and missing binary system libraries; these were corrected in the packaged local pod setup. First inference run passed five cases; detector test cleanup prematurely removed the folder containing its later outputs. Cleanup was moved after all comparisons. Final full suite passed. No product inference workaround was introduced.

## Reproduction

Extract this return archive and copy the original transfer's output/cardcorpus-native into extracted/output/cardcorpus-native. Models/fixtures are not duplicated in this return archive. Then:

```sh
python3 prepare.py
cd harness
# Use the Ruby environment that provides xcodeproj; on this machine:
GEM_HOME=/opt/homebrew/Cellar/cocoapods/1.17.0_1/libexec ruby create.rb
pod install
xcodebuild test -workspace Parity.xcworkspace -scheme ParityTests \
  -destination 'platform=iOS Simulator,id=0726519C-BF85-46F7-AC1E-13D733FAE6E5' \
  -derivedDataPath DerivedData -resultBundlePath Parity.xcresult CODE_SIGNING_ALLOWED=NO
```

Change destination to an available simulator on another Mac. prepare.py verifies the framework hash, extracts it and copies the simulator headers for CocoaPods. The source-fetch and bridge-compile scripts are retained as audit evidence; their original validation paths are machine-specific. Bridge compile was `python3 /private/tmp/cardcorpus-ios-validation/compile_bridge.py`; exact resulting command is included.

This validates tensor execution and numerical parity only. Scanner orchestration, index and verifier are still missing; preprocessing is still Python. No full-recognition, physical-device performance, or shipping-app claim is made.
