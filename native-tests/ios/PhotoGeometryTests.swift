import XCTest
import UIKit
import ImageIO
import CoreImage

final class PhotoGeometryTests: XCTestCase {
  private var files=[URL]()
  override func tearDown() { for url in files {try? FileManager.default.removeItem(at:url)}; files=[] }
  private func fixture(orientation:Int=1) throws -> URL {
    let format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=true
    let image=UIGraphicsImageRenderer(size:CGSize(width:40,height:60),format:format).image {context in
      UIColor.red.setFill();context.fill(CGRect(x:0,y:0,width:40,height:30))
      UIColor.blue.setFill();context.fill(CGRect(x:0,y:30,width:40,height:30))
    }
    let url=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent(UUID().uuidString+".jpg");files.append(url)
    let destination=CGImageDestinationCreateWithURL(url as CFURL,"public.jpeg" as CFString,1,nil)!
    CGImageDestinationAddImage(destination,image.cgImage!,[kCGImagePropertyOrientation:orientation] as CFDictionary)
    XCTAssertTrue(CGImageDestinationFinalize(destination));return url
  }
  private func tensor(_ url:URL) throws -> ([Float],[String:Any]) {
    let result=try CardCorpusPhotoGeometry.prepare(url.absoluteString,["width":40,"height":60])
    let target=URL(string:result["uri"] as! String)!;files.append(target)
    let data=try Data(contentsOf:target)
    let floats=data.withUnsafeBytes { Array($0.bindMemory(to:Float.self)) }
    return(floats,result)
  }
  func testTopAndBottomAreNotVerticallyFlipped() throws {
    let (values,_)=try tensor(fixture());let n=40*60
    XCTAssertGreaterThan(values[10*40+20],0.9)
    XCTAssertLessThan(values[2*n+10*40+20],0.1)
    XCTAssertGreaterThan(values[2*n+50*40+20],0.9)
  }
  func testExifRotationChangesDimensions() throws {
    let (_,result)=try tensor(fixture(orientation:6))
    XCTAssertEqual(result["width"] as? Int,60);XCTAssertEqual(result["height"] as? Int,40)
  }
  func testIdentityWarpPreservesCorners() throws {
    let source=try fixture();let result=try CardCorpusPhotoGeometry.warp(source.absoluteString,[[0,0],[40,0],[40,60],[0,60]],40,60)
    let url=URL(string:result["uri"] as! String)!
    let (values,_)=try tensor(url)
    XCTAssertGreaterThan(values[10*40+20],0.9)
    XCTAssertGreaterThan(values[2*40*60+50*40+20],0.9)
  }
  func testLocalFileURLFormsAndEscapedSpaces() throws {
    let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0]
    let url=folder.appendingPathComponent("card corpus fixture.jpg")
    let full=url.absoluteString
    XCTAssertEqual(try CardCorpusPhotoGeometry.local(full).path,url.path)
    XCTAssertEqual(try CardCorpusPhotoGeometry.local("file:"+url.path.replacingOccurrences(of:" ",with:"%20")).path,url.path)
    XCTAssertThrowsError(try CardCorpusPhotoGeometry.local("file://[invalid"))
    XCTAssertThrowsError(try CardCorpusPhotoGeometry.local("file://remote.invalid/tmp/image.jpg"))
  }
  func testRejectsOutsideApplicationStorage() throws {
    XCTAssertThrowsError(try CardCorpusPhotoGeometry.prepare("/etc/hosts",["width":40,"height":60]))
  }
  private func legacyWarp(_ path:String,_ corners:[[Double]],_ width:Int,_ height:Int) throws -> [String:Any] {
    guard corners.count==4,corners.allSatisfy({$0.count==2 && $0.allSatisfy(\.isFinite)}),width>0,height>0,width<=2048,height<=2048 else {throw CardCorpusPhotoGeometry.fail("Invalid card corners")}
    let image=try CardCorpusPhotoGeometry.load(path)
    guard let cg=image.cgImage else {throw CardCorpusPhotoGeometry.fail("Cannot decode image")}
    let source=CIImage(cgImage:cg)
    func point(_ i:Int)->CIVector {CIVector(x:corners[i][0],y:Double(cg.height)-corners[i][1])}
    guard let filter=CIFilter(name:"CIPerspectiveCorrection",parameters:[kCIInputImageKey:source,"inputTopLeft":point(0),"inputTopRight":point(1),"inputBottomRight":point(2),"inputBottomLeft":point(3)]),let corrected=filter.outputImage else {throw CardCorpusPhotoGeometry.fail("Degenerate card corners")}
    guard corrected.extent.width>0,corrected.extent.height>0,let result=CIContext().createCGImage(corrected,from:corrected.extent) else {throw CardCorpusPhotoGeometry.fail("Cannot rectify image")}
    let format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=true
    let rendered=UIGraphicsImageRenderer(size:CGSize(width:width,height:height),format:format).image{_ in UIImage(cgImage:result).draw(in:CGRect(x:0,y:0,width:width,height:height))}
    let target=try CardCorpusPhotoGeometry.output("png");guard let data=rendered.pngData() else {throw CardCorpusPhotoGeometry.fail("Cannot write rectified image")};try data.write(to:target)
    return ["uri":target.absoluteString,"width":width,"height":height]
  }

  // Synthetic image, identical file and corners in every iteration. Not a scan benchmark.
  func testWarpColdWarmLatency() throws {
    let format=UIGraphicsImageRendererFormat(); format.scale=1; format.opaque=true
    let image=UIGraphicsImageRenderer(size:CGSize(width:1200,height:1600),format:format).image { context in
      for y in stride(from:0,to:1600,by:40) {
        UIColor(red:CGFloat(y % 255)/255,green:0.4,blue:0.7,alpha:1).setFill()
        context.fill(CGRect(x:0,y:y,width:1200,height:40))
      }
    }
    let source=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent(UUID().uuidString+".png")
    files.append(source); try image.pngData()!.write(to:source)
    var reference:Data?
    var times=[Double](), legacyTimes=[Double]()
    for iteration in 0..<9 {
      for reused in (iteration % 2 == 0 ? [false,true] : [true,false]) {
      try autoreleasepool {
        let start=ProcessInfo.processInfo.systemUptime
        let corners: [[Double]] = [[100,100],[1100,120],[1080,1500],[120,1480]]
        let result=try reused ? CardCorpusPhotoGeometry.warp(source.path,corners,384,536) : legacyWarp(source.path,corners,384,536)
        let elapsed=(ProcessInfo.processInfo.systemUptime-start)*1000
        if reused { times.append(elapsed) } else { legacyTimes.append(elapsed) }
        let uri=result["uri"] as! String
        let bytes=try XCTUnwrap(reused ? CardCorpusPhotoGeometry.warpedImage(uri)?.pngData() : Data(contentsOf:URL(string:uri)!))
        if let reference=reference { XCTAssertEqual(bytes,reference) } else { reference=bytes }
        if !reused { try FileManager.default.removeItem(at:URL(string:uri)!) }
      }
    }
    }
    // Compare against the original per-call CIContext path, byte for byte.
    let cg=try CardCorpusPhotoGeometry.load(source.path).cgImage!
    let filter=CIFilter(name:"CIPerspectiveCorrection",parameters:[kCIInputImageKey:CIImage(cgImage:cg),"inputTopLeft":CIVector(x:100,y:1500),"inputTopRight":CIVector(x:1100,y:1480),"inputBottomRight":CIVector(x:1080,y:100),"inputBottomLeft":CIVector(x:120,y:120)])!
    let corrected=filter.outputImage!
    let legacy=CIContext().createCGImage(corrected,from:corrected.extent)!
    let expected=UIGraphicsImageRenderer(size:CGSize(width:384,height:536),format:format).image { _ in
      UIImage(cgImage:legacy).draw(in:CGRect(x:0,y:0,width:384,height:536))
    }
    XCTAssertEqual(reference,expected.pngData(),"Reused context must preserve original pixels")
    print("WARP_LATENCY_REPORT " + String(data:try JSONSerialization.data(withJSONObject:["device":"simulator unless run on physical destination","input":"synthetic 1200x1600 PNG","output":"384x536 PNG","firstReusedMs":times[0],"reusedWarmMs":Array(times.dropFirst()),"firstLegacyMs":legacyTimes[0],"legacyWarmMs":Array(legacyTimes.dropFirst())],options:[.sortedKeys]),encoding:.utf8)!)
  }

}
