import ExpoModulesCore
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
  public func definition() -> ModuleDefinition {
    Name("CardCorpusRuntime")
    AsyncFunction("prepareImageTensor") { (path: String, options: [String: Any]) -> [String: Any] in
      try Self.timed("preprocessing") { try CardCorpusPhotoGeometry.prepare(path, options) }
    }
    AsyncFunction("warpImage") { (path: String, corners: [[Double]], width: Int, height: Int) -> [String: Any] in
      try Self.timed("perspectiveWarp") { try CardCorpusPhotoGeometry.warp(path, corners, width, height) }
    }
    AsyncFunction("searchIndex") { (path: String, feature: [Double], mask: String, top: Int) -> [[String: Any]] in
      try Self.timed("catalogueSearch") { try CardCorpusIndexSearch.search(path, feature, mask, top) }
    }
    AsyncFunction("configureExecution") { (mode: String) in
      try CardCorpusTensorRunner.configureExecution(mode)
    }
    AsyncFunction("getExecutionDiagnostics") { () -> [String: Any] in
      CardCorpusTensorRunner.getExecutionDiagnostics()
    }
    AsyncFunction("runTensor") { (modelPath: String, inputPath: String, shape: [Int], inputName: String) -> [[String: Any]] in
      try Self.timed("modelTensor") { try CardCorpusTensorRunner.runTensor(modelPath: modelPath, inputPath: inputPath, shape: shape, inputName: inputName) }
    }
  }
}
