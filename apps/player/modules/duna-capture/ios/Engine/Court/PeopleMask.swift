import CoreGraphics
import CoreVideo
import Foundation
import Vision

/// Where the people are in a frame, from Apple's on-device person
/// segmentation.
///
/// Players are the main thing that fools line-finding on a real court: a
/// leg is long, thin and straight, with sand on both sides of it, which is
/// exactly what a boundary strap looks like. Taking people out first
/// removes that whole class of mistake. It runs on the phone, needs no
/// network, and nothing leaves the device.
struct PeopleMask {
  let width: Int
  let height: Int
  /// 1 where a person is (with a small margin), 0 elsewhere.
  let covered: [UInt8]

  /// `width` and `height`: the size to deliver the mask at, normally the
  /// detector frame's. Returns nil when the system cannot run the model.
  init?(pixelBuffer: CVPixelBuffer, width: Int, height: Int) {
    self.init(
      handler: VNImageRequestHandler(cvPixelBuffer: pixelBuffer, options: [:]),
      width: width,
      height: height
    )
  }

  init?(image: CGImage, width: Int, height: Int) {
    self.init(
      handler: VNImageRequestHandler(cgImage: image, options: [:]),
      width: width,
      height: height
    )
  }

  private init?(handler: VNImageRequestHandler, width: Int, height: Int) {
    let request = VNGeneratePersonSegmentationRequest()
    request.qualityLevel = .balanced
    request.outputPixelFormat = kCVPixelFormatType_OneComponent8
    guard (try? handler.perform([request])) != nil,
      let result = request.results?.first
    else { return nil }
    let buffer = result.pixelBuffer
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
    let maskWidth = CVPixelBufferGetWidth(buffer)
    let maskHeight = CVPixelBufferGetHeight(buffer)
    let rowBytes = CVPixelBufferGetBytesPerRow(buffer)
    guard maskWidth > 0, maskHeight > 0, width > 0, height > 0 else { return nil }
    let bytes = base.assumingMemoryBound(to: UInt8.self)

    var raw = [Float](repeating: 0, count: width * height)
    for row in 0..<height {
      let sourceRow = min(maskHeight - 1, row * maskHeight / height)
      for column in 0..<width {
        let sourceColumn = min(maskWidth - 1, column * maskWidth / width)
        if bytes[sourceRow * rowBytes + sourceColumn] > 96 { raw[row * width + column] = 1 }
      }
    }
    // A margin, because the outline of a leg is itself a thin dark line.
    let spread = FrameImage.boxBlur(raw, width: width, height: height, radius: 4)
    self.width = width
    self.height = height
    covered = spread.map { $0 > 0.02 ? 1 : 0 }
  }
}
