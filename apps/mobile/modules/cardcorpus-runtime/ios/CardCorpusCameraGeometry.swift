import CoreGraphics

// The video connection rotates pixels into the same orientation as the preview.
// Vision uses bottom-left coordinates; UI events use top-left, aspect-fill coordinates.
enum CardCorpusCameraGeometry {
  static func project(_ points: [CGPoint], image: CGSize, view: CGSize) -> [[Double]]? {
    guard points.count == 4, image.width > 0, image.height > 0, view.width > 0, view.height > 0 else { return nil }
    let scale = max(view.width / image.width, view.height / image.height)
    let dx = (image.width * scale - view.width) / 2
    let dy = (image.height * scale - view.height) / 2
    let result = points.map { [Double(($0.x * image.width * scale - dx) / view.width), Double(((1 - $0.y) * image.height * scale - dy) / view.height)] }
    guard result.allSatisfy({ $0.allSatisfy { $0.isFinite && $0 >= 0 && $0 <= 1 } }) else { return nil }
    return result
  }
  // Prefer the same physical rectangle while Vision reorders its observations.
  // Without a nearby match retain Vision's confidence order, never stale corners.
  static func select(_ candidates: [[CGPoint]], previous: [CGPoint]?) -> [CGPoint]? {
    guard let first = candidates.first else { return nil }
    guard let previous, previous.count == 4 else { return first }
    let ranked = candidates.filter { $0.count == 4 }.map { points in
      (points, zip(previous, points).map { hypot($0.x - $1.x, $0.y - $1.y) }.max() ?? .infinity)
    }
    if let nearest = ranked.min(by: { $0.1 < $1.1 }), nearest.1 < 0.08 { return nearest.0 }
    return first
  }
  static func valid(_ p: [CGPoint], image: CGSize) -> Bool {
    guard p.count == 4 else { return false }
    let q = p.map { CGPoint(x: $0.x * image.width, y: $0.y * image.height) }
    var cross: [CGFloat] = []; var area: CGFloat = 0
    for i in 0..<4 {
      let a = q[i], b = q[(i+1)%4], c = q[(i+2)%4]
      cross.append((b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x))
      area += a.x*b.y-b.x*a.y
    }
    guard cross.allSatisfy({ $0 > 0 }) || cross.allSatisfy({ $0 < 0 }) else { return false }
    let fraction = abs(area) / (2 * image.width * image.height)
    let edges = (0..<4).map { hypot(q[$0].x-q[($0+1)%4].x, q[$0].y-q[($0+1)%4].y) }
    let w = (edges[0]+edges[2])/2, h = (edges[1]+edges[3])/2
    let ratio = min(w,h)/max(w,h)
    return fraction > 0.035 && fraction < 0.94 && ratio > 0.48 && ratio < 0.88
  }
}
