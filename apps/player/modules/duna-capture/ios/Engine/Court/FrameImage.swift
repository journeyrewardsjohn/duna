import CoreVideo
import Foundation

/// One camera frame at the detector's working size: brightness and the two
/// colour-difference channels, each 0...255.
struct FrameImage {
  let width: Int
  let height: Int
  let luma: [Float]
  let cb: [Float]
  let cr: [Float]

  init(width: Int, height: Int, luma: [Float], cb: [Float], cr: [Float]) {
    precondition(luma.count == width * height)
    precondition(cb.count == width * height && cr.count == width * height)
    self.width = width
    self.height = height
    self.luma = luma
    self.cb = cb
    self.cr = cr
  }

  /// From 8-bit RGBA pixels (tests and the Mac probe tool).
  init(rgba: [UInt8], width: Int, height: Int) {
    var luma = [Float](repeating: 0, count: width * height)
    var cb = [Float](repeating: 0, count: width * height)
    var cr = [Float](repeating: 0, count: width * height)
    for index in 0..<(width * height) {
      let red = Float(rgba[index * 4])
      let green = Float(rgba[index * 4 + 1])
      let blue = Float(rgba[index * 4 + 2])
      let brightness = 0.299 * red + 0.587 * green + 0.114 * blue
      luma[index] = brightness
      cb[index] = 128 + (blue - brightness) * 0.564
      cr[index] = 128 + (red - brightness) * 0.713
    }
    self.init(width: width, height: height, luma: luma, cb: cb, cr: cr)
  }

  /// From a camera frame in the iPhone's native bi-planar YUV format, at
  /// half the frame's size (the colour planes' own resolution).
  init?(pixelBuffer: CVPixelBuffer) {
    let format = CVPixelBufferGetPixelFormatType(pixelBuffer)
    guard
      format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        || format == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    else { return nil }
    CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }
    guard
      let lumaBase = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0),
      let chromaBase = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 1)
    else { return nil }
    let width = CVPixelBufferGetWidthOfPlane(pixelBuffer, 1)
    let height = CVPixelBufferGetHeightOfPlane(pixelBuffer, 1)
    guard width >= 64, height >= 64 else { return nil }
    let lumaStride = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0)
    let chromaStride = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 1)
    let lumaBytes = lumaBase.assumingMemoryBound(to: UInt8.self)
    let chromaBytes = chromaBase.assumingMemoryBound(to: UInt8.self)
    var luma = [Float](repeating: 0, count: width * height)
    var cb = [Float](repeating: 0, count: width * height)
    var cr = [Float](repeating: 0, count: width * height)
    for row in 0..<height {
      let top = lumaBytes + (row * 2) * lumaStride
      let bottom = lumaBytes + (row * 2 + 1) * lumaStride
      let chroma = chromaBytes + row * chromaStride
      for column in 0..<width {
        let x = column * 2
        let sum = Int(top[x]) + Int(top[x + 1]) + Int(bottom[x]) + Int(bottom[x + 1])
        let index = row * width + column
        luma[index] = Float(sum) * 0.25
        cb[index] = Float(chroma[x])
        cr[index] = Float(chroma[x + 1])
      }
    }
    self.init(width: width, height: height, luma: luma, cb: cb, cr: cr)
  }

  /// Mean over a (2·radius+1) square, edges clamped.
  static func boxBlur(_ source: [Float], width: Int, height: Int, radius: Int) -> [Float] {
    guard radius > 0 else { return source }
    let window = Float(2 * radius + 1)
    var horizontal = [Float](repeating: 0, count: source.count)
    source.withUnsafeBufferPointer { input in
      horizontal.withUnsafeMutableBufferPointer { output in
        for row in 0..<height {
          let base = row * width
          var sum: Float = 0
          for offset in -radius...radius {
            sum += input[base + min(width - 1, max(0, offset))]
          }
          for column in 0..<width {
            output[base + column] = sum / window
            let leaving = base + max(0, column - radius)
            let entering = base + min(width - 1, column + radius + 1)
            sum += input[entering] - input[leaving]
          }
        }
      }
    }
    var result = [Float](repeating: 0, count: source.count)
    horizontal.withUnsafeBufferPointer { input in
      result.withUnsafeMutableBufferPointer { output in
        for column in 0..<width {
          var sum: Float = 0
          for offset in -radius...radius {
            sum += input[min(height - 1, max(0, offset)) * width + column]
          }
          for row in 0..<height {
            output[row * width + column] = sum / window
            let leaving = max(0, row - radius) * width + column
            let entering = min(height - 1, row + radius + 1) * width + column
            sum += input[entering] - input[leaving]
          }
        }
      }
    }
    return result
  }
}

/// Brightness only, at the frame's full size. The far end line of a court
/// is two or three pixels thick even at 1080p, so the targeted look for it
/// uses every pixel there is.
struct LumaPlane {
  let width: Int
  let height: Int
  let values: [UInt8]

  @inline(__always)
  func value(x: Double, y: Double) -> Double {
    let column = min(width - 1, max(0, Int(x.rounded())))
    let row = min(height - 1, max(0, Int(y.rounded())))
    return Double(values[row * width + column])
  }

  init(width: Int, height: Int, values: [UInt8]) {
    self.width = width
    self.height = height
    self.values = values
  }

  init(rgba: [UInt8], width: Int, height: Int) {
    var values = [UInt8](repeating: 0, count: width * height)
    for index in 0..<(width * height) {
      let brightness =
        0.299 * Float(rgba[index * 4]) + 0.587 * Float(rgba[index * 4 + 1])
        + 0.114 * Float(rgba[index * 4 + 2])
      values[index] = UInt8(max(0, min(255, brightness)))
    }
    self.init(width: width, height: height, values: values)
  }

  init?(pixelBuffer: CVPixelBuffer) {
    let format = CVPixelBufferGetPixelFormatType(pixelBuffer)
    guard
      format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        || format == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    else { return nil }
    CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0) else {
      return nil
    }
    let width = CVPixelBufferGetWidthOfPlane(pixelBuffer, 0)
    let height = CVPixelBufferGetHeightOfPlane(pixelBuffer, 0)
    let stride = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0)
    let bytes = base.assumingMemoryBound(to: UInt8.self)
    var values = [UInt8](repeating: 0, count: width * height)
    values.withUnsafeMutableBufferPointer { buffer in
      for row in 0..<height {
        buffer.baseAddress!.advanced(by: row * width)
          .update(from: bytes + row * stride, count: width)
      }
    }
    self.init(width: width, height: height, values: values)
  }
}

/// Which pixels are the playing surface.
///
/// The court is on the ground in front of the camera, so the ground's colour
/// is learned from the lower middle of the frame. Everything the detector
/// looks for on the ground (boundary straps, painted lines) is then judged
/// against that: a line counts only when it has ground on both sides, which
/// is what separates a strap from a curb, a wall or the edge of the sand.
struct GroundMask {
  let width: Int
  let height: Int
  /// Share of nearby pixels that are ground, 0...1.
  let density: [Float]
  /// Ground colour: brightness, Cb, Cr.
  let colour: (luma: Float, cb: Float, cr: Float)
  /// Share of the sampled region that matched the ground colour.
  let coverage: Double

  /// `people`: where the players are, if known. Those pixels are never
  /// ground, so nothing on a person can be taken for a line on the sand.
  init(frame: FrameImage, people: PeopleMask? = nil) {
    width = frame.width
    height = frame.height
    let rows = Int(Double(height) * 0.55)..<Int(Double(height) * 0.97)
    let columns = Int(Double(width) * 0.1)..<Int(Double(width) * 0.9)

    func median(_ plane: [Float]) -> Float {
      var histogram = [Int](repeating: 0, count: 256)
      var count = 0
      for row in rows {
        for column in columns {
          histogram[max(0, min(255, Int(plane[row * frame.width + column])))] += 1
          count += 1
        }
      }
      var running = 0
      for (value, bin) in histogram.enumerated() {
        running += bin
        if running * 2 >= count { return Float(value) }
      }
      return 128
    }

    let luma = median(frame.luma)
    let cb = median(frame.cb)
    let cr = median(frame.cr)
    colour = (luma, cb, cr)

    var mask = [Float](repeating: 0, count: width * height)
    var matched = 0
    var sampled = 0
    for row in 0..<height {
      for column in 0..<width {
        let index = row * width + column
        // Shaded ground is darker but keeps its colour, so brightness is
        // allowed to fall a long way and colour is held tight.
        let isGround =
          abs(frame.cb[index] - cb) < 11 && abs(frame.cr[index] - cr) < 11
          && frame.luma[index] > luma - 75 && frame.luma[index] < luma + 60
        if isGround { mask[index] = 1 }
        if rows.contains(row), columns.contains(column) {
          sampled += 1
          if isGround { matched += 1 }
        }
      }
    }
    coverage = sampled > 0 ? Double(matched) / Double(sampled) : 0
    var blurred = FrameImage.boxBlur(mask, width: width, height: height, radius: 4)
    if let people, people.width == width, people.height == height {
      for index in 0..<(width * height) where people.covered[index] != 0 {
        blurred[index] = 0
      }
    }
    density = blurred
  }
}
