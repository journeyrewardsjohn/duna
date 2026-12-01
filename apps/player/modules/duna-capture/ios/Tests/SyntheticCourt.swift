import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers
import simd

@testable import DunaCaptureEngine

/// Small deterministic random source so every test run sees the same scene.
struct SeededRandom {
  private var state: UInt64

  init(seed: UInt64) {
    state = seed &* 0x9E37_79B9_7F4A_7C15 | 1
  }

  mutating func next() -> Double {
    state ^= state << 13
    state ^= state >> 7
    state ^= state << 17
    return Double(state % 1_000_000) / 1_000_000
  }

  mutating func range(_ low: Double, _ high: Double) -> Double {
    low + (high - low) * next()
  }
}

/// Draws a sand court the way a phone sees a real one. The details are taken
/// from real club footage, because the first detector was tuned on tidy
/// scenes and failed on real ones:
/// - boundary lines are thin dark straps, partly buried, never visible end
///   to end;
/// - the sand is churned, full of short dark marks;
/// - the posts are wide and stand well outside the sidelines, and the net is
///   longer than the court is wide;
/// - there is a bright curb around the sand, with grass and trees beyond it,
///   and a neighbouring court's line in view.
struct SyntheticScene {
  /// Rendered size. The detector works on half of this, as it does on a
  /// phone, and uses the full size for faint far lines.
  var width = 1920
  var height = 1080
  var fieldOfView = 68.4
  var cameraHeight = 1.7
  /// Degrees the lens looks down.
  var pitch = 2.0
  var roll = 0.0
  /// Court centre on the ground: metres right of and ahead of the camera.
  var centre = SIMD2<Double>(0.4, 13.5)
  /// Degrees the court's length is turned away from straight ahead.
  var yaw = 0.0
  var size = CourtSize.short
  var netHeight = 2.43
  /// Features left out, as if buried or out of use.
  var hidden: Set<String> = []
  var drawCourt = true
  var curb = true
  var players = 3
  var balls = 6
  /// Share of each strap that is under the sand.
  var buried = 0.2
  var seed: UInt64 = 7
  var noise = 4.0

  var intrinsics: CameraIntrinsics {
    .fromFieldOfView(degrees: fieldOfView, width: Double(width), height: Double(height))
  }

  /// Gravity as the camera sees it for this tilt.
  var gravity: SIMD3<Double> {
    let pitchRadians = pitch * .pi / 180
    let rollRadians = roll * .pi / 180
    return SIMD3(
      sin(rollRadians) * cos(pitchRadians),
      cos(rollRadians) * cos(pitchRadians),
      sin(pitchRadians)
    )
  }

  var camera: GroundCamera {
    GroundCamera(intrinsics: intrinsics, gravity: gravity, height: cameraHeight)!
  }

  var pose: CourtPose {
    CourtPose(yaw: yaw * .pi / 180, x: centre.x, z: centre.y)
  }

  var dimensions: CourtDimensions {
    CourtDimensions(size: size, netHeight: netHeight)
  }

  /// True pixel positions of the four corners (nil for any behind the lens).
  var trueCorners: [CGPoint?] {
    dimensions.corners.map { camera.project(pose.ground($0)) }
  }

  struct Rendered {
    var frame: FrameImage
    var fine: LumaPlane
    /// Lens model for `frame`'s size.
    var intrinsics: CameraIntrinsics
  }

  func render(dumpTo url: URL? = nil) -> Rendered {
    var pixels = renderRGBA()
    var random = SeededRandom(seed: seed &+ 99)
    for index in 0..<(width * height) {
      let grain = (random.next() + random.next() - 1) * noise * 2
      for channel in 0..<3 {
        let value = Double(pixels[index * 4 + channel]) + grain
        pixels[index * 4 + channel] = UInt8(max(0, min(255, value.rounded())))
      }
    }
    if let url { Self.writePNG(pixels, width: width, height: height, to: url) }
    // Half-size copy, as the phone's colour planes are.
    let halfWidth = width / 2
    let halfHeight = height / 2
    var half = [UInt8](repeating: 255, count: halfWidth * halfHeight * 4)
    for row in 0..<halfHeight {
      for column in 0..<halfWidth {
        for channel in 0..<3 {
          var sum = 0
          for dy in 0..<2 {
            for dx in 0..<2 {
              sum += Int(pixels[((row * 2 + dy) * width + column * 2 + dx) * 4 + channel])
            }
          }
          half[(row * halfWidth + column) * 4 + channel] = UInt8(sum / 4)
        }
      }
    }
    return Rendered(
      frame: FrameImage(rgba: half, width: halfWidth, height: halfHeight),
      fine: LumaPlane(rgba: pixels, width: width, height: height),
      intrinsics: intrinsics.scaled(
        toWidth: Double(halfWidth),
        height: Double(halfHeight)
      )
    )
  }

  // MARK: - Drawing

  private func renderRGBA() -> [UInt8] {
    var pixels = [UInt8](repeating: 0, count: width * height * 4)
    let camera = self.camera
    let pose = self.pose
    var random = SeededRandom(seed: seed)
    let halfWidth = size.width / 2
    let halfLength = size.length / 2
    pixels.withUnsafeMutableBytes { buffer in
      guard
        let context = CGContext(
          data: buffer.baseAddress,
          width: width,
          height: height,
          bitsPerComponent: 8,
          bytesPerRow: width * 4,
          space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )
      else { return }
      context.translateBy(x: 0, y: CGFloat(height))
      context.scaleBy(x: 1, y: -1)

      func fill(_ points: [CGPoint?], _ r: Double, _ g: Double, _ b: Double, _ a: Double = 1) {
        let visible = points.compactMap { $0 }
        guard visible.count == points.count, visible.count >= 3 else { return }
        context.setFillColor(red: r, green: g, blue: b, alpha: a)
        context.beginPath()
        context.addLines(between: visible)
        context.closePath()
        context.fillPath()
      }
      func ground(_ x: Double, _ y: Double, _ z: Double) -> CGPoint? {
        camera.project(SIMD3(x, y, z))
      }
      /// Court coordinates: lateral across, along the length, height.
      func court(_ lateral: Double, _ along: Double, _ up: Double = 0) -> CGPoint? {
        camera.project(pose.ground(SIMD3(lateral, up, along)))
      }

      // Grass everywhere, then trees above the horizon.
      context.setFillColor(red: 0.30, green: 0.42, blue: 0.22, alpha: 1)
      context.fill(CGRect(x: 0, y: 0, width: width, height: height))
      if let left = ground(-400_000, 0, 400_000), let right = ground(400_000, 0, 400_000) {
        let slope = (right.y - left.y) / (right.x - left.x)
        let atLeft = left.y + slope * (0 - left.x)
        let atRight = left.y + slope * (CGFloat(width) - left.x)
        fill(
          [
            CGPoint(x: 0, y: -10), CGPoint(x: CGFloat(width), y: -10),
            CGPoint(x: CGFloat(width), y: atRight + 30), CGPoint(x: 0, y: atLeft + 30),
          ],
          0.13, 0.22, 0.12
        )
        for _ in 0..<900 {
          let x = random.range(0, Double(width))
          let top = random.range(-20, Double(max(atLeft, atRight)) + 30)
          let radius = random.range(8, 46)
          let shade = random.range(-0.07, 0.16)
          context.setFillColor(
            red: 0.14 + shade,
            green: 0.26 + shade * 1.4,
            blue: 0.12 + shade * 0.6,
            alpha: 1
          )
          context.fillEllipse(
            in: CGRect(x: x - radius, y: top - radius, width: radius * 2, height: radius * 1.6)
          )
        }
      }

      // The sand pit: a generous rectangle around the court.
      let pitLateral = halfWidth + 3.2
      let pitNear = -halfLength - 30.0
      let pitFar = halfLength + 3.4
      func strip(_ l0: Double, _ l1: Double, _ a0: Double, _ a1: Double, _ r: Double, _ g: Double, _ b: Double) {
        // Subdivide along the court so the part behind the lens is dropped.
        // Small pieces, so that only the pieces beside or behind the lens
        // are dropped (from a corner the sand runs past the camera). They
        // overlap a little so no seam shows between them.
        var along = a0
        while along < a1 {
          let end = min(a1, along + 0.5)
          let lap = min(a1, end + 0.08)
          var lateral = l0
          while lateral < l1 {
            let edge = min(l1, lateral + 1.0)
            let overlap = min(l1, edge + 0.08)
            fill(
              [
                court(lateral, along), court(overlap, along),
                court(overlap, lap), court(lateral, lap),
              ],
              r, g, b
            )
            lateral = edge
          }
          along = end
        }
      }
      strip(-pitLateral, pitLateral, pitNear, pitFar, 0.86, 0.79, 0.66)
      if curb {
        // A bright curb down the left side and across the far end.
        strip(-pitLateral - 0.22, -pitLateral, pitNear, pitFar + 0.22, 0.95, 0.95, 0.93)
        strip(-pitLateral, pitLateral, pitFar, pitFar + 0.22, 0.95, 0.95, 0.93)
      }

      // Churned sand, as it looks in real footage: thousands of footprints,
      // each a soft shallow dimple a little darker than the sand with a
      // paler rim on one side. Low contrast and round, never a crisp bar.
      // The played-on court is slightly darker than the raked sand around it.
      strip(-halfWidth, halfWidth, -halfLength, halfLength, 0.84, 0.76, 0.62)
      for index in 0..<7000 {
        let onCourt = index % 4 != 0
        let lateral = onCourt
          ? random.range(-halfWidth, halfWidth)
          : random.range(-pitLateral, pitLateral)
        let along = onCourt
          ? random.range(-halfLength, halfLength)
          : random.range(-halfLength - 9, pitFar)
        let long = random.range(0.09, 0.2)
        let wide = long * random.range(0.45, 0.8)
        let turn = random.range(0, .pi)
        let depth = random.range(0.03, 0.11)
        // Three nested shapes fade the edge so the dimple is soft.
        for (scale, share) in [(1.0, 0.35), (0.72, 0.4), (0.45, 0.5)] {
          var outline: [CGPoint?] = []
          for step in 0..<10 {
            let angle = Double(step) / 10 * 2 * .pi
            let x = cos(angle) * long * scale
            let z = sin(angle) * wide * scale
            outline.append(
              court(
                lateral + x * cos(turn) - z * sin(turn),
                along + x * sin(turn) + z * cos(turn)
              )
            )
          }
          fill(outline, 0.86 - depth * 2.2, 0.79 - depth * 2.2, 0.66 - depth * 2.0, share)
        }
        // The lit rim.
        var rim: [CGPoint?] = []
        for step in 0..<8 {
          let angle = Double(step) / 8 * 2 * .pi
          rim.append(
            court(
              lateral + long * 0.8 + cos(angle) * long * 0.4,
              along + wide * 0.3 + sin(angle) * wide * 0.5
            )
          )
        }
        fill(rim, 0.93, 0.87, 0.75, 0.22)
      }

      if drawCourt {
        // Straps: 5 cm, near black, with stretches under the sand.
        func strap(
          from: (Double, Double),
          to: (Double, Double),
          name: String
        ) {
          guard !hidden.contains(name) else { return }
          let length = hypot(to.0 - from.0, to.1 - from.1)
          let ux = (to.0 - from.0) / length
          let uz = (to.1 - from.1) / length
          let half = 0.026
          var position = 0.0
          while position < length {
            let visible = random.range(0.5, 2.4)
            let end = min(length, position + visible)
            var cursor = position
            while cursor < end {
              let next = min(end, cursor + 0.4)
              // Straps wander a centimetre or two.
              let wobble = random.range(-0.012, 0.012)
              fill(
                [
                  court(from.0 + ux * cursor - uz * (half + wobble), from.1 + uz * cursor + ux * (half + wobble)),
                  court(from.0 + ux * next - uz * (half + wobble), from.1 + uz * next + ux * (half + wobble)),
                  court(from.0 + ux * next + uz * (half - wobble), from.1 + uz * next - ux * (half - wobble)),
                  court(from.0 + ux * cursor + uz * (half - wobble), from.1 + uz * cursor - ux * (half - wobble)),
                ],
                0.08, 0.09, 0.14
              )
              cursor = next
            }
            // Then a buried stretch.
            position = end + random.range(0, 2.4) * buried / max(0.05, 1 - buried)
          }
        }
        strap(from: (-halfWidth, -halfLength), to: (-halfWidth, halfLength), name: "leftSide")
        strap(from: (halfWidth, -halfLength), to: (halfWidth, halfLength), name: "rightSide")
        strap(from: (-halfWidth, halfLength), to: (halfWidth, halfLength), name: "farEnd")
        strap(from: (-halfWidth, -halfLength), to: (halfWidth, -halfLength), name: "nearEnd")
        // A neighbouring court's sideline beyond the right post.
        strap(
          from: (halfWidth + 2.9, -halfLength),
          to: (halfWidth + 2.9, halfLength),
          name: "neighbour"
        )

        if !hidden.contains("net") {
          let netHalf = halfWidth + 1.0
          let postLateral = halfWidth + 1.9
          let top = netHeight
          // Wide wooden posts with a pale pad.
          for lateral in [-postLateral, postLateral] {
            fill(
              [
                court(lateral - 0.13, 0), court(lateral + 0.13, 0),
                court(lateral + 0.13, 0, 2.75), court(lateral - 0.13, 0, 2.75),
              ],
              0.36, 0.24, 0.16
            )
            fill(
              [
                court(lateral - 0.2, 0, 0.9), court(lateral - 0.13, 0, 0.9),
                court(lateral - 0.13, 0, 2.2), court(lateral - 0.2, 0, 2.2),
              ],
              0.9, 0.9, 0.9
            )
          }
          // Mesh, then the two bands.
          fill(
            [
              court(-netHalf, 0, top - 1), court(netHalf, 0, top - 1),
              court(netHalf, 0, top), court(-netHalf, 0, top),
            ],
            0.07, 0.08, 0.10, 0.45
          )
          fill(
            [
              court(-netHalf, 0, top - 0.09), court(netHalf, 0, top - 0.09),
              court(netHalf, 0, top), court(-netHalf, 0, top),
            ],
            0.07, 0.10, 0.20
          )
          fill(
            [
              court(-netHalf, 0, top - 1), court(netHalf, 0, top - 1),
              court(netHalf, 0, top - 0.93), court(-netHalf, 0, top - 0.93),
            ],
            0.07, 0.10, 0.20
          )
        }
      }

      // Balls lying on the sand.
      for _ in 0..<balls {
        let lateral = random.range(-halfWidth, halfWidth)
        let along = random.range(-halfLength, halfLength)
        guard let low = court(lateral, along), let high = court(lateral, along, 0.21)
        else { continue }
        let radius = abs(high.y - low.y) / 2
        context.setFillColor(red: 0.95, green: 0.75, blue: 0.1, alpha: 1)
        context.fillEllipse(
          in: CGRect(x: low.x - radius, y: min(low.y, high.y), width: radius * 2, height: radius * 2)
        )
      }

      // Players standing on court, some in front of lines.
      for _ in 0..<players {
        let lateral = random.range(-halfWidth - 0.5, halfWidth + 0.5)
        let along = random.range(-halfLength + 1, halfLength - 1)
        let tall = random.range(1.65, 1.95)
        let shirt = (random.range(0.1, 0.9), random.range(0.1, 0.6), random.range(0.1, 0.6))
        func part(_ left: Double, _ right: Double, _ low: Double, _ high: Double,
                  _ r: Double, _ g: Double, _ b: Double) {
          fill(
            [
              court(lateral + left, along, low), court(lateral + right, along, low),
              court(lateral + right, along, high), court(lateral + left, along, high),
            ],
            r, g, b
          )
        }
        part(-0.16, -0.03, 0, tall * 0.48, 0.80, 0.62, 0.50)
        part(0.03, 0.16, 0, tall * 0.48, 0.80, 0.62, 0.50)
        part(-0.2, 0.2, tall * 0.45, tall * 0.56, 0.15, 0.15, 0.2)
        part(-0.22, 0.22, tall * 0.56, tall * 0.86, shirt.0, shirt.1, shirt.2)
        part(-0.1, 0.1, tall * 0.87, tall, 0.80, 0.62, 0.50)
      }
    }
    return pixels
  }

  private static func writePNG(_ pixels: [UInt8], width: Int, height: Int, to url: URL) {
    guard
      let provider = CGDataProvider(data: Data(pixels) as CFData),
      let image = CGImage(
        width: width,
        height: height,
        bitsPerComponent: 8,
        bitsPerPixel: 32,
        bytesPerRow: width * 4,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
        provider: provider,
        decode: nil,
        shouldInterpolate: false,
        intent: .defaultIntent
      ),
      let destination = CGImageDestinationCreateWithURL(
        url as CFURL,
        UTType.png.identifier as CFString,
        1,
        nil
      )
    else { return }
    CGImageDestinationAddImage(destination, image, nil)
    CGImageDestinationFinalize(destination)
  }
}
