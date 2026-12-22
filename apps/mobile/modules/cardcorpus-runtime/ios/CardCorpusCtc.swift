import Foundation

/// Native port of `ctcScoring.ts`: the same scaled forward algorithm with the same
/// log-domain fallback. Hermes interprets these loops roughly fifty times slower.
public enum CardCorpusCtc {
  /// Best log-likelihood over every strip and spelling, one value per group.
  public static func score(_ path: String, _ shape: [Int], _ charset: String, _ groups: [[String]]) throws -> [Double] {
    guard shape.count == 3, shape.allSatisfy({ $0 > 0 }) else { throw CardCorpusPhotoGeometry.fail("Dimensions CTC invalides") }
    let batch = shape[0], frames = shape[1], classes = shape[2]
    let alphabet = Array(charset.utf16)
    guard classes == alphabet.count + 1 else { throw CardCorpusPhotoGeometry.fail("Alphabet CTC incompatible") }
    let data = try Data(contentsOf: try CardCorpusPhotoGeometry.local(path))
    guard data.count == batch * frames * classes * 4 else { throw CardCorpusPhotoGeometry.fail("Dimensions CTC invalides") }
    let logits: [Float] = data.withUnsafeBytes { raw in
      (0..<(batch * frames * classes)).map { Float(bitPattern: UInt32(littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 4, as: UInt32.self))) }
    }
    var probabilities = [Double](repeating: 0, count: logits.count)
    for frame in 0..<(batch * frames) {
      let offset = frame * classes
      var maximum = -Double.infinity
      for c in 0..<classes { maximum = max(maximum, Double(logits[offset + c])) }
      guard maximum.isFinite else { throw CardCorpusPhotoGeometry.fail("Logits CTC invalides") }
      var sum = 0.0
      for c in 0..<classes {
        let value = Double(logits[offset + c])
        guard value.isFinite else { throw CardCorpusPhotoGeometry.fail("Logits CTC invalides") }
        probabilities[offset + c] = exp(value - maximum)
        sum += probabilities[offset + c]
      }
      for c in 0..<classes { probabilities[offset + c] /= sum }
    }
    let stride = frames * classes
    func tokens(_ text: [UInt16]) -> [Int]? {
      var result = [Int](repeating: 0, count: text.count * 2 + 1)
      for (i, character) in text.enumerated() {
        guard let index = alphabet.firstIndex(of: character) else { return nil }
        result[i * 2 + 1] = index + 1
      }
      return result
    }
    func logAdd(_ a: Double, _ b: Double) -> Double {
      if a == -.infinity { return b }
      if b == -.infinity { return a }
      let m = max(a, b)
      return m + log(exp(a - m) + exp(b - m))
    }
    func logDomain(_ strip: Int, _ target: [Int]) -> Double {
      let base = strip * stride
      var previous = [Double](repeating: -.infinity, count: target.count)
      previous[0] = 0
      for t in 0..<frames {
        let at = base + t * classes
        var maximum = -Double.infinity
        for c in 0..<classes { maximum = max(maximum, Double(logits[at + c])) }
        var z = 0.0
        for c in 0..<classes { z += exp(Double(logits[at + c]) - maximum) }
        z = maximum + log(z)
        var next = [Double](repeating: -.infinity, count: target.count)
        for s in 0..<target.count {
          var value = previous[s]
          if s > 0 { value = logAdd(value, previous[s - 1]) }
          if s > 1 && target[s] != 0 && target[s] != target[s - 2] { value = logAdd(value, previous[s - 2]) }
          next[s] = value + Double(logits[at + target[s]]) - z
        }
        previous = next
      }
      return logAdd(previous[previous.count - 1], previous[previous.count - 2])
    }
    return groups.map { spellings in
      var best = -Double.infinity
      for spelling in spellings {
        let text = Array(spelling.utf16)
        guard !text.isEmpty, let target = tokens(text) else { continue }
        var minimumFrames = text.count
        for i in 1..<max(1, text.count) where text[i] == text[i - 1] { minimumFrames += 1 }
        if minimumFrames > frames { continue }
        let states = target.count
        let canSkip = (0..<states).map { $0 > 1 && target[$0] != 0 && target[$0] != target[$0 - 2] }
        var previous = [Double](repeating: 0, count: states), next = [Double](repeating: 0, count: states)
        for strip in 0..<batch {
          for s in 0..<states { previous[s] = 0 }
          previous[0] = 1
          var logScale = 0.0, underflow = false, exhausted = false
          for frame in 0..<frames {
            let offset = strip * stride + frame * classes
            var scale = 0.0
            for state in 0..<states {
              var value = previous[state]
              if state > 0 { value += previous[state - 1] }
              if canSkip[state] { value += previous[state - 2] }
              let before = value
              value *= probabilities[offset + target[state]]
              if before > 0 && value == 0 { underflow = true }
              next[state] = value
              scale = max(scale, value)
            }
            if scale == 0 { exhausted = true; break }
            for state in 0..<states { next[state] /= scale }
            logScale += log(scale)
            swap(&previous, &next)
          }
          let score: Double
          if exhausted { score = logDomain(strip, target) }
          else {
            let terminal = previous[states - 1] + (states > 1 ? previous[states - 2] : 0)
            score = terminal == 0 || underflow ? logDomain(strip, target) : logScale + log(terminal)
          }
          best = max(best, score)
        }
      }
      return best
    }
  }
}
