import Foundation

/// Exact masked cosine retrieval. Index data is streamed in 1 MiB chunks.
public enum CardCorpusIndexSearch {
  struct Hit { let index: Int; let similarity: Double }
  static func better(_ a: Hit, _ b: Hit) -> Bool {
    a.similarity == b.similarity ? a.index < b.index : a.similarity > b.similarity
  }
  public static func search(_ embeddingsPath: String, _ query: [Double], _ maskPath: String, _ top: Int) throws -> [[String: Any]] {
    let dimension = query.count
    guard dimension > 0, dimension <= 4096, top > 0, top <= 1000, query.allSatisfy(\.isFinite) else { throw CardCorpusPhotoGeometry.fail("Invalid index query dimensions") }
    let embeddings = try CardCorpusPhotoGeometry.local(embeddingsPath), mask = try CardCorpusPhotoGeometry.local(maskPath)
    let attributes = try FileManager.default.attributesOfItem(atPath: embeddings.path)
    let maskAttributes = try FileManager.default.attributesOfItem(atPath: mask.path)
    let bytes = (attributes[.size] as? NSNumber)?.intValue ?? 0, maskBytes = (maskAttributes[.size] as? NSNumber)?.intValue ?? 0
    let rowBytes = dimension * 4, count = bytes / rowBytes
    guard count > 0, count <= 2_000_000, bytes % rowBytes == 0, maskBytes == count else { throw CardCorpusPhotoGeometry.fail("Index/mask dimensions differ") }
    let norm = sqrt(query.reduce(0) { $0 + $1 * $1 })
    guard norm.isFinite, norm > 1e-6 else { throw CardCorpusPhotoGeometry.fail("Empty index query") }
    let feature = query.map { Float($0 / norm) }
    let data = try FileHandle(forReadingFrom: embeddings), selection = try FileHandle(forReadingFrom: mask)
    defer { try? data.close(); try? selection.close() }
    let batchRows = max(1, 1024 * 1024 / rowBytes)
    var best: [Hit] = []
    for start in stride(from: 0, to: count, by: batchRows) {
      let rows = min(batchRows, count - start)
      guard let vectors = try data.read(upToCount: rows * rowBytes), vectors.count == rows * rowBytes,
            let allowed = try selection.read(upToCount: rows), allowed.count == rows else { throw CardCorpusPhotoGeometry.fail("Truncated index or mask") }
      try vectors.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
        for row in 0..<rows {
          if allowed[row] == 0 { continue }
          guard allowed[row] == 1 else { throw CardCorpusPhotoGeometry.fail("Invalid language mask") }
          var score = 0.0
          for col in 0..<dimension {
            let bits = UInt32(littleEndian: raw.loadUnaligned(fromByteOffset: (row * dimension + col) * 4, as: UInt32.self))
            score += Double(feature[col] * Float(bitPattern: bits))
          }
          guard score.isFinite else { throw CardCorpusPhotoGeometry.fail("Non-finite index vector") }
          let hit = Hit(index: start + row, similarity: score)
          if best.count < top || better(hit, best[best.count - 1]) {
            best.append(hit); best.sort(by: better)
            if best.count > top { best.removeLast() }
          }
        }
      }
    }
    return best.map { ["index": $0.index, "similarity": $0.similarity] }
  }
}
