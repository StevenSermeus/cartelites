import Foundation
import UIKit
import CoreImage
import ImageIO

public enum CardCorpusPhotoGeometry {
  // CIContext is thread-safe and expensive to recreate for every orientation.
  // Keep the renderer, not decoded photos or filter outputs, across scans.
  private static let warpContext = CIContext(options: [.cacheIntermediates: false])
  static func fail(_ message: String) -> NSError { NSError(domain: "CardCorpusRuntime", code: 10, userInfo: [NSLocalizedDescriptionKey: message]) }
  static func local(_ path: String) throws -> URL {
    guard let candidate = path.hasPrefix("file:") ? URL(string:path) : URL(fileURLWithPath:path),
          candidate.isFileURL, candidate.host == nil || candidate.host == "" || candidate.host == "localhost" else {throw fail("Invalid local image URL")}
    let url = candidate.resolvingSymlinksInPath()
    let roots = [FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0],FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0]]
    guard roots.contains(where:{url.path.hasPrefix($0.resolvingSymlinksInPath().path + "/")}) else {throw fail("Image outside application storage")}
    return url
  }
  static func load(_ path: String) throws -> UIImage {
    guard let source=CGImageSourceCreateWithURL(try local(path) as CFURL,nil),
          let cg=CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:4096,kCGImageSourceShouldCacheImmediately:true] as CFDictionary) else {throw fail("Cannot decode image")}
    return UIImage(cgImage:cg,scale:1,orientation:.up)
  }
  // A scan warps and crops the same photo a dozen times; decoding a 12 MP photo each time dominated
  // preprocessing. The scan releases these decoded images when it finishes.
  private static let decodedLock = NSLock()
  private static var decoded: [(key: String, image: UIImage)] = []
  // Rectified crops are only read back by this module during the same scan; encoding and
  // decoding them as PNG cost tens of milliseconds per crop. Keyed by their unique file name.
  private static var warped: [String: UIImage] = [:]
  static func cached(_ path: String) throws -> UIImage {
    let url = try local(path)
    decodedLock.lock()
    if let image = warped[url.lastPathComponent] { decodedLock.unlock(); return image }
    decodedLock.unlock()
    let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
    let key = "\(url.path)|\((attributes[.size] as? NSNumber)?.intValue ?? -1)|\((attributes[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)"
    decodedLock.lock()
    if let index = decoded.firstIndex(where: { $0.key == key }) {
      let entry = decoded.remove(at: index); decoded.append(entry); decodedLock.unlock()
      return entry.image
    }
    decodedLock.unlock()
    let image = try load(path)
    decodedLock.lock(); defer { decodedLock.unlock() }
    decoded.removeAll { $0.key == key }
    decoded.append((key, image))
    if decoded.count > 3 { decoded.removeFirst() }
    return image
  }
  static func warpedImage(_ uri: String) -> UIImage? {
    guard let url = try? local(uri) else { return nil }
    decodedLock.lock(); defer { decodedLock.unlock() }
    return warped[url.lastPathComponent]
  }
  // Memory pressure only drops decoded photos, which are re-read from disk; the crops of a scan
  // in progress exist nowhere else and are released when that scan ends.
  public static func releaseMemory() {
    decodedLock.lock(); defer { decodedLock.unlock() }
    decoded.removeAll()
  }
  public static func releaseScan() {
    decodedLock.lock(); defer { decodedLock.unlock() }
    decoded.removeAll()
    warped.removeAll()
  }
  static func output(_ ext: String) throws -> URL {
    let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("cardcorpus-images")
    try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
    return folder.appendingPathComponent(UUID().uuidString+"."+ext)
  }
  public static func warp(_ path:String,_ corners:[[Double]],_ width:Int,_ height:Int) throws -> [String:Any] {
    guard corners.count==4,corners.allSatisfy({$0.count==2 && $0.allSatisfy(\.isFinite)}),width>0,height>0,width<=2048,height<=2048 else {throw fail("Invalid card corners")}
    let image=try cached(path)
    guard let cg=image.cgImage else {throw fail("Cannot decode image")}
    let source=CIImage(cgImage:cg)
    func point(_ i:Int)->CIVector {CIVector(x:corners[i][0],y:Double(cg.height)-corners[i][1])}
    guard let filter=CIFilter(name:"CIPerspectiveCorrection",parameters:[kCIInputImageKey:source,"inputTopLeft":point(0),"inputTopRight":point(1),"inputBottomRight":point(2),"inputBottomLeft":point(3)]),let corrected=filter.outputImage else {throw fail("Degenerate card corners")}
    guard corrected.extent.width>0,corrected.extent.height>0,let result=warpContext.createCGImage(corrected,from:corrected.extent) else {throw fail("Cannot rectify image")}
    let format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=true
    let rendered=UIGraphicsImageRenderer(size:CGSize(width:width,height:height),format:format).image{_ in UIImage(cgImage:result).draw(in:CGRect(x:0,y:0,width:width,height:height))}
    let target=try output("png")
    decodedLock.lock();warped[target.lastPathComponent]=rendered;decodedLock.unlock()
    return ["uri":target.absoluteString,"width":width,"height":height]
  }
  public static func prepare(_ path:String,_ options:[String:Any]) throws -> [String:Any] {
    let image=try cached(path);let sw=Int(image.size.width),sh=Int(image.size.height)
    let parsed=try CardCorpusImageOptions.parse(options,sourceWidth:sw,sourceHeight:sh)
    let detector=parsed.detector,gray=parsed.gray,channels=parsed.channels
    let width=parsed.width,height=parsed.height,nw=parsed.resizedWidth,nh=parsed.resizedHeight
    let regions=parsed.regions,mean=parsed.mean,std=parsed.std
    var values=[Float](repeating:0,count:parsed.count)
    for (batch,region) in regions.enumerated() {
      guard region.count==4,region.allSatisfy(\.isFinite),region[2]>0,region[3]>0 else {throw fail("Invalid crop region")}
      var left=region[0]*Double(sw),top=region[1]*Double(sh),rw=region[2]*Double(sw),rh=region[3]*Double(sh)
      if parsed.centerCrop {let side=min(rw,rh);left+=(rw-side)/2;top+=(rh-side)/2;rw=side;rh=side}
      let format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=true
      let bitmap=UIGraphicsImageRenderer(size:CGSize(width:width,height:height),format:format).image { context in
        UIColor(white:detector ? 114.0/255:0.5,alpha:1).setFill();context.fill(CGRect(x:0,y:0,width:width,height:height))
        let actualWidth=parsed.preserveAspect ? min(width,max(16,Int((Double(height)*rw/rh).rounded()))):width
        let dw=Double(detector ? nw:actualWidth),dh=Double(detector ? nh:height)
        context.cgContext.interpolationQuality = .high
        context.cgContext.clip(to:CGRect(x:0,y:0,width:dw,height:dh))
        image.draw(in:CGRect(x:-left*dw/rw,y:-top*dh/rh,width:Double(sw)*dw/rw,height:Double(sh)*dh/rh))
      }
      guard let cg=bitmap.cgImage else {throw fail("Cannot render tensor")}
      var pixels=[UInt8](repeating:0,count:width*height*4)
      let rendered:Bool=pixels.withUnsafeMutableBytes { raw in
        guard let context=CGContext(data:raw.baseAddress,width:width,height:height,bitsPerComponent:8,bytesPerRow:width*4,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else {return false}
        context.draw(cg,in:CGRect(x:0,y:0,width:width,height:height));return true
      }
      guard rendered else {throw fail("Cannot read pixels")}
      for i in 0..<(width*height) {for c in 0..<channels {let v=gray ? (0.299*Double(pixels[i*4])+0.587*Double(pixels[i*4+1])+0.114*Double(pixels[i*4+2]))/255:Double(pixels[i*4+c])/255;values[(batch*channels+c)*width*height+i]=Float((v-mean[c])/std[c])}}
    }
    let target=try output("f32");try values.withUnsafeBytes {try Data($0).write(to:target)}
    var result:[String:Any]=["uri":target.absoluteString,"shape":[regions.count,channels,height,width],"width":sw,"height":sh]
    if detector {result["gainX"]=Double(nw)/Double(sw);result["gainY"]=Double(nh)/Double(sh)}
    return result
  }
}
