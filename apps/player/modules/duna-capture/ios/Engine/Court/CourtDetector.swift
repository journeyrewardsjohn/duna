import Foundation
import simd

/// Finds the court in one frame. The stages, in order:
///
/// 0. `PeopleMask` (optional): take the players out of the picture.
/// 1. `GroundMask`: learn the ground's colour and mark where the ground is.
/// 2. `StrapMap`: mark thin lines that have ground on both sides.
/// 3. `LineFinder`: collect those marks into long straight lines.
/// 4. `CourtAssembler`: pair the sidelines, look for an end line and the
///    net where geometry says they must be, and settle the real-world scale.
///
/// Nothing here needs the network, and the whole thing takes on the order of
/// a tenth of a second on a Mac for a 1080p frame.
enum CourtDetector {
  struct Reading {
    var solution: CourtSolution?
    /// Share of the lower frame that looks like one consistent ground.
    var groundCoverage: Double
    var lineCount: Int
  }

  /// `intrinsics` must describe `frame`'s own size.
  static func detect(
    frame: FrameImage,
    fine: LumaPlane?,
    intrinsics: CameraIntrinsics,
    gravity: SIMD3<Double>?,
    measuredCameraHeight: Double?,
    people: PeopleMask? = nil
  ) -> Reading {
    let ground = GroundMask(frame: frame, people: people)
    // No consistent ground in front of the camera: nothing to stand a court on.
    guard ground.coverage >= 0.35 else {
      return Reading(solution: nil, groundCoverage: ground.coverage, lineCount: 0)
    }
    let straps = StrapMap(frame: frame, ground: ground)
    let lines = LineFinder.find(in: straps)
    let solution = CourtAssembler().solve(
      CourtAssembler.Inputs(
        frame: frame,
        straps: straps,
        lines: lines,
        intrinsics: intrinsics,
        gravity: gravity,
        measuredCameraHeight: measuredCameraHeight,
        fine: fine
      )
    )
    return Reading(
      solution: solution,
      groundCoverage: ground.coverage,
      lineCount: lines.count
    )
  }
}
