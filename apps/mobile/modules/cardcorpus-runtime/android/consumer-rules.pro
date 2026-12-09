# ONNX Runtime JNI looks up Java classes, constructors and fields by name.
# Preserve the Java/native ABI in minified production builds, not just probes.
-keep class ai.onnxruntime.** { *; }
