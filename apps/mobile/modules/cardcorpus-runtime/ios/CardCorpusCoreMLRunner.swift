import Foundation
import CoreML
import Accelerate

/// Runs the pack's compiled Core ML models (.mlmodelc directories) with the same file-based
/// float32 contract as CardCorpusTensorRunner.runTensor. Models are ML Programs for iOS 17;
/// a shape the compiled model does not declare is rejected (code 12) so callers can use ONNX.
public enum CardCorpusCoreMLRunner {
  private static let lock = NSLock()
  private final class Entry {
    let key: String, name: String, model: MLModel, loadMs: Double
    init(key: String, name: String, model: MLModel, loadMs: Double) {
      self.key = key; self.name = name; self.model = model; self.loadMs = loadMs
    }
  }
  private static var entries: [Entry] = [] // oldest first
  private static var history: [(String, [String: Any])] = []
  // Three detector canvases plus five other networks; fewer slots reload models on every card.
  private static let maxModels = 10
  private static var computeUnits: MLComputeUnits = .all
  private static func now() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }
  private static func fail(_ code: Int, _ message: String) -> NSError {
    NSError(domain: "CardCorpusRuntime", code: code, userInfo: [NSLocalizedDescriptionKey: message])
  }
  private static let unitNames: [String: MLComputeUnits] = [
    "all": .all, "cpuAndNeuralEngine": .cpuAndNeuralEngine, "cpuAndGPU": .cpuAndGPU, "cpuOnly": .cpuOnly]

  public static var isAvailable: Bool {
    if #available(iOS 17.0, *) { return true }
    return false
  }

  /// Diagnostic override; the default is .all. Changing it drops loaded models.
  public static func configureComputeUnits(_ name: String) throws {
    guard let units = unitNames[name] else { throw fail(11, "Unknown Core ML compute units: \(name)") }
    lock.lock(); defer { lock.unlock() }
    computeUnits = units
    entries.removeAll(); history.removeAll()
  }

  public static func getDiagnostics() -> [String: Any] {
    lock.lock(); defer { lock.unlock() }
    return ["available": isAvailable,
      "computeUnits": unitNames.first { $0.value == computeUnits }?.key ?? "unknown",
      "cachedModels": entries.count, "maxCachedModels": maxModels,
      "placement": "Core ML chooses CPU, GPU or Neural Engine per operation; not observable here",
      "models": history.map { $0.1 }]
  }

  public static func releaseMemory() {
    lock.lock(); defer { lock.unlock() }
    entries.removeAll()
  }

  private static func modelURL(_ path: String) throws -> URL {
    let url = try CardCorpusPhotoGeometry.local(path)
    var directory: ObjCBool = false
    guard url.pathExtension == "mlmodelc", FileManager.default.fileExists(atPath: url.path, isDirectory: &directory), directory.boolValue else {
      throw fail(1, "Core ML model must be a compiled .mlmodelc directory: \(url.lastPathComponent)")
    }
    return url
  }

  private static func count(_ shape: [Int], _ name: String) throws -> Int {
    guard !shape.isEmpty else { throw fail(2, "Invalid tensor shape: empty dimensions for \(name)") }
    var total = 1
    for size in shape {
      guard size > 0, size <= 16_000_000, total <= 16_000_000 / size else {
        throw fail(2, "Invalid tensor shape \(shape) for \(name); dimensions must be positive and total values <= 16000000")
      }
      total *= size
    }
    return total
  }

  @available(iOS 17.0, *)
  private static func entry(_ url: URL) throws -> (Entry, Bool) {
    // Pack files are immutable and versioned by directory; the weights size guards a replaced tree.
    let weights = url.appendingPathComponent("weights/weight.bin").path
    let bytes = ((try? FileManager.default.attributesOfItem(atPath: weights))?[.size] as? NSNumber)?.int64Value ?? -1
    let key = "\(url.path)|\(bytes)|\(computeUnits.rawValue)"
    if let index = entries.firstIndex(where: { $0.key == key }) {
      let found = entries.remove(at: index); entries.append(found)
      return (found, true)
    }
    while entries.count >= maxModels { entries.removeFirst() }
    let started = now()
    let configuration = MLModelConfiguration()
    configuration.computeUnits = computeUnits
    let model = try MLModel(contentsOf: url, configuration: configuration)
    let created = Entry(key: key, name: url.lastPathComponent, model: model, loadMs: now() - started)
    entries.append(created)
    return (created, false)
  }

  @available(iOS 17.0, *)
  private static func input(_ model: MLModel, _ name: String, _ shape: [Int], _ data: NSMutableData, _ modelName: String) throws -> MLFeatureProvider {
    guard let constraint = model.modelDescription.inputDescriptionsByName[name]?.multiArrayConstraint else {
      throw fail(12, "Core ML model \(modelName) has no tensor input named \(name)")
    }
    let declared = constraint.shapeConstraint.type == .enumerated
      ? constraint.shapeConstraint.enumeratedShapes.map { $0.map(\.intValue) }
      : [constraint.shape.map(\.intValue)]
    guard declared.contains(shape) else {
      throw fail(12, "Shape \(shape) is not compiled into Core ML model \(modelName); available: \(declared)")
    }
    var strides = [Int](repeating: 1, count: shape.count)
    for axis in stride(from: shape.count - 2, through: 0, by: -1) { strides[axis] = strides[axis + 1] * shape[axis + 1] }
    // The array borrows the file bytes; the deallocator keeps them alive for the prediction.
    let array = try MLMultiArray(dataPointer: data.mutableBytes, shape: shape.map { NSNumber(value: $0) },
      dataType: .float32, strides: strides.map { NSNumber(value: $0) }, deallocator: { _ in _ = data })
    return try MLDictionaryFeatureProvider(dictionary: [name: MLFeatureValue(multiArray: array)])
  }

  /// Copies an output to contiguous little-endian float32, honouring padded strides from GPU/ANE outputs.
  @available(iOS 17.0, *)
  private static func floats(_ array: MLMultiArray) throws -> Data {
    let shape = array.shape.map(\.intValue), strides = array.strides.map(\.intValue)
    let total = shape.reduce(1, *)
    var contiguous = [Int](repeating: 1, count: shape.count)
    for axis in stride(from: shape.count - 2, through: 0, by: -1) { contiguous[axis] = contiguous[axis + 1] * shape[axis + 1] }
    var result = Data(count: total * 4)
    try result.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) in
      let out = raw.bindMemory(to: Float.self)
      func gather<T>(_ source: UnsafeBufferPointer<T>, into target: UnsafeMutableBufferPointer<T>) {
        for i in 0..<total {
          var rest = i, offset = 0
          for axis in 0..<shape.count { offset += (rest / contiguous[axis]) * strides[axis]; rest %= contiguous[axis] }
          target[i] = source[offset]
        }
      }
      switch array.dataType {
      case .float32:
        if strides == contiguous {
          array.withUnsafeBytes { source in _ = memcpy(raw.baseAddress!, source.baseAddress!, total * 4) }
        } else {
          array.withUnsafeBufferPointer(ofType: Float.self) { gather($0, into: out) }
        }
      case .float16:
        var half = [UInt16](repeating: 0, count: total)
        array.withUnsafeBytes { bytes in
          let source = bytes.bindMemory(to: UInt16.self)
          half.withUnsafeMutableBufferPointer { target in
            if strides == contiguous { _ = target.initialize(from: source.prefix(total)) } else { gather(source, into: target) }
          }
        }
        half.withUnsafeMutableBytes { h in
          var src = vImage_Buffer(data: h.baseAddress!, height: 1, width: vImagePixelCount(total), rowBytes: total * 2)
          var dst = vImage_Buffer(data: raw.baseAddress!, height: 1, width: vImagePixelCount(total), rowBytes: total * 4)
          _ = vImageConvert_Planar16FtoPlanarF(&src, &dst, vImage_Flags(kvImageNoFlags))
        }
      case .double:
        var wide = [Double](repeating: 0, count: total)
        array.withUnsafeBufferPointer(ofType: Double.self) { source in
          wide.withUnsafeMutableBufferPointer { target in
            if strides == contiguous { _ = target.initialize(from: source.prefix(total)) } else { gather(source, into: target) }
          }
        }
        for i in 0..<total { out[i] = Float(wide[i]) }
      default:
        throw fail(5, "Unsupported Core ML output type \(array.dataType.rawValue)")
      }
    }
    return result
  }

  private static func record(_ name: String, hit: Bool, loadMs: Double, runMs: Double, error: String? = nil, timings: [String: Double] = [:]) {
    var value: [String: Any] = ["model": name, "runtime": "CoreML",
      "computeUnits": unitNames.first { $0.value == computeUnits }?.key ?? "unknown",
      "modelLoadMs": hit ? 0 : loadMs, "lastRunMs": runMs, "cacheHit": hit]
    for (key, milliseconds) in timings { value[key] = milliseconds }
    if let error = error { value["error"] = error }
    history.removeAll { $0.0 == name }; history.append((name, value))
    if history.count > 16 { history.removeFirst(history.count - 16) }
  }

  /// Loads and caches the model, then predicts one zero tensor so Core ML specialises it before a scan.
  public static func warm(modelPath: String, shape: [Int], inputName: String) throws -> [String: Any] {
    guard #available(iOS 17.0, *) else { throw fail(13, "Core ML models require iOS 17") }
    lock.lock(); defer { lock.unlock() }
    let url = try modelURL(modelPath)
    let total = try count(shape, url.lastPathComponent)
    let started = now()
    let (found, hit) = try entry(url)
    let zeros = NSMutableData(length: total * 4)!
    do { _ = try found.model.prediction(from: try input(found.model, inputName, shape, zeros, found.name)) }
    catch { record(found.name, hit: hit, loadMs: found.loadMs, runMs: now() - started, error: error.localizedDescription); throw error }
    record(found.name, hit: hit, loadMs: found.loadMs, runMs: now() - started)
    return ["model": found.name, "cached": hit, "loadMs": hit ? 0 : found.loadMs, "warmMs": now() - started]
  }

  public static func runTensor(modelPath: String, inputPath: String, shape: [Int], inputName: String) throws -> [[String: Any]] {
    guard #available(iOS 17.0, *) else { throw fail(13, "Core ML models require iOS 17") }
    let requestedAt = now()
    lock.lock(); defer { lock.unlock() }
    let acquiredAt = now()
    let url = try modelURL(modelPath), inputURL = try CardCorpusPhotoGeometry.local(inputPath)
    let total = try count(shape, url.lastPathComponent)
    let actualBytes = ((try FileManager.default.attributesOfItem(atPath: inputURL.path))[.size] as? NSNumber)?.intValue ?? -1
    guard actualBytes == total * 4 else {
      throw fail(3, "Invalid tensor length for \(url.lastPathComponent): shape \(shape) requires \(total * 4) bytes, found \(actualBytes)")
    }
    let readAt = now()
    let data = try NSMutableData(contentsOf: inputURL, options: [])
    guard data.length == total * 4 else { throw fail(3, "Invalid tensor length") }
    let inputReadMs = now() - readAt
    let (found, hit) = try entry(url)
    let modelReadyAt = now()
    let features: MLFeatureProvider
    do { features = try input(found.model, inputName, shape, data, found.name) }
    catch { record(found.name, hit: hit, loadMs: found.loadMs, runMs: 0, error: error.localizedDescription); throw error }
    let started = now()
    let prediction: MLFeatureProvider
    do { prediction = try found.model.prediction(from: features) }
    catch { record(found.name, hit: hit, loadMs: found.loadMs, runMs: now() - started, error: error.localizedDescription); throw error }
    let inferenceMs = now() - started
    let outputStartedAt = now()
    let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("cardcorpus-tensors/" + UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    do {
      // ONNX output order (out0, out1, out2 / logits) is the lexical order of the names.
      let names = found.model.modelDescription.outputDescriptionsByName.keys.sorted()
      let outputs: [[String: Any]] = try names.enumerated().map { index, name in
        guard let array = prediction.featureValue(for: name)?.multiArrayValue else { throw fail(4, "Missing Core ML output \(name)") }
        let file = folder.appendingPathComponent("\(index).f32")
        try floats(array).write(to: file, options: .atomic)
        return ["name": name, "shape": array.shape, "uri": file.absoluteString]
      }
      record(found.name, hit: hit, loadMs: found.loadMs, runMs: inferenceMs, timings: [
        "queueWaitMs": acquiredAt - requestedAt, "inputReadMs": inputReadMs,
        "tensorSetupMs": started - modelReadyAt, "outputWriteMs": now() - outputStartedAt,
        "totalNativeMs": now() - requestedAt])
      return outputs
    } catch {
      record(found.name, hit: hit, loadMs: found.loadMs, runMs: inferenceMs, error: error.localizedDescription)
      try? FileManager.default.removeItem(at: folder); throw error
    }
  }
}
