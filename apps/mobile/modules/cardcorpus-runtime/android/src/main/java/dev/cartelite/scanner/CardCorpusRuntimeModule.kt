package dev.cartelite.scanner

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

class CardCorpusRuntimeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CardCorpusRuntime")
    AsyncFunction("configureExecution") { mode: String -> TensorRunner.configureExecution(mode) }
    AsyncFunction("getExecutionDiagnostics") { TensorRunner.getExecutionDiagnostics() }
    AsyncFunction("prepareImageTensor") { path: String, options: Map<String, Any?> ->
      val context = appContext.reactContext ?: error("No application context")
      PhotoGeometry.prepare(PhotoGeometry.local(path, listOf(context.filesDir, context.cacheDir)), options, context.cacheDir)
    }
    AsyncFunction("warpImage") { path: String, corners: List<List<Double>>, width: Int, height: Int ->
      val context = appContext.reactContext ?: error("No application context")
      PhotoGeometry.warp(PhotoGeometry.local(path, listOf(context.filesDir, context.cacheDir)), corners, width, height, context.cacheDir)
    }
    AsyncFunction("searchIndex") { path: String, feature: List<Double>, mask: String, top: Int ->
      val context = appContext.reactContext ?: error("No application context")
      val roots = listOf(context.filesDir, context.cacheDir)
      IndexSearch.search(PhotoGeometry.local(path, roots), feature, PhotoGeometry.local(mask, roots), top)
    }
    AsyncFunction("runTensor") { modelPath: String, inputPath: String, shape: List<Long>, inputName: String ->
      val context = appContext.reactContext ?: error("No application context")
      fun localFile(path: String): File {
        return PhotoGeometry.local(path, listOf(context.filesDir, context.cacheDir))
      }
      val model = localFile(modelPath)
      val input = localFile(inputPath)
      val outputs = TensorRunner.run(model, input, shape.toLongArray(), inputName)
      val folder = File(context.cacheDir, "cardcorpus-tensors/${UUID.randomUUID()}")
      check(folder.mkdirs())
      try {
        outputs.mapIndexed { index, output ->
          val file = File(folder, "$index.f32")
          TensorRunner.write(file, output.values)
          mapOf("name" to output.name, "shape" to output.shape.toList(), "uri" to file.toURI().toString())
        }
      } catch (failure: Throwable) { folder.deleteRecursively(); throw failure }
    }
  }
}
