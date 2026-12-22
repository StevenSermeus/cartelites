package dev.cartelite.scanner

import android.content.ComponentCallbacks2
import android.content.res.Configuration
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

class CardCorpusRuntimeModule : Module() {
  // Warm-up and scans take seconds; Expo's shared async queue would stall every other module meanwhile.
  private val worker = Executors.newSingleThreadExecutor { task -> Thread(task, "cardcorpus-runtime").apply { isDaemon = true } }
  private val trim = object : ComponentCallbacks2 {
    override fun onTrimMemory(level: Int) {
      if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) worker.execute { releaseAll() }
    }
    override fun onConfigurationChanged(newConfig: Configuration) {}
    @Deprecated("Deprecated in Java") override fun onLowMemory() { worker.execute { releaseAll() } }
  }
  private fun releaseAll() {
    TensorRunner.releaseMemory(); IndexSearch.releaseMemory(); PhotoGeometry.releaseMemory(); RowReader.releaseMemory()
  }
  private fun roots(): List<File> {
    val context = appContext.reactContext ?: error("No application context")
    return listOf(context.filesDir, context.cacheDir)
  }
  private fun cacheDir(): File = appContext.reactContext?.cacheDir ?: error("No application context")
  private fun local(path: String) = PhotoGeometry.local(path, roots())
  private fun background(promise: Promise, work: () -> Any?) {
    worker.execute {
      try { promise.resolve(work()) }
      catch (failure: Throwable) { promise.reject("ERR_CARDCORPUS", failure.message ?: failure.javaClass.simpleName, failure) }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("CardCorpusRuntime")
    OnCreate { appContext.reactContext?.applicationContext?.registerComponentCallbacks(trim) }
    OnDestroy {
      appContext.reactContext?.applicationContext?.unregisterComponentCallbacks(trim)
      worker.shutdown()
    }
    AsyncFunction("configureExecution") { mode: String, promise: Promise ->
      background(promise) { TensorRunner.configureExecution(mode); null }
    }
    AsyncFunction("getExecutionDiagnostics") { TensorRunner.getExecutionDiagnostics() }
    AsyncFunction("prepareImageTensor") { path: String, options: Map<String, Any?>, promise: Promise ->
      background(promise) { PhotoGeometry.prepare(local(path), options, cacheDir()) }
    }
    AsyncFunction("warpImage") { path: String, corners: List<List<Double>>, width: Int, height: Int, promise: Promise ->
      background(promise) { PhotoGeometry.warp(local(path), corners, width, height, cacheDir()) }
    }
    AsyncFunction("releaseImageCache") { promise: Promise ->
      background(promise) { PhotoGeometry.releaseScan(); null }
    }
    AsyncFunction("searchIndex") { path: String, feature: List<Double>, mask: String, top: Int, promise: Promise ->
      background(promise) { IndexSearch.search(local(path), feature, local(mask), top) }
    }
    AsyncFunction("searchIndexBatch") { path: String, features: List<List<Double>>, mask: String, top: Int, promise: Promise ->
      background(promise) { IndexSearch.searchBatch(local(path), features, local(mask), top) }
    }
    AsyncFunction("readIndexRows") { path: String, positions: List<Int>, promise: Promise ->
      background(promise) { RowReader.read(local(path), positions) }
    }
    AsyncFunction("scoreCtcTargets") { path: String, shape: List<Int>, charset: String, groups: List<List<String>>, promise: Promise ->
      background(promise) { CtcScorer.score(local(path), shape, charset, groups) }
    }
    AsyncFunction("preloadIndex") { path: String, dimensions: Int, promise: Promise ->
      background(promise) { IndexSearch.preload(local(path), dimensions); null }
    }
    AsyncFunction("warmModel") { modelPath: String, shape: List<Long>, inputName: String, promise: Promise ->
      background(promise) { TensorRunner.warm(local(modelPath), shape.toLongArray(), inputName, cacheDir()) }
    }
    AsyncFunction("releaseMemory") { promise: Promise ->
      background(promise) { releaseAll(); null }
    }
    AsyncFunction("runTensor") { modelPath: String, inputPath: String, shape: List<Long>, inputName: String, promise: Promise ->
      background(promise) {
        val outputs = TensorRunner.run(local(modelPath), local(inputPath), shape.toLongArray(), inputName)
        val folder = File(cacheDir(), "cardcorpus-tensors/${UUID.randomUUID()}")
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
}
