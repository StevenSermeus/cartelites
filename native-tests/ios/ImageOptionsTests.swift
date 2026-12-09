import XCTest

final class ImageOptionsTests: XCTestCase {
  func testJavaScriptDoubleDimensionsMatchNativeIntegerDimensions() throws {
    let js: [String: Any] = ["width": Double(224), "height": Double(224), "mean": [0.485,0.456,0.406], "std": [0.229,0.224,0.225], "centerCrop": true]
    // Regression: Expo 58 getAny returns Double; this was silently converted to 0.
    XCTAssertNil(js["width"] as? Int)
    let value = try CardCorpusImageOptions.parse(js, sourceWidth: 384, sourceHeight: 536)
    XCTAssertEqual(value.width,224);XCTAssertEqual(value.height,224)
    XCTAssertEqual(value.mean,[0.485,0.456,0.406]);XCTAssertTrue(value.centerCrop)
    let native = try CardCorpusImageOptions.parse(["width":224,"height":224], sourceWidth:384,sourceHeight:536)
    XCTAssertEqual(value.count,native.count)
  }
  func testAllProductionTensorShapesThroughDoubleDictionary() throws {
    for (width,height,gray,batch) in [(224,224,false,1),(448,80,false,1),(448,176,false,1),(384,48,true,180),(384,48,true,90),(320,448,false,1),(480,670,true,1)] {
      let regions = Array(repeating: [Double(0),Double(0),Double(1),Double(1)], count:batch)
      let value = try CardCorpusImageOptions.parse(["width":Double(width),"height":Double(height),"gray":gray,"regions":regions],sourceWidth:960,sourceHeight:1340)
      XCTAssertEqual(value.count,batch*(gray ? 1:3)*width*height)
    }
    let detector = try CardCorpusImageOptions.parse(["detector":true],sourceWidth:2250,sourceHeight:3000)
    XCTAssertEqual(detector.width,960);XCTAssertEqual(detector.height,1280)
  }
  func testNSNumberAndHydratedOptionalArrayElements() throws {
    // JavaScriptValue.getAny array hydration appends `(try? getAny()) as Any`.
    let region:[Any] = [0.0,0.0,1.0,1.0].map { Optional<Any>.some($0) as Any }
    let value = try CardCorpusImageOptions.parse(["width":NSNumber(value:384),"height":NSNumber(value:48),"gray":true,"regions":[Optional<Any>.some(region) as Any]],sourceWidth:960,sourceHeight:1340)
    XCTAssertEqual(value.regions,[[0,0,1,1]]);XCTAssertEqual(value.channels,1)
  }
  func testInvalidDimensionsReportFieldInsteadOfSilentlyDefaulting() {
    let invalidValues: [Any] = [Double(0),Double(224.5),Double.infinity,Double.nan,Double(4096),"224",true,NSNull()]
    for invalid in invalidValues {
      XCTAssertThrowsError(try CardCorpusImageOptions.parse(["width":invalid,"height":Double(224)],sourceWidth:384,sourceHeight:536)) { error in
        XCTAssertTrue(error.localizedDescription.contains("'width'"),error.localizedDescription)
      }
    }
  }
  func testMalformedArraysDoNotFallBackToWrongNormalization() {
    XCTAssertThrowsError(try CardCorpusImageOptions.parse(["width":224.0,"height":224.0,"mean":["bad",0.4,0.5]],sourceWidth:384,sourceHeight:536))
    XCTAssertThrowsError(try CardCorpusImageOptions.parse(["width":384.0,"height":48.0,"gray":true,"std":[0.0]],sourceWidth:960,sourceHeight:1340))
    XCTAssertThrowsError(try CardCorpusImageOptions.parse(["width":384.0,"height":48.0,"regions":"bad"],sourceWidth:960,sourceHeight:1340))
  }
}
