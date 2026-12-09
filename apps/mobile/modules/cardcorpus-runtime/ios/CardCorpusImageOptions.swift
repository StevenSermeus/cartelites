import Foundation
import CoreFoundation

/// `[String: Any]` from Expo's JS bridge contains Double numbers, unlike Swift
/// literal dictionaries in native tests. Decode numbers explicitly; never replace
/// a failed cast with zero/defaults, which hid the offending field from callers.
struct CardCorpusImageOptions {
  let width: Int
  let height: Int
  let resizedWidth: Int
  let resizedHeight: Int
  let detector: Bool
  let gray: Bool
  let centerCrop: Bool
  let preserveAspect: Bool
  let regions: [[Double]]
  let mean: [Double]
  let std: [Double]
  var channels: Int { gray ? 1 : 3 }
  var count: Int { regions.count * channels * width * height }

  static func failure(_ field: String, _ detail: String) -> NSError {
    NSError(domain: "CardCorpusRuntime", code: 10,
      userInfo: [NSLocalizedDescriptionKey: "Invalid tensor option '\(field)': \(detail)"])
  }
  static func number(_ value: Any, field: String) throws -> Double {
    guard let value = value as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID(),
          value.doubleValue.isFinite else {
      throw failure(field, "expected a finite number")
    }
    return value.doubleValue
  }
  static func dimension(_ value: Any?, field: String) throws -> Int {
    guard let value = value else { throw failure(field, "missing dimension") }
    let decoded = try number(value, field: field)
    guard decoded >= 1, decoded <= 2048, decoded.rounded(.towardZero) == decoded else {
      throw failure(field, "expected an integer from 1 to 2048, received \(decoded)")
    }
    return Int(decoded)
  }
  static func flag(_ options: [String: Any], _ field: String) throws -> Bool {
    guard let value = options[field] else { return false }
    guard let boxed = value as? NSNumber, CFGetTypeID(boxed) == CFBooleanGetTypeID() else {
      throw failure(field, "expected a boolean")
    }
    return boxed.boolValue
  }
  static func vector(_ raw: Any?, field: String, fallback: [Double]) throws -> [Double] {
    guard let raw = raw else { return fallback }
    guard let values = raw as? [Any] else { throw failure(field, "expected an array") }
    return try values.enumerated().map { try number($0.element, field: "\(field)[\($0.offset)]") }
  }
  static func parse(_ options: [String: Any], sourceWidth: Int, sourceHeight: Int) throws -> Self {
    guard sourceWidth > 0, sourceHeight > 0 else { throw failure("source", "empty image") }
    let detector = try flag(options, "detector"), gray = try flag(options, "gray")
    var width: Int, height: Int, resizedWidth: Int, resizedHeight: Int
    if detector {
      let gain = 1280.0 / Double(max(sourceWidth, sourceHeight))
      resizedWidth = Int((Double(sourceWidth) * gain).rounded(.toNearestOrEven))
      resizedHeight = Int((Double(sourceHeight) * gain).rounded(.toNearestOrEven))
      guard resizedWidth > 0, resizedHeight > 0 else { throw failure("source", "unsupported aspect ratio") }
      width = resizedWidth <= 960 ? 960 : 1280
      height = resizedWidth <= 960 ? 1280 : (resizedHeight <= 960 ? 960 : 1280)
    } else {
      width = try dimension(options["width"], field: "width")
      height = try dimension(options["height"], field: "height")
      resizedWidth = width; resizedHeight = height
    }
    let channels = gray ? 1 : 3
    let mean = try vector(options["mean"], field: "mean", fallback: Array(repeating: 0, count: channels))
    let std = try vector(options["std"], field: "std", fallback: Array(repeating: 1, count: channels))
    guard mean.count == channels else { throw failure("mean", "expected \(channels) channels, received \(mean.count)") }
    guard std.count == channels, std.allSatisfy({ $0 > 0 }) else {
      throw failure("std", "expected \(channels) positive channel values")
    }
    var regions = [[0.0, 0.0, 1.0, 1.0]]
    if let raw = options["regions"] {
      guard let entries = raw as? [Any] else { throw failure("regions", "expected an array") }
      regions = try entries.enumerated().map { try vector($0.element, field: "regions[\($0.offset)]", fallback: []) }
    }
    guard !regions.isEmpty, regions.count <= 200 else { throw failure("regions", "expected 1 to 200 crops") }
    for (index, region) in regions.enumerated() {
      guard region.count == 4, region[2] > 0, region[3] > 0 else {
        throw failure("regions[\(index)]", "expected [left, top, positive width, positive height]")
      }
    }
    guard regions.count * channels * width * height <= 16_000_000 else {
      throw failure("shape", "\(regions.count)x\(channels)x\(height)x\(width) exceeds 16000000 float values")
    }
    return Self(width: width, height: height, resizedWidth: resizedWidth, resizedHeight: resizedHeight,
      detector: detector, gray: gray, centerCrop: try flag(options, "centerCrop"),
      preserveAspect: try flag(options, "preserveAspect"), regions: regions, mean: mean, std: std)
  }
}
