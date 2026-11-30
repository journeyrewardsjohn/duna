import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation
import simd

/// What the app shows, and what is saved with a recording, about where the
/// court is. Points are fractions of the frame (0,0 top left to 1,1 bottom
/// right) so they mean the same at any resolution. A point may lie outside
/// 0...1 when that part of the court is out of frame.
struct CourtObservation: Codable, Equatable {
  struct Point: Codable, Equatable {
    var x: Double
    var y: Double
  }

  enum Source: String, Codable {
    case automatic
    /// The player marked the four corners.
    case manual
  }

  /// What was actually seen, as opposed to worked out from the rest.
  struct Seen: Codable, Equatable {
    var sidelines: Int
    var farEndLine: Bool
    var nearEndLine: Bool
    var net: Bool
    var posts: Int
  }

  var source: Source
  /// 0 to 1.
  var confidence: Double
  /// True when this is a suggestion for the player to confirm or adjust
  /// rather than a detection to rely on: typically the sidelines and net
  /// were found but neither end line was in view.
  var needsConfirmation: Bool
  /// The court's four edges as drawable segments, each clipped to the part
  /// in front of the camera. The near end line is often out of frame.
  var leftSideline: [Point]
  var rightSideline: [Point]
  var farEndLine: [Point]
  var nearEndLine: [Point]
  /// Where the net meets the ground, and its top tape, sideline to sideline.
  var netBase: [Point]
  var netTop: [Point]
  /// "short" (16 × 8 m) or "full" (18 × 9 m).
  var size: CourtSize
  /// False when nothing with a real-world size settled short versus full.
  var sizeCertain: Bool
  var courtLengthMeters: Double
  var courtWidthMeters: Double
  var netHeightMeters: Double
  /// False when the net's height is an assumption rather than a reading.
  var netHeightSeen: Bool
  var cameraHeightMeters: Double
  /// "measured" (LiDAR) or "solved" (from the court's size).
  var cameraHeightSource: String
  /// Court centre relative to the camera, on the ground.
  var distanceMeters: Double
  var offsetRightMeters: Double
  var yawDegrees: Double
  var seen: Seen
  /// What the fit was made from, so analysis can re-project later.
  var gravity: [Double]
  var focalLengthOverWidth: Double

  init(solution: CourtSolution, source: Source) {
    let camera = solution.camera
    let frameWidth = camera.intrinsics.width
    let frameHeight = camera.intrinsics.height
    let halfWidth = solution.size.width / 2
    let halfLength = solution.size.length / 2

    /// The visible part of a straight court edge, as two points.
    func segment(
      from start: (along: Double, lateral: Double, height: Double),
      to end: (along: Double, lateral: Double, height: Double)
    ) -> [Point] {
      var first: Point?
      var last: Point?
      for step in 0...48 {
        let t = Double(step) / 48
        guard
          let pixel = solution.project(
            along: start.along + (end.along - start.along) * t,
            lateral: start.lateral + (end.lateral - start.lateral) * t,
            height: start.height + (end.height - start.height) * t
          )
        else { continue }
        let point = Point(
          x: Double(pixel.x) / frameWidth,
          y: Double(pixel.y) / frameHeight
        )
        if first == nil { first = point }
        last = point
      }
      guard let first, let last, first != last else { return [] }
      return [first, last]
    }

    self.source = source
    confidence = solution.confidence
    needsConfirmation =
      source == .automatic && solution.confidence < CourtDetectionTap.detectionConfidence
    // "Left" and "right", "near" and "far", as the camera sees them.
    let lateralSign: Double = solution.across.x >= 0 ? 1 : -1
    leftSideline = segment(
      from: (-halfLength, -halfWidth * lateralSign, 0),
      to: (halfLength, -halfWidth * lateralSign, 0)
    )
    rightSideline = segment(
      from: (-halfLength, halfWidth * lateralSign, 0),
      to: (halfLength, halfWidth * lateralSign, 0)
    )
    farEndLine = segment(from: (halfLength, -halfWidth, 0), to: (halfLength, halfWidth, 0))
    nearEndLine = segment(
      from: (-halfLength, -halfWidth, 0),
      to: (-halfLength, halfWidth, 0)
    )
    netBase = segment(from: (0, -halfWidth, 0), to: (0, halfWidth, 0))
    netTop = segment(
      from: (0, -halfWidth, solution.netHeight),
      to: (0, halfWidth, solution.netHeight)
    )
    size = solution.size
    sizeCertain = solution.sizeCertain
    courtLengthMeters = solution.size.length
    courtWidthMeters = solution.size.width
    netHeightMeters = solution.netHeight
    netHeightSeen = solution.netHeightSeen
    cameraHeightMeters = solution.cameraHeight
    cameraHeightSource = solution.cameraHeightMeasured ? "measured" : "solved"
    distanceMeters = solution.centre.y
    offsetRightMeters = solution.centre.x
    yawDegrees = atan2(solution.axis.x, solution.axis.y) * 180 / .pi
    seen = Seen(
      sidelines: solution.sidelinesSeen,
      farEndLine: solution.farEndLineSeen,
      nearEndLine: solution.nearEndLineSeen,
      net: solution.netSeen,
      posts: solution.postsSeen
    )
    let down = -camera.up
    gravity = [down.x, down.y, down.z]
    focalLengthOverWidth = camera.intrinsics.fx / frameWidth
  }
}

extension CourtSolution {
  /// A court from four hand-marked corners.
  init?(
    manual solution: ManualCourtSolution,
    size: CourtSize,
    intrinsics: CameraIntrinsics,
    gravity: SIMD3<Double>
  ) {
    guard
      let camera = GroundCamera(
        intrinsics: intrinsics,
        gravity: gravity,
        height: solution.cameraHeight
      )
    else { return nil }
    let yaw = solution.pose.yaw
    self.init(
      camera: camera,
      axis: SIMD2(sin(yaw), cos(yaw)),
      across: SIMD2(cos(yaw), -sin(yaw)),
      centre: SIMD2(solution.pose.x, solution.pose.z),
      size: size,
      sizeCertain: false,
      netHeight: 2.43,
      netHeightSeen: false,
      cameraHeight: solution.cameraHeight,
      cameraHeightMeasured: false,
      sidelinesSeen: 0,
      farEndLineSeen: false,
      nearEndLineSeen: false,
      netSeen: false,
      postsSeen: 0,
      // A shape that is not court-proportioned was marked carelessly.
      confidence: max(0, min(1, 1 - solution.residual * 4)),
      leftSideline: nil,
      rightSideline: nil
    )
  }
}

/// Runs the court detector on live camera frames while the player is setting
/// up. It is a frame tap, so it can never hold up or interrupt a recording,
/// and it is paused automatically when the phone is hot.
final class CourtDetectionTap: CaptureFrameTap {
  struct Inputs {
    /// Gravity in the coordinates of the (already upright) camera frame.
    var gravity: SIMD3<Double>
    /// Focal length divided by the frame's longer side, used when a frame
    /// carries no lens model of its own.
    var fallbackFocalRatio: Double
    var measuredCameraHeight: Double?
  }

  let identifier = "court-finder"
  let minimumInterval: TimeInterval
  let essential = false

  /// Below this nothing is reported at all.
  static let reportableConfidence = 0.5
  /// From here up a result can be used without asking. Between the two it
  /// is a suggestion for the player to confirm or adjust: typically the
  /// sidelines and net were found but neither end line was in view.
  static let detectionConfidence = 0.6

  private let inputs: () -> Inputs?
  private let handler: (CourtObservation?) -> Void
  private var lastGood: CourtObservation?
  private var misses = 0

  init(
    interval: TimeInterval = 1,
    inputs: @escaping () -> Inputs?,
    handler: @escaping (CourtObservation?) -> Void
  ) {
    minimumInterval = interval
    self.inputs = inputs
    self.handler = handler
  }

  func process(_ sampleBuffer: CMSampleBuffer) {
    guard
      let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer),
      let inputs = inputs(),
      let frame = FrameImage(pixelBuffer: pixelBuffer)
    else { return }
    let fullWidth = Double(CVPixelBufferGetWidth(pixelBuffer))
    let fullHeight = Double(CVPixelBufferGetHeight(pixelBuffer))
    let full =
      Self.intrinsics(from: sampleBuffer, width: fullWidth, height: fullHeight)
      ?? CameraIntrinsics(
        focalRatio: inputs.fallbackFocalRatio,
        width: fullWidth,
        height: fullHeight
      )
    let reading = CourtDetector.detect(
      frame: frame,
      fine: LumaPlane(pixelBuffer: pixelBuffer),
      intrinsics: full.scaled(
        toWidth: Double(frame.width),
        height: Double(frame.height)
      ),
      gravity: inputs.gravity,
      measuredCameraHeight: inputs.measuredCameraHeight,
      people: PeopleMask(pixelBuffer: pixelBuffer, width: frame.width, height: frame.height)
    )
    if let solution = reading.solution,
      solution.confidence >= Self.reportableConfidence
    {
      lastGood = CourtObservation(solution: solution, source: .automatic)
      misses = 0
    } else {
      // Keep a good answer for a few frames: someone may just be walking
      // through the shot.
      misses += 1
      if misses >= 4 { lastGood = nil }
    }
    handler(lastGood)
  }

  /// The lens model iOS attaches to a frame when asked to. Ignored if it
  /// does not look like it belongs to this frame size.
  static func intrinsics(
    from sampleBuffer: CMSampleBuffer,
    width: Double,
    height: Double
  ) -> CameraIntrinsics? {
    guard
      let data = CMGetAttachment(
        sampleBuffer,
        key: kCMSampleBufferAttachmentKey_CameraIntrinsicMatrix,
        attachmentModeOut: nil
      ) as? Data,
      data.count >= MemoryLayout<matrix_float3x3>.size
    else { return nil }
    let matrix = data.withUnsafeBytes { $0.loadUnaligned(as: matrix_float3x3.self) }
    let candidate = CameraIntrinsics(
      fx: Double(matrix.columns.0.x),
      fy: Double(matrix.columns.1.y),
      cx: Double(matrix.columns.2.x),
      cy: Double(matrix.columns.2.y),
      width: width,
      height: height
    )
    let plausible =
      candidate.fx > width * 0.3 && candidate.fx < width * 6
      && candidate.fy > height * 0.3 && candidate.fy < height * 10
      && abs(candidate.cx - width / 2) < width * 0.2
      && abs(candidate.cy - height / 2) < height * 0.2
    return plausible ? candidate : nil
  }
}
