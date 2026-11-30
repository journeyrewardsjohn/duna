import Foundation
import simd

/// A court as a physical object, in metres.
///
/// Court frame: origin at the centre of the court on the ground, X along the
/// net, Y up, Z along the length. The net stands in the plane Z = 0.
struct CourtDimensions: Codable, Equatable {
  /// End line to end line.
  var length = 16.0
  /// Sideline to sideline.
  var width = 8.0
  /// Top of the net tape above the ground.
  var netHeight = 2.43

  static let beach = CourtDimensions()

  init(length: Double = 16, width: Double = 8, netHeight: Double = 2.43) {
    self.length = length
    self.width = width
    self.netHeight = netHeight
  }

  init(size: CourtSize, netHeight: Double = 2.43) {
    self.init(length: size.length, width: size.width, netHeight: netHeight)
  }

  /// Corners in a fixed order around the court.
  var corners: [SIMD3<Double>] {
    let halfWidth = width / 2
    let halfLength = length / 2
    return [
      SIMD3(-halfWidth, 0, -halfLength),
      SIMD3(halfWidth, 0, -halfLength),
      SIMD3(halfWidth, 0, halfLength),
      SIMD3(-halfWidth, 0, halfLength),
    ]
  }
}

/// Where the court sits on the ground relative to the camera.
///
/// Ground frame: origin on the ground directly below the camera, X to the
/// camera's right, Y up, Z straight ahead along the ground.
struct CourtPose: Codable, Equatable {
  /// Rotation of the court's length axis away from straight ahead, radians.
  var yaw: Double
  /// Court centre, metres to the right of the camera.
  var x: Double
  /// Court centre, metres ahead of the camera.
  var z: Double

  func ground(_ court: SIMD3<Double>) -> SIMD3<Double> {
    let cosine = cos(yaw)
    let sine = sin(yaw)
    return SIMD3(
      x + cosine * court.x + sine * court.z,
      court.y,
      z - sine * court.x + cosine * court.z
    )
  }
}
