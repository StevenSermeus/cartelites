import XCTest

final class ParityTests: XCTestCase {
  func check(_ index: Int) throws {
    let fm = FileManager.default
    let source = Bundle(for: Self.self).resourceURL!.appendingPathComponent("cardcorpus-native")
    let root = fm.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("parity-\(UUID().uuidString)")
    try fm.copyItem(at: source, to: root)
    defer { try? fm.removeItem(at: root) }
    let fixtures = root.appendingPathComponent("fixtures")
    let manifest = try JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("manifest.json"))) as! [[String: Any]]
    let item = manifest[index]
    let outputs = try CardCorpusTensorRunner.runTensor(modelPath: root.appendingPathComponent("models/" + (item["model"] as! String)).path, inputPath: fixtures.appendingPathComponent(item["input"] as! String).path, shape: item["shape"] as! [Int], inputName: item["inputName"] as! String)
    defer {
      for uri in Set(outputs.compactMap { $0["uri"] as? String }) {
        if let url = URL(string: uri) { try? fm.removeItem(at: url.deletingLastPathComponent()) }
      }
    }
    let expected = item["outputs"] as! [[String: Any]]
    XCTAssertEqual(Set(outputs.map { $0["name"] as! String }), Set(expected.map { $0["name"] as! String }))
    for e in expected {
      let o = try XCTUnwrap(outputs.first { ($0["name"] as? String) == (e["name"] as? String) })
      XCTAssertEqual((o["shape"] as! [NSNumber]).map(\.intValue), e["shape"] as! [Int])
      let url = URL(string: o["uri"] as! String)!
      func floats(_ url: URL) throws -> [Float] {
        let d = try Data(contentsOf: url)
        XCTAssertEqual(d.count % 4, 0)
        return stride(from: 0, to: d.count, by: 4).map { offset in
          Float(bitPattern: UInt32(d[offset]) | UInt32(d[offset+1]) << 8 | UInt32(d[offset+2]) << 16 | UInt32(d[offset+3]) << 24)
        }
      }
      let a = try floats(url), b = try floats(fixtures.appendingPathComponent(e["file"] as! String))
      XCTAssertEqual(a.count, b.count)
      XCTAssertEqual(a.count, (e["shape"] as! [Int]).reduce(1, *))
      XCTAssertTrue(a.allSatisfy(\.isFinite)); XCTAssertTrue(b.allSatisfy(\.isFinite))
      var dot = 0.0, aa = 0.0, bb = 0.0, maxError = 0.0
      for (x,y) in zip(a,b) { let x=Double(x), y=Double(y); dot += x*y; aa += x*x; bb += y*y; maxError=max(maxError,abs(x-y)) }
      let cosine = dot / sqrt(aa*bb)
      print("PARITY \(item["model"]!) \(e["name"]!) shape=\(e["shape"]!) cosine=\(cosine) maxAbsError=\(maxError)")
      XCTAssertTrue(cosine > 0.9999 || maxError < 1e-5)
    }
  }
  func testCornerReader() throws { try check(0) }
  func testDetector() throws { try check(1) }
  func testLanguageClassifier() throws { try check(2) }
  func testMatcher() throws { try check(3) }
  func testNumberReader() throws { try check(4) }
  func testPicker() throws { try check(5) }
}
