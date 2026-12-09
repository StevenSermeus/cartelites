import XCTest
import UIKit
import Vision

final class CameraGeometryTests: XCTestCase {
  func testSelectionKeepsNearbyCardWhenVisionChangesOrdering() throws {
    let card = [CGPoint(x:0.2,y:0.8),CGPoint(x:0.6,y:0.8),CGPoint(x:0.6,y:0.2),CGPoint(x:0.2,y:0.2)]
    let nearby = card.map { CGPoint(x:$0.x+0.01,y:$0.y) }
    let other = card.map { CGPoint(x:$0.x+0.25,y:$0.y) }
    XCTAssertEqual(CardCorpusCameraGeometry.select([other,nearby],previous:card),nearby)
    XCTAssertEqual(CardCorpusCameraGeometry.select([other],previous:card),other)
    XCTAssertEqual(CardCorpusCameraGeometry.select([other,nearby],previous:nil),other)
    XCTAssertNil(CardCorpusCameraGeometry.select([],previous:card))
  }

  func testPortraitAspectFillProjection() throws {
    let p = [CGPoint(x:0.25,y:0.8),CGPoint(x:0.75,y:0.8),CGPoint(x:0.75,y:0.2),CGPoint(x:0.25,y:0.2)]
    let result = try XCTUnwrap(CardCorpusCameraGeometry.project(p,image:CGSize(width:1080,height:1920),view:CGSize(width:390,height:600)))
    XCTAssertEqual(result[0][0],0.25,accuracy:0.0001)
    XCTAssertEqual(result[0][1],0.1533333,accuracy:0.0001)
    XCTAssertEqual(result[2][1],0.8466667,accuracy:0.0001)
  }
  func testLandscapeAspectFillProjection() throws {
    let p = [CGPoint(x:0.3,y:0.8),CGPoint(x:0.7,y:0.8),CGPoint(x:0.7,y:0.2),CGPoint(x:0.3,y:0.2)]
    let result = try XCTUnwrap(CardCorpusCameraGeometry.project(p,image:CGSize(width:1920,height:1080),view:CGSize(width:600,height:390)))
    XCTAssertEqual(result[0][0],0.2688889,accuracy:0.0001)
    XCTAssertEqual(result[0][1],0.2,accuracy:0.0001)
  }
  func testClippedAndDegenerateQuadsAreRejected() {
    XCTAssertNil(CardCorpusCameraGeometry.project([CGPoint(x:0,y:1)],image:CGSize(width:1920,height:1080),view:CGSize(width:390,height:600)))
    XCTAssertFalse(CardCorpusCameraGeometry.valid(Array(repeating:.zero,count:4),image:CGSize(width:100,height:100)))
    XCTAssertFalse(CardCorpusCameraGeometry.valid([CGPoint(x:0.1,y:0.1),CGPoint(x:0.9,y:0.9),CGPoint(x:0.1,y:0.9),CGPoint(x:0.9,y:0.1)],image:CGSize(width:100,height:100)))
  }
  func testVisionLandscapeFixture() throws {
    let size = CGSize(width:960,height:720)
    let image = UIGraphicsImageRenderer(size:size).image { ctx in
      UIColor.black.setFill(); ctx.fill(CGRect(origin:.zero,size:size))
      UIColor.white.setFill(); ctx.fill(CGRect(x:220,y:180,width:504,height:360))
    }
    let request = VNDetectRectanglesRequest(); request.minimumConfidence=0.55; request.maximumObservations=8; request.quadratureTolerance=25; request.minimumAspectRatio=0.45; request.maximumAspectRatio=0.9
    try VNImageRequestHandler(cgImage:try XCTUnwrap(image.cgImage),orientation:.up).perform([request])
    let card=try XCTUnwrap(request.results?.first)
    let points=[card.topLeft,card.topRight,card.bottomRight,card.bottomLeft]
    XCTAssertTrue(CardCorpusCameraGeometry.valid(points,image:size))
    let projected=try XCTUnwrap(CardCorpusCameraGeometry.project(points,image:size,view:CGSize(width:480,height:360)))
    XCTAssertEqual(projected[0][0],220.0/960,accuracy:0.015)
    XCTAssertEqual(projected[0][1],0.25,accuracy:0.015)
  }
  func testVisionCardAndBlankFixtures() throws {
    for hasCard in [true,false] {
      let image=UIGraphicsImageRenderer(size:CGSize(width:720,height:960)).image { ctx in
        UIColor.black.setFill(); ctx.fill(CGRect(x:0,y:0,width:720,height:960))
        if hasCard { UIColor.white.setFill(); ctx.fill(CGRect(x:180,y:220,width:360,height:504)) }
      }
      let request=VNDetectRectanglesRequest(); request.minimumConfidence=0.55; request.maximumObservations=8; request.quadratureTolerance=25; request.minimumAspectRatio=0.45; request.maximumAspectRatio=0.9; request.minimumSize=0.12
      try VNImageRequestHandler(cgImage:try XCTUnwrap(image.cgImage),orientation:.up).perform([request])
      let valid=(request.results ?? []).filter { CardCorpusCameraGeometry.valid([$0.topLeft,$0.topRight,$0.bottomRight,$0.bottomLeft],image:CGSize(width:720,height:960)) }
      XCTAssertEqual(!valid.isEmpty,hasCard)
      if let card=valid.first {
        let projected=try XCTUnwrap(CardCorpusCameraGeometry.project([card.topLeft,card.topRight,card.bottomRight,card.bottomLeft],image:CGSize(width:720,height:960),view:CGSize(width:360,height:480)))
        XCTAssertEqual(projected[0][0],0.25,accuracy:0.015)
        XCTAssertEqual(projected[0][1],220.0/960,accuracy:0.015)
      }
    }
  }
}
