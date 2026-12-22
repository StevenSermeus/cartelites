import Accelerate
import Foundation

/// Exact masked cosine retrieval over a memory-mapped index; several queries share one pass.
public enum CardCorpusIndexSearch {
  struct Hit { let index: Int; let similarity: Double }
  static func better(_ a: Hit, _ b: Hit) -> Bool {
    a.similarity == b.similarity ? a.index < b.index : a.similarity > b.similarity
  }
  private static let lock = NSLock()
  // Main and picker indexes; mapped pages are clean memory the system can reclaim.
  private static var mapped: [(key: String, data: Data)] = []

  private static func map(_ url: URL, rowBytes: Int) throws -> (data: Data, count: Int) {
    let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
    let bytes = (attributes[.size] as? NSNumber)?.intValue ?? 0
    let modified = (attributes[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
    let count = bytes / rowBytes
    guard count > 0, count <= 2_000_000, bytes % rowBytes == 0 else { throw CardCorpusPhotoGeometry.fail("Index/mask dimensions differ") }
    let key = "\(url.path)|\(bytes)|\(modified)"
    lock.lock(); defer { lock.unlock() }
    if let index = mapped.firstIndex(where: { $0.key == key }) {
      let entry = mapped.remove(at: index); mapped.append(entry)
      return (entry.data, count)
    }
    let data = try Data(contentsOf: url, options: .alwaysMapped)
    guard data.count == bytes else { throw CardCorpusPhotoGeometry.fail("Index changed while mapping") }
    mapped.append((key, data))
    if mapped.count > 2 { mapped.removeFirst() }
    return (data, count)
  }

  /// Faults the index into the page cache before the first scan.
  public static func preload(_ embeddingsPath: String, _ dimension: Int) throws {
    guard dimension > 0, dimension <= 4096 else { throw CardCorpusPhotoGeometry.fail("Invalid index query dimensions") }
    let (data, _) = try map(try CardCorpusPhotoGeometry.local(embeddingsPath), rowBytes: dimension * 4)
    data.withUnsafeBytes { raw in
      var sum: UInt8 = 0
      var offset = 0
      while offset < raw.count { sum &+= raw[offset]; offset += 16_384 }
      _ = sum
    }
  }

  public static func releaseMemory() {
    lock.lock(); defer { lock.unlock() }
    mapped.removeAll()
  }

  public static func search(_ embeddingsPath: String, _ query: [Double], _ maskPath: String, _ top: Int) throws -> [[String: Any]] {
    try searchBatch(embeddingsPath, [query], maskPath, top)[0]
  }

  public static func searchBatch(_ embeddingsPath: String, _ queries: [[Double]], _ maskPath: String, _ top: Int) throws -> [[[String: Any]]] {
    guard !queries.isEmpty, queries.count <= 16 else { throw CardCorpusPhotoGeometry.fail("Invalid index query count") }
    let dimension = queries[0].count
    guard dimension > 0, dimension <= 4096, top > 0, top <= 1000,
          queries.allSatisfy({ $0.count == dimension && $0.allSatisfy(\.isFinite) }) else { throw CardCorpusPhotoGeometry.fail("Invalid index query dimensions") }
    let embeddings = try CardCorpusPhotoGeometry.local(embeddingsPath), mask = try CardCorpusPhotoGeometry.local(maskPath)
    let rowBytes = dimension * 4
    let (data, count) = try map(embeddings, rowBytes: rowBytes)
    let allowed = try Data(contentsOf: mask)
    guard allowed.count == count else { throw CardCorpusPhotoGeometry.fail("Index/mask dimensions differ") }
    guard allowed.allSatisfy({ $0 <= 1 }) else { throw CardCorpusPhotoGeometry.fail("Invalid language mask") }
    let q = queries.count
    // Row-major query matrix (dimension x q) for vDSP_mmul: rows · queries.
    var features = [Float](repeating: 0, count: dimension * q)
    for (column, query) in queries.enumerated() {
      let norm = sqrt(query.reduce(0) { $0 + $1 * $1 })
      guard norm.isFinite, norm > 1e-6 else { throw CardCorpusPhotoGeometry.fail("Empty index query") }
      for k in 0..<dimension { features[k * q + column] = Float(query[k] / norm) }
    }
    var best = [[Hit]](repeating: [], count: q)
    let blockRows = 2048
    var scores = [Float](repeating: 0, count: blockRows * q)
    try data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
      let vectors = raw.bindMemory(to: Float.self)
      try allowed.withUnsafeBytes { (selection: UnsafeRawBufferPointer) in
        var start = 0
        while start < count {
          // Score contiguous runs of selected rows; excluded rows are never read.
          if selection[start] == 0 { start += 1; continue }
          var end = start
          while end < count && end - start < blockRows && selection[end] == 1 { end += 1 }
          let rows = end - start
          vDSP_mmul(vectors.baseAddress! + start * dimension, 1, features, 1, &scores, 1,
                    vDSP_Length(rows), vDSP_Length(q), vDSP_Length(dimension))
          for row in 0..<rows {
            for column in 0..<q {
              let score = Double(scores[row * q + column])
              guard score.isFinite else { throw CardCorpusPhotoGeometry.fail("Non-finite index vector") }
              let hit = Hit(index: start + row, similarity: score)
              if best[column].count < top || better(hit, best[column][best[column].count - 1]) {
                best[column].append(hit); best[column].sort(by: better)
                if best[column].count > top { best[column].removeLast() }
              }
            }
          }
          start = end
        }
      }
    }
    return best.map { hits in hits.map { ["index": $0.index, "similarity": $0.similarity] } }
  }
}
