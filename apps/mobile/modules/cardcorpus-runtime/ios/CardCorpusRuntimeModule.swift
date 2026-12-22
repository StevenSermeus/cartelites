import ExpoModulesCore
import UIKit
import os.signpost

public class CardCorpusRuntimeModule: Module {
  // Instruments > Points of Interest: native intervals only, not whole-scan latency.
  private static let latencyLog = OSLog(subsystem: "dev.wdee.cartelites", category: "RecognitionLatency")
  private static func timed<T>(_ stage: StaticString, _ operation: () throws -> T) rethrows -> T {
    let id = OSSignpostID(log: latencyLog)
    os_signpost(.begin, log: latencyLog, name: stage, signpostID: id)
    defer { os_signpost(.end, log: latencyLog, name: stage, signpostID: id) }
    return try operation()
  }
  // Warm-up and scans take seconds; keep them off Expo's shared queue.
  private static let worker = DispatchQueue(label: "dev.cartelite.cardcorpus-runtime", qos: .userInitiated)
  private var memoryWarning: NSObjectProtocol?
  private static func releaseAll() {
    CardCorpusTensorRunner.releaseMemory()
    CardCorpusIndexSearch.releaseMemory()
    CardCorpusPhotoGeometry.releaseMemory()
    CardCorpusRowReader.releaseMemory()
    CardCorpusCoreMLRunner.releaseMemory()
  }
  public func definition() -> ModuleDefinition {
    Name("CardCorpusRuntime")
    Constants(["coreMLAvailable": CardCorpusCoreMLRunner.isAvailable])
    OnCreate {
      self.memoryWarning = NotificationCenter.default.addObserver(
        forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: nil
      ) { _ in Self.worker.async { Self.releaseAll() } }
    }
    OnDestroy {
      if let observer = self.memoryWarning { NotificationCenter.default.removeObserver(observer) }
    }
    AsyncFunction("prepareImageTensor") { (path: String, options: [String: Any]) -> [String: Any] in
      try Self.timed("preprocessing") { try CardCorpusPhotoGeometry.prepare(path, options) }
    }.runOnQueue(Self.worker)
    AsyncFunction("warpImage") { (path: String, corners: [[Double]], width: Int, height: Int) -> [String: Any] in
      try Self.timed("perspectiveWarp") { try CardCorpusPhotoGeometry.warp(path, corners, width, height) }
    }.runOnQueue(Self.worker)
    AsyncFunction("releaseImageCache") {
      CardCorpusPhotoGeometry.releaseScan()
    }.runOnQueue(Self.worker)
    AsyncFunction("searchIndex") { (path: String, feature: [Double], mask: String, top: Int) -> [[String: Any]] in
      try Self.timed("catalogueSearch") { try CardCorpusIndexSearch.search(path, feature, mask, top) }
    }.runOnQueue(Self.worker)
    AsyncFunction("searchIndexBatch") { (path: String, features: [[Double]], mask: String, top: Int) -> [[[String: Any]]] in
      try Self.timed("catalogueSearch") { try CardCorpusIndexSearch.searchBatch(path, features, mask, top) }
    }.runOnQueue(Self.worker)
    AsyncFunction("readIndexRows") { (path: String, positions: [Int]) -> [[String: Any]] in
      try Self.timed("catalogueRows") { try CardCorpusRowReader.read(path, positions) }
    }.runOnQueue(Self.worker)
    AsyncFunction("scoreCtcTargets") { (path: String, shape: [Int], charset: String, groups: [[String]]) -> [Double] in
      try Self.timed("ctcScoring") { try CardCorpusCtc.score(path, shape, charset, groups) }
    }.runOnQueue(Self.worker)
    AsyncFunction("runCoreMLTensor") { (modelPath: String, inputPath: String, shape: [Int], inputName: String) -> [[String: Any]] in
      try Self.timed("coreMLTensor") { try CardCorpusCoreMLRunner.runTensor(modelPath: modelPath, inputPath: inputPath, shape: shape, inputName: inputName) }
    }.runOnQueue(Self.worker)
    AsyncFunction("warmCoreMLModel") { (modelPath: String, shape: [Int], inputName: String) -> [String: Any] in
      try Self.timed("coreMLWarmup") { try CardCorpusCoreMLRunner.warm(modelPath: modelPath, shape: shape, inputName: inputName) }
    }.runOnQueue(Self.worker)
    AsyncFunction("getCoreMLDiagnostics") { () -> [String: Any] in
      CardCorpusCoreMLRunner.getDiagnostics()
    }
    AsyncFunction("preloadIndex") { (path: String, dimensions: Int) in
      try Self.timed("indexPreload") { try CardCorpusIndexSearch.preload(path, dimensions) }
    }.runOnQueue(Self.worker)
    AsyncFunction("warmModel") { (modelPath: String, shape: [Int], inputName: String) -> [String: Any] in
      try Self.timed("modelWarmup") { try CardCorpusTensorRunner.warm(modelPath: modelPath, shape: shape, inputName: inputName) }
    }.runOnQueue(Self.worker)
    AsyncFunction("releaseMemory") {
      Self.releaseAll()
    }.runOnQueue(Self.worker)
    AsyncFunction("configureExecution") { (mode: String) in
      try CardCorpusTensorRunner.configureExecution(mode)
    }.runOnQueue(Self.worker)
    AsyncFunction("getExecutionDiagnostics") { () -> [String: Any] in
      CardCorpusTensorRunner.getExecutionDiagnostics()
    }
    AsyncFunction("runTensor") { (modelPath: String, inputPath: String, shape: [Int], inputName: String) -> [[String: Any]] in
      try Self.timed("modelTensor") { try CardCorpusTensorRunner.runTensor(modelPath: modelPath, inputPath: inputPath, shape: shape, inputName: inputName) }
    }.runOnQueue(Self.worker)
  }
}
