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
  static func output(_ ext: String) throws -> URL {
    let folder=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("cardcorpus-images")
    try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
    return folder.appendingPathComponent(UUID().uuidString+"."+ext)
  }
  public static func warp(_ path:String,_ corners:[[Double]],_ width:Int,_ height:Int) throws -> [String:Any] {
    guard corners.count==4,corners.allSatisfy({$0.count==2 && $0.allSatisfy(\.isFinite)}),width>0,height>0,width<=2048,height<=2048 else {throw fail("Invalid card corners")}
    let image=try load(path)
    guard let cg=image.cgImage else {throw fail("Cannot decode image")}
    let source=CIImage(cgImage:cg)
    func point(_ i:Int)->CIVector {CIVector(x:corners[i][0],y:Double(cg.height)-corners[i][1])}
    guard let filter=CIFilter(name:"CIPerspectiveCorrection",parameters:[kCIInputImageKey:source,"inputTopLeft":point(0),"inputTopRight":point(1),"inputBottomRight":point(2),"inputBottomLeft":point(3)]),let corrected=filter.outputImage else {throw fail("Degenerate card corners")}
    guard corrected.extent.width>0,corrected.extent.height>0,let result=warpContext.createCGImage(corrected,from:corrected.extent) else {throw fail("Cannot rectify image")}
    let format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=true
    let rendered=UIGraphicsImageRenderer(size:CGSize(width:width,height:height),format:format).image{_ in UIImage(cgImage:result).draw(in:CGRect(x:0,y:0,width:width,height:height))}
    let target=try output("png");guard let data=rendered.pngData() else {throw fail("Cannot write rectified image")};try data.write(to:target)
    return ["uri":target.absoluteString,"width":width,"height":height]
  }
  public static func prepare(_ path:String,_ options:[String:Any]) throws -> [String:Any] {
    let image=try load(path);let sw=Int(image.size.width),sh=Int(image.size.height)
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
