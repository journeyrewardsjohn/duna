import AVFoundation

/// The zoom steps the Watch offers (-, 1x, +), in the lens numbers people
/// see in the Camera app. A virtual multi-camera device reports its zoom
/// against the ultra-wide, so the display multiplier converts between them.
enum CameraZoomLadder {
  static let steps: [CGFloat] = [1, 1.5, 2, 3, 5]

  /// The zoom factor after one step from `current`; step 0 returns to 1x.
  static func factor(
    after step: Int,
    current: CGFloat,
    displayMultiplier: CGFloat,
    minimum: CGFloat,
    maximum: CGFloat
  ) -> CGFloat {
    let multiplier = displayMultiplier > 0 ? displayMultiplier : 1
    let shown = current * multiplier
    let target: CGFloat
    if step > 0 {
      target = steps.first { $0 > shown + 0.01 } ?? steps[steps.count - 1]
    } else if step < 0 {
      target = steps.last { $0 < shown - 0.01 } ?? steps[0]
    } else {
      target = 1
    }
    return min(max(target / multiplier, minimum), maximum)
  }

  #if os(iOS)
  static func apply(step: Int, to device: AVCaptureDevice) {
    let next = factor(
      after: step,
      current: device.videoZoomFactor,
      displayMultiplier: device.displayVideoZoomFactorMultiplier,
      minimum: device.minAvailableVideoZoomFactor,
      maximum: device.maxAvailableVideoZoomFactor
    )
    do {
      try device.lockForConfiguration()
      device.ramp(toVideoZoomFactor: next, withRate: 6)
      device.unlockForConfiguration()
    } catch {
      // The camera is busy reconfiguring; the next tap tries again.
    }
  }
  #endif
}
