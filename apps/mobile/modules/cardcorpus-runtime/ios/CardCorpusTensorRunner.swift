import Foundation
import onnxruntime_objc

public enum CardCorpusTensorRunner {
  private static let inferenceLock = NSLock()
  private final class SessionEntry {
    let key: String, model: String, provider: String
    let bytes: Int64, session: ORTSession, loadMs: Double
    let fallback: String?
    init(key: String, model: String, bytes: Int64, session: ORTSession, provider: String, loadMs: Double, fallback: String?) {
      self.key = key; self.model = model; self.bytes = bytes; self.session = session
      self.provider = provider; self.loadMs = loadMs; self.fallback = fallback
    }
  }
  private static var mode = "cpu"
  private static var environment: ORTEnv?
  private static var sessions: [SessionEntry] = [] // oldest first
  private static var history: [(String, [String: Any])] = []
  // A photo scan alternates six networks per card; fewer slots recreate sessions on every card.
  private static let maxSessions = 8
  private static let modelBudget: Int64 = 512 * 1024 * 1024
  private static let threads = Int32(max(1, min(4, ProcessInfo.processInfo.activeProcessorCount)))
  private static func now() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }

  public static func configureExecution(_ requested: String) throws {
    inferenceLock.lock(); defer { inferenceLock.unlock() }
    guard ["cpu", "accelerated", "auto"].contains(requested) else {
      throw NSError(domain: "CardCorpusRuntime", code: 11, userInfo: [NSLocalizedDescriptionKey: "Unknown execution mode: \(requested)"])
    }
    mode = requested
    sessions.removeAll(); history.removeAll()
  }

  public static func getExecutionDiagnostics() -> [String: Any] {
    inferenceLock.lock(); defer { inferenceLock.unlock() }
    #if targetEnvironment(simulator)
    let deviceKind = "simulator"
    #else
    let deviceKind = "device"
    #endif
    return ["platform": "ios", "mode": mode, "deviceKind": deviceKind,
      "availableProviders": ["CPUExecutionProvider"] + (ORTIsCoreMLExecutionProviderAvailable() ? ["CoreMLExecutionProvider"] : []),
      "cachedSessions": sessions.count, "maxCachedSessions": maxSessions,
      "cachedModelBytes": sessions.reduce(Int64(0)) { $0 + $1.bytes }, "maxCachedModelBytes": modelBudget,
      "cacheBudgetScope": "ONNX file bytes, not measured resident memory",
      "autoPolicy": "CPU until per-model physical-device speed and parity validation",
      "models": history.map { $0.1 }]
  }

  private static func makeSession(model: URL, key: String, bytes: Int64, accelerated: Bool, fallback: String? = nil) throws -> SessionEntry {
    let start = now()
    if environment == nil { environment = try ORTEnv(loggingLevel: .warning) }
    func create(_ coreML: Bool) throws -> ORTSession {
      let options = try ORTSessionOptions()
      try options.setIntraOpNumThreads(threads)
      try options.setGraphOptimizationLevel(.all)
      if coreML {
        // Generic provider API is preferred by ORT >= 1.20. ALL permits CPU too;
        // registration does not establish graph placement or GPU/ANE execution.
        try options.appendExecutionProvider("CoreML", providerOptions: [
          "ModelFormat": "MLProgram", "MLComputeUnits": "ALL",
          "RequireStaticInputShapes": "0", "EnableOnSubgraphs": "0"])
      }
      return try ORTSession(env: environment!, modelPath: model.path, sessionOptions: options)
    }
    var reason = fallback
    if accelerated && ORTIsCoreMLExecutionProviderAvailable() {
      do {
        return SessionEntry(key: key, model: model.lastPathComponent, bytes: bytes, session: try create(true),
          provider: "CoreMLExecutionProvider", loadMs: now() - start, fallback: nil)
      } catch { reason = "CoreML session creation failed: " + String(error.localizedDescription.prefix(512)) }
    } else if accelerated { reason = "CoreML execution provider is unavailable in this runtime" }
    return SessionEntry(key: key, model: model.lastPathComponent, bytes: bytes, session: try create(false),
      provider: "CPUExecutionProvider", loadMs: now() - start, fallback: reason)
  }

  private static func retain(_ entry: SessionEntry) {
    guard entry.bytes <= modelBudget else { return }
    sessions.removeAll { $0.key == entry.key }
    while !sessions.isEmpty && (sessions.count >= maxSessions || sessions.reduce(Int64(0), { $0 + $1.bytes }) + entry.bytes > modelBudget) {
      sessions.removeFirst()
    }
    sessions.append(entry)
  }

  private static func record(_ entry: SessionEntry, hit: Bool, runMs: Double, loadMs: Double? = nil, error: String? = nil, timings: [String: Double] = [:]) {
    var value: [String: Any] = ["model": entry.model,
      "requestedProvider": mode == "accelerated" ? "CoreMLExecutionProvider" : "CPUExecutionProvider",
      "registeredProvider": entry.provider,
      "effectiveProvider": entry.provider == "CPUExecutionProvider" ? "CPUExecutionProvider" : "unverified",
      "observedProviders": [String](), "hardwareAccelerationObserved": false,
      "providerObservation": "ORT Objective-C API does not expose per-node profiling; CoreML ALL may use CPU, GPU or ANE",
      "sessionLoadMs": loadMs ?? (hit ? 0 : entry.loadMs), "lastRunMs": runMs, "cacheHit": hit]
    for (name, milliseconds) in timings { value[name] = milliseconds }
    if let reason = entry.fallback { value["fallbackReason"] = reason }
    if mode == "auto" { value["fallbackReason"] = "Auto remains CPU pending physical-device validation" }
    if let error = error { value["error"] = error }
    history.removeAll { $0.0 == entry.key }; history.append((entry.key, value))
    if history.count > 16 { history.removeFirst(history.count - 16) }
  }

  // CPU sessions accept any shape; Core ML compiles per static shape, so only it keys on shape.
  private static func sessionKey(_ path: String, _ bytes: Int64, _ modified: Double, _ shape: [Int]) -> String {
    mode == "cpu" ? "\(path)|\(bytes)|\(modified)|\(mode)" : "\(path)|\(bytes)|\(modified)|\(shape)|\(mode)"
  }

  /// Creates and caches the session, then runs one zero tensor so allocator arenas exist before the first scan.
  public static func warm(modelPath: String, shape: [Int], inputName: String) throws -> [String: Any] {
    inferenceLock.lock(); defer { inferenceLock.unlock() }
    let model = try CardCorpusPhotoGeometry.local(modelPath)
    guard !shape.isEmpty else { throw NSError(domain: "CardCorpusRuntime", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid tensor shape"]) }
    var count = 1
    for size in shape {
      guard size > 0, size <= 16_000_000, count <= 16_000_000 / size else {
        throw NSError(domain: "CardCorpusRuntime", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid tensor shape \(shape)"])
      }
      count *= size
    }
    let attributes = try FileManager.default.attributesOfItem(atPath: model.path)
    let bytes = (attributes[.size] as? NSNumber)?.int64Value ?? 0
    let modified = (attributes[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
    let key = sessionKey(model.path, bytes, modified, shape)
    if sessions.contains(where: { $0.key == key }) { return ["model": model.lastPathComponent, "cached": true] }
    let start = now()
    while !sessions.isEmpty && (sessions.count >= maxSessions || sessions.reduce(Int64(0), { $0 + $1.bytes }) + bytes > modelBudget) {
      sessions.removeFirst()
    }
    let entry = try makeSession(model: model, key: key, bytes: bytes, accelerated: mode == "accelerated")
    retain(entry)
    let zeros = NSMutableData(length: count * 4)!
    let value = try ORTValue(tensorData: zeros, elementType: .float, shape: shape.map { NSNumber(value: $0) })
    do { _ = try entry.session.run(withInputs: [inputName: value], outputNames: Set(try entry.session.outputNames()), runOptions: nil) }
    catch { sessions.removeAll { $0.key == key }; throw error }
    return ["model": model.lastPathComponent, "cached": false, "warmMs": now() - start]
  }

  public static func releaseMemory() {
    inferenceLock.lock(); defer { inferenceLock.unlock() }
    sessions.removeAll()
  }

  public static func runTensor(modelPath: String, inputPath: String, shape: [Int], inputName: String) throws -> [[String: Any]] {
      let requestedAt = now()
      Self.inferenceLock.lock()
      let acquiredAt = now()
      defer { Self.inferenceLock.unlock() }
      func localFile(_ path: String) throws -> URL {
        guard let candidate = path.hasPrefix("file:") ? URL(string: path) : URL(fileURLWithPath: path) else {
          throw NSError(domain: "CardCorpusRuntime", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid local tensor/model URL"])
        }
        let file = candidate.resolvingSymlinksInPath()
        let roots = [FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0],
                     FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]]
        guard roots.contains(where: { file.path.hasPrefix($0.resolvingSymlinksInPath().path + "/") }) else {
          throw NSError(domain: "CardCorpusRuntime", code: 1, userInfo: [NSLocalizedDescriptionKey: "File outside application storage"])
        }
        return file
      }
      let model = try localFile(modelPath), input = try localFile(inputPath)
      guard !shape.isEmpty else {
        throw NSError(domain: "CardCorpusRuntime", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid tensor shape: empty dimensions for \(model.lastPathComponent)"])
      }
      var count = 1
      for size in shape {
        guard size > 0, size <= 16_000_000, count <= 16_000_000 / size else {
          throw NSError(domain: "CardCorpusRuntime", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid tensor shape \(shape) for \(model.lastPathComponent); dimensions must be positive and total values <= 16000000"])
        }
        count *= size
      }
      let attributes = try FileManager.default.attributesOfItem(atPath: input.path)
      let actualBytes = (attributes[.size] as? NSNumber)?.intValue ?? -1
      guard actualBytes == count * 4 else {
        throw NSError(domain: "CardCorpusRuntime", code: 3, userInfo: [NSLocalizedDescriptionKey: "Invalid tensor length for \(model.lastPathComponent): shape \(shape) requires \(count * 4) bytes, found \(actualBytes)"])
      }
      let inputReadAt = now()
      let data = try NSMutableData(contentsOf: input, options: [])
      guard data.length == count * 4 else { throw NSError(domain: "CardCorpusRuntime", code: 3, userInfo: [NSLocalizedDescriptionKey: "Invalid tensor length"]) }
      let inputReadMs = now() - inputReadAt
      let modelAttributes = try FileManager.default.attributesOfItem(atPath: model.path)
      let modelBytes = (modelAttributes[.size] as? NSNumber)?.int64Value ?? 0
      let modified = (modelAttributes[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
      let key = sessionKey(model.path, modelBytes, modified, shape)
      var hit = false
      var entry: SessionEntry
      if let index = sessions.firstIndex(where: { $0.key == key }) {
        entry = sessions.remove(at: index); sessions.append(entry); hit = true
      } else {
        // Evict before creating another session, not only after its allocation.
        while !sessions.isEmpty && (sessions.count >= maxSessions || sessions.reduce(Int64(0), { $0 + $1.bytes }) + modelBytes > modelBudget) {
          sessions.removeFirst()
        }
        entry = try makeSession(model: model, key: key, bytes: modelBytes, accelerated: mode == "accelerated")
        retain(entry)
      }
      let sessionReadyAt = now()
      let value = try ORTValue(tensorData: data, elementType: .float, shape: shape.map { NSNumber(value: $0) })
      let names = try entry.session.outputNames()
      var results: [String: ORTValue]
      var sessionMs = hit ? 0 : entry.loadMs
      var inferenceMs = 0.0
      var started = now()
      let tensorSetupMs = started - sessionReadyAt
      do {
        results = try entry.session.run(withInputs: [inputName: value], outputNames: Set(names), runOptions: nil)
        inferenceMs = now() - started
      } catch {
        inferenceMs = now() - started
        guard entry.provider == "CoreMLExecutionProvider" else {
          record(entry, hit: hit, runMs: inferenceMs, loadMs: sessionMs, error: error.localizedDescription); throw error
        }
        let reason = "CoreML inference failed; retried on CPU: " + String(error.localizedDescription.prefix(512))
        sessions.removeAll { $0.key == key }
        entry = try makeSession(model: model, key: key, bytes: modelBytes, accelerated: false, fallback: reason)
        sessionMs += entry.loadMs
        hit = false; retain(entry); started = now()
        do {
          results = try entry.session.run(withInputs: [inputName: value], outputNames: Set(names), runOptions: nil)
          inferenceMs += now() - started
        } catch { record(entry, hit: false, runMs: inferenceMs + now() - started, loadMs: sessionMs, error: error.localizedDescription); throw error }
      }
      let outputStartedAt = now()
      let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("cardcorpus-tensors/" + UUID().uuidString)
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      do {
        let outputs: [[String: Any]] = try names.enumerated().map { index, name in
          guard let result = results[name] else { throw NSError(domain: "CardCorpusRuntime", code: 4) }
          let info = try result.tensorTypeAndShapeInfo()
          guard info.elementType == .float else { throw NSError(domain: "CardCorpusRuntime", code: 5) }
          let file = folder.appendingPathComponent("\(index).f32")
          try result.tensorData().write(to: file, options: .atomic)
          return ["name": name, "shape": info.shape, "uri": file.absoluteString]
        }
        record(entry, hit: hit, runMs: inferenceMs, loadMs: sessionMs, timings: [
          "queueWaitMs": acquiredAt - requestedAt,
          "inputReadMs": inputReadMs,
          "outputWriteMs": now() - outputStartedAt,
          "tensorSetupMs": tensorSetupMs,
          "totalNativeMs": now() - requestedAt])
        return outputs
      } catch {
        record(entry, hit: hit, runMs: inferenceMs, loadMs: sessionMs, error: error.localizedDescription)
        try? FileManager.default.removeItem(at: folder); throw error
      }
  }
}
