import AVFoundation
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers
import simd

@testable import DunaCaptureEngine

// Developer tool: runs the court detector's stages on a photo or one frame
// of a video and writes pictures of what each stage saw.

struct Arguments {
  var input = ""
  var output: String?
  var time = 0.5
  var fieldOfView = 68.4
  /// Camera height in metres, if it was measured.
  var cameraHeight: Double?
  /// The phone's tilt in degrees, if its motion sensor reading is known:
  /// how far the lens looks down, and how far it leans to the right.
  var pitch: Double?
  var roll = 0.0
}

func parseArguments() -> Arguments? {
  var arguments = Arguments()
  var items = Array(CommandLine.arguments.dropFirst())
  while !items.isEmpty {
    let item = items.removeFirst()
    func value() -> Double? { items.isEmpty ? nil : Double(items.removeFirst()) }
    switch item {
    case "--out": arguments.output = items.isEmpty ? nil : items.removeFirst()
    case "--time": arguments.time = value() ?? arguments.time
    case "--fov": arguments.fieldOfView = value() ?? arguments.fieldOfView
    case "--height": arguments.cameraHeight = value()
    case "--pitch": arguments.pitch = value()
    case "--roll": arguments.roll = value() ?? 0
    default: arguments.input = item
    }
  }
  return arguments.input.isEmpty ? nil : arguments
}

func loadFrame(_ path: String, time: Double) async -> CGImage? {
  let url = URL(fileURLWithPath: path)
  if let source = CGImageSourceCreateWithURL(url as CFURL, nil),
    CGImageSourceGetCount(source) > 0,
    let type = CGImageSourceGetType(source),
    UTType(type as String)?.conforms(to: .image) == true
  {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: 1920,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }
  let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
  generator.appliesPreferredTrackTransform = true
  generator.requestedTimeToleranceBefore = .zero
  generator.requestedTimeToleranceAfter = CMTime(seconds: 0.5, preferredTimescale: 600)
  return try? await generator.image(
    at: CMTime(seconds: time, preferredTimescale: 600)
  ).image
}

func rasterise(_ image: CGImage, width: Int) -> (pixels: [UInt8], width: Int, height: Int)? {
  let height = Int((Double(width) * Double(image.height) / Double(image.width)).rounded())
  var pixels = [UInt8](repeating: 0, count: width * height * 4)
  let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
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
    else { return false }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    return true
  }
  return drawn ? (pixels, width, height) : nil
}

func writePNG(_ pixels: [UInt8], width: Int, height: Int, to path: String) {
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
      URL(fileURLWithPath: path) as CFURL,
      UTType.png.identifier as CFString,
      1,
      nil
    )
  else { return }
  CGImageDestinationAddImage(destination, image, nil)
  CGImageDestinationFinalize(destination)
}

/// Draws coloured strokes over a copy of the frame.
func annotate(
  _ pixels: [UInt8],
  width: Int,
  height: Int,
  draw: (CGContext) -> Void
) -> [UInt8] {
  var canvas = pixels
  canvas.withUnsafeMutableBytes { buffer in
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
    draw(context)
  }
  return canvas
}

guard let arguments = parseArguments() else {
  print("usage: duna-court-probe <photo or video> [--time s] [--fov deg] [--height m] [--pitch deg [--roll deg]] [--out prefix]")
  exit(2)
}
guard
  let source = await loadFrame(arguments.input, time: arguments.time),
  let raster = rasterise(source, width: 960)
else {
  print("could not read a frame from \(arguments.input)")
  exit(1)
}

let started = Date()
let frame = FrameImage(rgba: raster.pixels, width: raster.width, height: raster.height)
let people = PeopleMask(image: source, width: raster.width, height: raster.height)
let ground = GroundMask(frame: frame, people: people)
let straps = StrapMap(frame: frame, ground: ground)
let lines = LineFinder.find(in: straps)
let elapsed = Date().timeIntervalSince(started)

print(
  String(
    format: "ground colour Y %.0f Cb %.0f Cr %.0f, %.0f%% of the lower frame; %d lines in %.0f ms",
    ground.colour.luma, ground.colour.cb, ground.colour.cr,
    ground.coverage * 100, lines.count, elapsed * 1000
  )
)
do {
  var values = straps.strength.filter { $0 > 0 }
  values.sort()
  func pct(_ q: Double) -> Float { values.isEmpty ? 0 : values[min(values.count - 1, Int(Double(values.count) * q))] }
  print(String(format: "strap pixels %d of %d; p50 %.0f p80 %.0f p90 %.0f p95 %.0f p98 %.0f p99 %.0f max %.0f", values.count, straps.strength.count, pct(0.5), pct(0.8), pct(0.9), pct(0.95), pct(0.98), pct(0.99), values.last ?? 0))
  let cut = pct(0.95)
  var stage = raster.pixels
  for index in 0..<(raster.width * raster.height) where straps.strength[index] >= cut {
    stage[index * 4] = 255; stage[index * 4 + 1] = 0; stage[index * 4 + 2] = 0
  }
  if let prefix = arguments.output { writePNG(stage, width: raster.width, height: raster.height, to: prefix + "-strong.png") }
}
for (index, line) in lines.enumerated() {
  let a = line.position(line.start)
  let b = line.position(line.end)
  print(
    String(
      format: "  line %2d  (%4.0f,%4.0f) -> (%4.0f,%4.0f)  length %4.0f  covered %3.0f%%  weight %6.0f  distinct %.1f",
      index, a.x, a.y, b.x, b.y, line.length, line.coverage * 100, line.weight, line.distinctness
    )
  )
}

let intrinsics = CameraIntrinsics.fromFieldOfView(
  degrees: arguments.fieldOfView,
  width: Double(raster.width),
  height: Double(raster.height)
)
let suppliedGravity: SIMD3<Double>? = arguments.pitch.map { pitch in
  let down = pitch * .pi / 180
  let lean = arguments.roll * .pi / 180
  return SIMD3(sin(lean) * cos(down), cos(lean) * cos(down), sin(down))
}
/// The pairs of parallel lines found on the sand for one tilt.
func describePairs(gravity: SIMD3<Double>) -> [SidelinePair] {
  guard let camera = GroundCamera(intrinsics: intrinsics, gravity: gravity, height: 1) else {
    return []
  }
  let pairs = GroundLineSearch.sidelinePairs(
    straps: straps,
    camera: camera,
    spacing: (8 / CourtAssembler.cameraHeightRange.upperBound)...(9 / CourtAssembler.cameraHeightRange.lowerBound),
    limit: 30
  )
  for (index, pair) in pairs.enumerated() {
    let a = pair.lineA
    let b = pair.lineB
    print(
      String(
        format: "  pair %d  turned %5.1f°  %.2f camera heights apart  strength %5.0f | (%3.0f,%3.0f)->(%3.0f,%3.0f) stands out %.1f | (%3.0f,%3.0f)->(%3.0f,%3.0f) stands out %.1f",
        index, atan2(pair.axis.x, pair.axis.y) * 180 / .pi, pair.offsetB - pair.offsetA, pair.score,
        a.position(a.start).x, a.position(a.start).y, a.position(a.end).x, a.position(a.end).y, a.distinctness,
        b.position(b.start).x, b.position(b.start).y, b.position(b.end).x, b.position(b.end).y, b.distinctness
      )
    )
  }
  return pairs
}
let solveStart = Date()
let solution = CourtDetector.detect(
  frame: frame,
  fine: rasterise(source, width: min(1920, source.width)).map {
    LumaPlane(rgba: $0.pixels, width: $0.width, height: $0.height)
  },
  intrinsics: intrinsics,
  gravity: suppliedGravity,
  measuredCameraHeight: arguments.cameraHeight,
  people: people
).solution
if let solution {
  print(
    String(
      format: "COURT confidence %.2f | %@ court%@ | camera %.2f m high, tilt %.1f° down | centre %.1f m ahead, %.1f m right | net %.2f m%@ | sidelines %d, far end %@, near end %@, net %@, posts %d | %.0f ms",
      solution.confidence,
      solution.size.rawValue,
      solution.sizeCertain ? "" : " (size not certain)",
      solution.cameraHeight,
      solution.camera.pitch * 180 / .pi,
      solution.centre.y, solution.centre.x,
      solution.netHeight,
      solution.netHeightSeen ? "" : " (assumed)",
      solution.sidelinesSeen,
      solution.farEndLineSeen ? "yes" : "no",
      solution.nearEndLineSeen ? "yes" : "no",
      solution.netSeen ? "yes" : "no",
      solution.postsSeen,
      Date().timeIntervalSince(solveStart) * 1000
    )
  )
} else {
  print("COURT none found")
}
if let gravity = suppliedGravity ?? solution.map({ -$0.camera.up }) {
  print("pairs of parallel lines on the sand at that tilt:")
  _ = describePairs(gravity: gravity)
}

if let prefix = arguments.output {
  if let solution {
    let halfWidth = solution.size.width / 2
    let halfLength = solution.size.length / 2
    let overlay = annotate(raster.pixels, width: raster.width, height: raster.height) { context in
      func path(_ points: [(Double, Double, Double)], _ r: CGFloat, _ g: CGFloat, _ b: CGFloat, width: CGFloat = 2.5) {
        // Subdivide so lines that leave the frame are still drawn up to its edge.
        context.setStrokeColor(red: r, green: g, blue: b, alpha: 1)
        context.setLineWidth(width)
        for index in 0..<(points.count - 1) {
          var previous: CGPoint?
          for step in 0...60 {
            let t = Double(step) / 60
            let p = (
              points[index].0 + (points[index + 1].0 - points[index].0) * t,
              points[index].1 + (points[index + 1].1 - points[index].1) * t,
              points[index].2 + (points[index + 1].2 - points[index].2) * t
            )
            let pixel = solution.project(along: p.0, lateral: p.1, height: p.2)
            if let pixel, let previous {
              context.beginPath(); context.move(to: previous); context.addLine(to: pixel); context.strokePath()
            }
            previous = pixel
          }
        }
      }
      path([(-halfLength, -halfWidth, 0), (-halfLength, halfWidth, 0), (halfLength, halfWidth, 0), (halfLength, -halfWidth, 0), (-halfLength, -halfWidth, 0)], 1, 0.1, 0.6)
      path([(0, -halfWidth, 0), (0, halfWidth, 0)], 1, 0.85, 0)
      path([(0, -halfWidth, solution.netHeight), (0, halfWidth, solution.netHeight)], 0, 1, 0.4)
      path([(0, -halfWidth, solution.netHeight - 1), (0, halfWidth, solution.netHeight - 1)], 0, 1, 0.4, width: 1.5)
      path([(0, -halfWidth, 0), (0, -halfWidth, solution.netHeight)], 0, 1, 0.4, width: 1.5)
      path([(0, halfWidth, 0), (0, halfWidth, solution.netHeight)], 0, 1, 0.4, width: 1.5)
    }
    writePNG(overlay, width: raster.width, height: raster.height, to: prefix + "-court.png")
  }
  // Stage picture 1: ground in green tint, strap pixels in red.
  var stage = raster.pixels
  var peak: Float = 1
  for value in straps.strength where value > peak { peak = value }
  for index in 0..<(raster.width * raster.height) {
    if ground.density[index] < 0.5 {
      for channel in 0..<3 { stage[index * 4 + channel] /= 3 }
    }
    let value = straps.strength[index]
    if value > 10 {
      stage[index * 4] = 255
      stage[index * 4 + 1] = UInt8(max(0, 120 - Int(value * 4)))
      stage[index * 4 + 2] = 0
    }
  }
  writePNG(stage, width: raster.width, height: raster.height, to: prefix + "-straps.png")

  let palette: [(CGFloat, CGFloat, CGFloat)] = [
    (1, 0.1, 0.5), (0.1, 0.9, 0.3), (0.2, 0.6, 1), (1, 0.8, 0), (0.8, 0.3, 1),
    (0, 0.9, 0.9), (1, 0.5, 0.1),
  ]
  let overlay = annotate(raster.pixels, width: raster.width, height: raster.height) { context in
    context.setLineWidth(2)
    for (index, line) in lines.enumerated() {
      let colour = palette[index % palette.count]
      context.setStrokeColor(red: colour.0, green: colour.1, blue: colour.2, alpha: 1)
      context.beginPath()
      context.move(to: line.position(line.start))
      context.addLine(to: line.position(line.end))
      context.strokePath()
    }
  }
  writePNG(overlay, width: raster.width, height: raster.height, to: prefix + "-lines.png")
  print("wrote \(prefix)-straps.png and \(prefix)-lines.png")
}
