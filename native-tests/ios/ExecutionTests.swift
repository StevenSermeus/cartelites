import XCTest

final class ExecutionTests: XCTestCase {
  override func tearDown() { try? CardCorpusTensorRunner.configureExecution("cpu") }

  func testExecutionPolicyAndInvalidMode() throws {
    try CardCorpusTensorRunner.configureExecution("cpu")
    XCTAssertEqual(CardCorpusTensorRunner.getExecutionDiagnostics()["mode"] as? String, "cpu")
    XCTAssertThrowsError(try CardCorpusTensorRunner.configureExecution("gpu"))
    XCTAssertEqual(CardCorpusTensorRunner.getExecutionDiagnostics()["mode"] as? String, "cpu")
    try CardCorpusTensorRunner.configureExecution("auto")
    XCTAssertEqual(CardCorpusTensorRunner.getExecutionDiagnostics()["cachedSessions"] as? Int, 0)
  }

  func testAllModelsCPUAndCoreMLColdWarm() throws {
    let fm = FileManager.default
    let source = Bundle(for: Self.self).resourceURL!.appendingPathComponent("cardcorpus-native")
    let root = fm.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("execution-\(UUID().uuidString)")
    try fm.copyItem(at: source, to: root)
    defer { try? fm.removeItem(at: root) }
    let fixtures = root.appendingPathComponent("fixtures")
    let manifest = try JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appendingPathComponent("manifest.json"))) as! [[String: Any]]
    var report = [[String: Any]]()
    func read(_ uri: String) throws -> [Float] {
      let data = try Data(contentsOf: URL(string: uri)!)
      return data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    }
    for item in manifest {
      let name = item["model"] as! String
      var baseline = [String: [Float]]()
      var baselineShapes = [String: [Int]]()
      for mode in ["cpu", "accelerated"] {
        try CardCorpusTensorRunner.configureExecution(mode)
        for iteration in 0..<2 {
          let start = ProcessInfo.processInfo.systemUptime
          let outputs = try CardCorpusTensorRunner.runTensor(
            modelPath: root.appendingPathComponent("models/" + name).path,
            inputPath: fixtures.appendingPathComponent(item["input"] as! String).path,
            shape: item["shape"] as! [Int], inputName: item["inputName"] as! String)
          let elapsed = (ProcessInfo.processInfo.systemUptime - start) * 1000
          var comparisons = [[String: Any]]()
          for output in outputs {
            let outputName = output["name"] as! String
            let shape = (output["shape"] as! [NSNumber]).map(\.intValue)
            let values = try read(output["uri"] as! String)
            XCTAssertTrue(values.allSatisfy(\.isFinite))
            if mode == "cpu" && iteration == 0 { baseline[outputName] = values; baselineShapes[outputName] = shape }
            let expected = try XCTUnwrap(baseline[outputName])
            XCTAssertEqual(shape, baselineShapes[outputName]); XCTAssertEqual(values.count, expected.count)
            var dot = 0.0, aa = 0.0, bb = 0.0, maxError = 0.0
            for (x,y) in zip(values,expected) {
              let x=Double(x), y=Double(y); dot += x*y; aa += x*x; bb += y*y; maxError=max(maxError,abs(x-y))
            }
            let cosine = aa > 0 && bb > 0 ? dot / sqrt(aa*bb) : (maxError == 0 ? 1 : 0)
            let passed = cosine > 0.9999 || maxError < 0.0001
            XCTAssertTrue(passed, "\(name) \(mode) \(outputName): cosine=\(cosine), error=\(maxError)")
            comparisons.append(["name":outputName,"shape":shape,"cosine":cosine,"maxAbsError":maxError,"passed":passed])
          }
          for folder in Set(outputs.map { URL(string:$0["uri"] as! String)!.deletingLastPathComponent() }) { try? fm.removeItem(at:folder) }
          let diagnostics = CardCorpusTensorRunner.getExecutionDiagnostics()
          XCTAssertLessThanOrEqual(diagnostics["cachedSessions"] as! Int, 2)
          XCTAssertLessThanOrEqual(diagnostics["cachedModelBytes"] as! Int64, 128 * 1024 * 1024)
          let detail = try XCTUnwrap((diagnostics["models"] as? [[String:Any]])?.last)
          if iteration == 1 { XCTAssertEqual(detail["cacheHit"] as? Bool, true) }
          XCTAssertEqual(detail["hardwareAccelerationObserved"] as? Bool, false)
          let total = try XCTUnwrap(detail["totalNativeMs"] as? Double)
          for key in ["queueWaitMs", "inputReadMs", "outputWriteMs", "tensorSetupMs", "sessionLoadMs", "lastRunMs"] {
            let milliseconds = try XCTUnwrap(detail[key] as? Double)
            XCTAssertGreaterThanOrEqual(milliseconds, 0)
            XCTAssertLessThanOrEqual(milliseconds, total)
          }
          report.append(["model":name,"mode":mode,"run":iteration == 0 ? "cold" : "warm", "elapsedMs":elapsed,"diagnostics":diagnostics,"outputs":comparisons])
        }
      }
    }
    let bytes = try JSONSerialization.data(withJSONObject: report, options: [.sortedKeys])
    print("EXECUTION_REPORT " + String(data:bytes,encoding:.utf8)!)
    let attachment = XCTAttachment(data:bytes,uniformTypeIdentifier:"public.json")
    attachment.name = "cpu-coreml-cold-warm.json"; attachment.lifetime = .keepAlways; add(attachment)
  }
}
