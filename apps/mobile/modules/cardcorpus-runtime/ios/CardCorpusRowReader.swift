import Foundation

/// Catalogue shard rows parsed natively; JSON.parse of a 500 KB shard on the JS thread
/// cost more than the whole index search.
public enum CardCorpusRowReader {
  private static let lock = NSLock()
  private static var shards: [(key: String, rows: [Any])] = []

  public static func read(_ shardPath: String, _ positions: [Int]) throws -> [[String: Any]] {
    let url = try CardCorpusPhotoGeometry.local(shardPath)
    let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
    let key = "\(url.path)|\((attributes[.size] as? NSNumber)?.intValue ?? -1)|\((attributes[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)"
    lock.lock()
    var rows = shards.first(where: { $0.key == key })?.rows
    lock.unlock()
    if rows == nil {
      guard let parsed = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [Any] else {
        throw CardCorpusPhotoGeometry.fail("Invalid catalogue shard")
      }
      rows = parsed
    }
    lock.lock()
    shards.removeAll { $0.key == key }
    shards.append((key, rows!))
    if shards.count > 32 { shards.removeFirst() }
    lock.unlock()
    return positions.map { position in
      guard position >= 0, position < rows!.count, let row = rows![position] as? [String: Any] else { return [:] }
      return withoutNulls(row)
    }
  }

  // JSON null reads as undefined in the engine either way; NSNull does not cross the bridge reliably.
  private static func withoutNulls(_ value: [String: Any]) -> [String: Any] {
    value.compactMapValues { item -> Any? in
      if item is NSNull { return nil }
      if let nested = item as? [String: Any] { return withoutNulls(nested) }
      if let list = item as? [Any] {
        return list.compactMap { element -> Any? in
          if element is NSNull { return nil }
          if let nested = element as? [String: Any] { return withoutNulls(nested) }
          return element
        }
      }
      return item
    }
  }

  public static func releaseMemory() {
    lock.lock(); defer { lock.unlock() }
    shards.removeAll()
  }
}
