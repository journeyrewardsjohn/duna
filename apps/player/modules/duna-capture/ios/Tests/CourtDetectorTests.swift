import CoreGraphics
import XCTest
import simd

@testable import DunaCaptureEngine

final class CourtDetectorTests: XCTestCase {
  /// Set DUNA_COURT_DUMP to a folder to save each rendered scene as a PNG.
  private func dumpURL(_ name: String) -> URL? {
    guard let folder = ProcessInfo.processInfo.environment["DUNA_COURT_DUMP"] else {
      return nil
    }
    return URL(fileURLWithPath: folder).appendingPathComponent("\(name).png")
  }

  /// `sensor`: whether the phone's gravity reading is available (it is on a
  /// phone; it is not for a clip from the camera roll).
  private func detect(
    _ scene: SyntheticScene,
    name: String,
    sensor: Bool = true,
    measuredHeight: Double? = nil
  ) -> CourtSolution? {
    let rendered = scene.render(dumpTo: dumpURL(name))
    return CourtDetector.detect(
      frame: rendered.frame,
      fine: rendered.fine,
      intrinsics: rendered.intrinsics,
      gravity: sensor ? scene.gravity : nil,
      measuredCameraHeight: measuredHeight
    ).solution
  }

  private struct Miss {
    var centre: Double
    var height: Double
    var yaw: Double
  }

  private func miss(_ scene: SyntheticScene, _ solution: CourtSolution) -> Miss {
    // A court looks the same turned half a turn.
    var yaw = atan2(solution.axis.x, solution.axis.y) * 180 / .pi - scene.yaw
    while yaw > 90 { yaw -= 180 }
    while yaw < -90 { yaw += 180 }
    // Compare in units of the court, so a right answer with the wrong size
    // guess (which only rescales everything) is judged on its geometry.
    let rescale = scene.size.width / solution.size.width
    return Miss(
      centre: simd_length(solution.centre * rescale - scene.centre),
      height: abs(solution.cameraHeight * rescale - scene.cameraHeight)
        / scene.cameraHeight,
      yaw: abs(yaw)
    )
  }

  @discardableResult
  private func assertFound(
    _ scene: SyntheticScene,
    name: String,
    sensor: Bool = true,
    measuredHeight: Double? = nil,
    file: StaticString = #filePath,
    line: UInt = #line
  ) -> CourtSolution? {
    guard
      let solution = detect(scene, name: name, sensor: sensor, measuredHeight: measuredHeight)
    else {
      XCTFail("\(name): no court found", file: file, line: line)
      return nil
    }
    let error = miss(scene, solution)
    let detail =
      "\(name): centre off \(String(format: "%.2f m", error.centre)), camera height off \(String(format: "%.1f%%", error.height * 100)), turned \(String(format: "%.1f°", error.yaw)) off; confidence \(String(format: "%.2f", solution.confidence)), \(solution.size.rawValue) court, far end \(solution.farEndLineSeen), near end \(solution.nearEndLineSeen), net \(solution.netSeen)"
    XCTAssertLessThan(error.centre, 0.5, detail, file: file, line: line)
    XCTAssertLessThan(error.height, 0.06, detail, file: file, line: line)
    XCTAssertLessThan(error.yaw, 2, detail, file: file, line: line)
    XCTAssertGreaterThanOrEqual(
      solution.confidence, CourtDetectionTap.detectionConfidence, detail, file: file, line: line
    )
    return solution
  }

  func testPhoneBehindTheEndLine() {
    let solution = assertFound(SyntheticScene(), name: "behind-end-line")
    XCTAssertEqual(solution?.sidelinesSeen, 2)
    XCTAssertEqual(solution?.farEndLineSeen, true)
  }

  func testClipFromTheCameraRollWithNoGravityReading() {
    var scene = SyntheticScene()
    scene.seed = 11
    scene.centre = SIMD2(-0.6, 12.5)
    assertFound(scene, name: "clip-no-gravity", sensor: false)
  }

  func testPhoneOffCentreAndCourtSlightlyTurned() {
    var scene = SyntheticScene()
    scene.seed = 21
    scene.cameraHeight = 1.3
    scene.pitch = 4
    scene.roll = 1.5
    scene.centre = SIMD2(1.8, 14)
    scene.yaw = 7
    assertFound(scene, name: "off-centre")
  }

  /// The far end line is the first thing to disappear under sand. The net
  /// then has to place the court along its length.
  func testFarEndLineBuriedSoTheNetPlacesTheCourt() {
    var scene = SyntheticScene()
    scene.seed = 33
    scene.hidden = ["farEnd"]
    let solution = assertFound(scene, name: "far-end-buried")
    XCTAssertEqual(solution?.farEndLineSeen, false)
    XCTAssertEqual(solution?.netSeen, true)
  }

  func testNetHeightIsReadFromTheFrame() {
    var mens = SyntheticScene()
    mens.seed = 41
    let first = assertFound(mens, name: "mens-net")
    XCTAssertEqual(first?.netHeightSeen, true)
    XCTAssertEqual(first?.netHeight ?? 0, 2.43, accuracy: 0.07)
    XCTAssertEqual(first?.size, .short)
  }

  /// Lines alone cannot tell a short court from a full one seen from a
  /// little further away. A measured camera height can.
  func testMeasuredCameraHeightSettlesFullCourt() {
    var scene = SyntheticScene()
    scene.seed = 51
    scene.size = .full
    scene.centre = SIMD2(0.3, 15)
    let solution = assertFound(
      scene,
      name: "full-court-measured",
      measuredHeight: scene.cameraHeight
    )
    XCTAssertEqual(solution?.size, .full)
    XCTAssertEqual(solution?.sizeCertain, true)
    XCTAssertEqual(solution?.cameraHeightMeasured, true)
  }

  func testMeasuredCameraHeightAlsoGivesAWomensNetItsRealHeight() {
    var scene = SyntheticScene()
    scene.seed = 61
    scene.netHeight = 2.24
    let solution = assertFound(
      scene,
      name: "womens-net-measured",
      measuredHeight: scene.cameraHeight
    )
    XCTAssertEqual(solution?.size, .short)
    XCTAssertEqual(solution?.netHeight ?? 0, 2.24, accuracy: 0.07)
  }

  /// What the first detector fell for: a bright curb and the edge of the
  /// sand. With no straps there is no court.
  func testCurbAndSandEdgeAloneAreNotACourt() {
    var scene = SyntheticScene()
    scene.seed = 71
    scene.drawCourt = false
    scene.players = 5
    let solution = detect(scene, name: "curb-only")
    XCTAssertLessThan(solution?.confidence ?? 0, CourtDetectionTap.reportableConfidence)
  }

  func testOneSidelineIsNotEnough() {
    var scene = SyntheticScene()
    scene.seed = 81
    scene.hidden = ["rightSide", "farEnd", "nearEnd", "neighbour", "net"]
    let solution = detect(scene, name: "one-sideline")
    XCTAssertLessThan(solution?.confidence ?? 0, CourtDetectionTap.reportableConfidence)
  }

  /// A scene filmed from outside the near-left corner of the court, looking
  /// across it. `standOff`: how far the corner is in front of the phone,
  /// metres. `turn`: degrees the court's length is turned from straight
  /// ahead; about -27 puts the court's diagonal straight ahead.
  private func cornerScene(
    seed: UInt64,
    turn: Double,
    standOff: Double = 2.2,
    cameraHeight: Double = 1.6,
    pitch: Double = 6
  ) -> SyntheticScene {
    var scene = SyntheticScene()
    scene.seed = seed
    scene.cameraHeight = cameraHeight
    scene.pitch = pitch
    scene.yaw = turn
    scene.players = 2
    // Put the near-left corner a little ahead of the camera.
    scene.centre = SIMD2(0, 0)
    let corner = scene.pose.ground(
      SIMD3(-scene.size.width / 2, 0, -scene.size.length / 2)
    )
    let wanted = SIMD2(-0.2, standOff + 0.6)
    scene.centre = wanted - SIMD2(corner.x, corner.z)
    return scene
  }

  func testFilmedFromACorner() {
    let scene = cornerScene(seed: 91, turn: -27)
    let solution = assertFound(scene, name: "corner")
    XCTAssertEqual(solution?.netSeen, true)
  }

  func testFilmedFromACornerOfAFullCourtWithMeasuredHeight() {
    var scene = cornerScene(seed: 92, turn: -32, cameraHeight: 1.8)
    scene.size = .full
    scene.centre = SIMD2(0, 0)
    let corner = scene.pose.ground(SIMD3(-scene.size.width / 2, 0, -scene.size.length / 2))
    scene.centre = SIMD2(-0.2, 2.8) - SIMD2(corner.x, corner.z)
    let solution = assertFound(
      scene, name: "corner-full", measuredHeight: scene.cameraHeight
    )
    XCTAssertEqual(solution?.size, .full)
  }

  /// Corner placements at random: how far the court is turned, how far out
  /// and how high the phone is, how much it looks down.
  func testRandomSetupsFromACorner() {
    var random = SeededRandom(seed: 4242)
    let trials = 16
    var found = 0
    var confidentlyWrong = 0
    var misses: [String] = []
    let only = ProcessInfo.processInfo.environment["DUNA_COURT_ONLY"].flatMap(Int.init)
    for trial in 0..<trials {
      let scene = cornerScene(
        seed: UInt64(5000 + trial),
        turn: random.range(-48, -8),
        standOff: random.range(1.2, 3.5),
        cameraHeight: random.range(1.2, 2.4),
        pitch: random.range(3, 12)
      )
      if let only, only != trial { continue }
      let label =
        "#\(trial) camera \(String(format: "%.2f", scene.cameraHeight)) m, tilt \(String(format: "%.1f", scene.pitch))°, turned \(String(format: "%.0f", scene.yaw))°, centre \(String(format: "%.1f right %.1f out", scene.centre.x, scene.centre.y))"
      guard let solution = detect(scene, name: "corner-\(trial)") else {
        misses.append(label + " -> nothing")
        continue
      }
      let error = miss(scene, solution)
      let right = error.centre < 0.7 && error.height < 0.08 && error.yaw < 3
      if right, solution.confidence >= CourtDetectionTap.reportableConfidence {
        found += 1
      } else {
        if !right, solution.confidence >= CourtDetectionTap.detectionConfidence {
          confidentlyWrong += 1
        }
        misses.append(
          label
            + " -> centre \(String(format: "%.1f right %.1f out", solution.centre.x, solution.centre.y)), camera \(String(format: "%.2f", solution.cameraHeight)) m, turned \(String(format: "%.1f", atan2(solution.axis.x, solution.axis.y) * 180 / .pi))°, sidelines \(solution.sidelinesSeen) far \(solution.farEndLineSeen) near \(solution.nearEndLineSeen), confidence \(String(format: "%.2f", solution.confidence))"
        )
      }
    }
    print("COURT-CORNER found \(found)/\(trials); confidently wrong \(confidentlyWrong)")
    misses.forEach { print("COURT-CORNER miss \($0)") }
    XCTAssertGreaterThanOrEqual(found, Int(Double(trials) * 0.7))
    XCTAssertLessThanOrEqual(confidentlyWrong, 1)
  }

  /// Many randomly generated set-ups from behind the end line, which is how
  /// matches are filmed. Camera height, tilt, distance, sideways position,
  /// court turn, crowding, buried stretches and a buried far line all vary.
  func testRandomSetupsBehindTheEndLine() {
    var random = SeededRandom(seed: 2026)
    let trials = 30
    var found = 0
    var confidentlyWrong = 0
    var misses: [String] = []
    let only = ProcessInfo.processInfo.environment["DUNA_COURT_ONLY"].flatMap(Int.init)
    for trial in 0..<trials {
      var scene = SyntheticScene()
      scene.seed = UInt64(3000 + trial)
      scene.cameraHeight = random.range(1.0, 2.6)
      scene.pitch = random.range(0, 7)
      scene.roll = random.range(-2, 2)
      scene.centre = SIMD2(random.range(-2, 2), random.range(10.5, 16))
      scene.yaw = random.range(-8, 8)
      scene.players = Int(random.range(1, 6))
      scene.buried = random.range(0.1, 0.4)
      scene.netHeight = random.next() < 0.5 ? 2.43 : 2.24
      if random.next() < 0.3 { scene.hidden = ["farEnd"] }
      let sensor = random.next() < 0.7
      if let only, only != trial { continue }
      let label =
        "#\(trial) camera \(String(format: "%.2f", scene.cameraHeight)) m, tilt \(String(format: "%.1f", scene.pitch))°, lean \(String(format: "%.1f", scene.roll))°, centre \(String(format: "%.1f right %.1f out", scene.centre.x, scene.centre.y)), turned \(String(format: "%.0f", scene.yaw))°, hidden \(scene.hidden.sorted()), \(sensor ? "sensor" : "no sensor")"
      guard let solution = detect(scene, name: "random-\(trial)", sensor: sensor) else {
        misses.append(label + " -> nothing")
        continue
      }
      let error = miss(scene, solution)
      let right = error.centre < 0.6 && error.height < 0.07 && error.yaw < 2.5
      if right, solution.confidence >= CourtDetectionTap.detectionConfidence {
        found += 1
      } else {
        if !right, solution.confidence >= CourtDetectionTap.detectionConfidence {
          confidentlyWrong += 1
        }
        misses.append(
          label
            + " -> centre \(String(format: "%.1f right %.1f out", solution.centre.x, solution.centre.y)), camera \(String(format: "%.2f", solution.cameraHeight)) m, turned \(String(format: "%.1f", atan2(solution.axis.x, solution.axis.y) * 180 / .pi))°, far \(solution.farEndLineSeen) near \(solution.nearEndLineSeen) net \(solution.netSeen), confidence \(String(format: "%.2f", solution.confidence))"
        )
      }
    }
    print("COURT-BATCH found \(found)/\(trials); confidently wrong \(confidentlyWrong)")
    misses.forEach { print("COURT-BATCH miss \($0)") }
    XCTAssertGreaterThanOrEqual(found, Int(Double(trials) * 0.8))
    XCTAssertLessThanOrEqual(confidentlyWrong, 1)
  }
}

final class CourtGeometryTests: XCTestCase {
  func testGravityIsDownInTheFrameForEveryWayOfHoldingThePhone() {
    // Portrait, upright: gravity runs toward the bottom of the screen.
    XCTAssertEqual(
      DeviceGravity.inCameraFrame(deviceGravity: SIMD3(0, -1, 0), rotationAngle: 90),
      SIMD3(0, 1, 0)
    )
    // Landscape with the Lock button up: the screen's right edge is down.
    XCTAssertEqual(
      DeviceGravity.inCameraFrame(deviceGravity: SIMD3(-1, 0, 0), rotationAngle: 0),
      SIMD3(0, 1, 0)
    )
    // Landscape the other way up.
    XCTAssertEqual(
      DeviceGravity.inCameraFrame(deviceGravity: SIMD3(1, 0, 0), rotationAngle: 180),
      SIMD3(0, 1, 0)
    )
    // Lying on its back, lens toward the ground: gravity is along the view.
    XCTAssertEqual(
      DeviceGravity.inCameraFrame(deviceGravity: SIMD3(0, 0, -1), rotationAngle: 90),
      SIMD3(0, 0, 1)
    )
  }

  func testProjectionAndGroundLookupAreInverses() throws {
    var scene = SyntheticScene()
    scene.pitch = 8
    let camera = scene.camera
    let point = SIMD3<Double>(2.5, 0, 11)
    let pixel = try XCTUnwrap(camera.project(point))
    let back = try XCTUnwrap(camera.groundPoint(atPixel: pixel))
    XCTAssertEqual(back.x, point.x, accuracy: 1e-6)
    XCTAssertEqual(back.z, point.z, accuracy: 1e-6)
    XCTAssertEqual(camera.pitch, 8 * .pi / 180, accuracy: 1e-9)
  }

  func testPixelsAboveTheHorizonHaveNoGroundPoint() {
    let camera = SyntheticScene().camera
    XCTAssertNil(camera.groundPoint(atPixel: CGPoint(x: 960, y: 5)))
  }

  func testCameraPointingStraightDownIsRejected() {
    let scene = SyntheticScene()
    XCTAssertNil(
      GroundCamera(intrinsics: scene.intrinsics, gravity: SIMD3(0, 0, 1), height: 1.5)
    )
  }

  func testFourHandMarkedCornersGiveCourtPositionAndCameraHeight() throws {
    var scene = SyntheticScene()
    scene.cameraHeight = 2.05
    scene.pitch = 10
    scene.centre = SIMD2(-1.2, 15)
    scene.yaw = 24
    // Tapped in a scrambled order.
    let corners = scene.trueCorners.compactMap { $0 }
    XCTAssertEqual(corners.count, 4)
    let scrambled = [corners[2], corners[0], corners[3], corners[1]]

    let solution = try XCTUnwrap(
      ManualCourtSolver.solve(
        corners: scrambled,
        intrinsics: scene.intrinsics,
        gravity: scene.gravity,
        dimensions: scene.dimensions
      )
    )

    XCTAssertEqual(solution.cameraHeight, 2.05, accuracy: 0.01)
    XCTAssertEqual(solution.pose.x, -1.2, accuracy: 0.02)
    XCTAssertEqual(solution.pose.z, 15, accuracy: 0.02)
    XCTAssertEqual(solution.pose.yaw, 24 * .pi / 180, accuracy: 0.002)
    XCTAssertLessThan(solution.residual, 0.01)

    // And the same court comes back out as a drawable observation.
    let court = try XCTUnwrap(
      CourtSolution(
        manual: solution,
        size: .short,
        intrinsics: scene.intrinsics,
        gravity: scene.gravity
      )
    )
    let observation = CourtObservation(solution: court, source: .manual)
    XCTAssertEqual(observation.source, .manual)
    XCTAssertEqual(observation.farEndLine.count, 2)
    XCTAssertEqual(observation.cameraHeightMeters, 2.05, accuracy: 0.01)
  }

  func testSloppyCornersAreFlaggedByTheirResidual() throws {
    var scene = SyntheticScene()
    scene.pitch = 10
    scene.centre = SIMD2(0, 15)
    var corners = scene.trueCorners.compactMap { $0 }
    XCTAssertEqual(corners.count, 4)
    corners[2].x += 120
    corners[2].y -= 24
    let solution = try XCTUnwrap(
      ManualCourtSolver.solve(
        corners: corners,
        intrinsics: scene.intrinsics,
        gravity: scene.gravity,
        dimensions: scene.dimensions
      )
    )
    XCTAssertGreaterThan(solution.residual, 0.03)
  }

  /// A LiDAR-style depth frame of flat sand with a bag standing on it.
  func testLidarDepthGivesCameraHeightAndIgnoresObjectsOnTheSand() throws {
    var scene = SyntheticScene()
    scene.width = 256
    scene.height = 192
    scene.cameraHeight = 1.42
    scene.pitch = 22
    let camera = scene.camera
    var depths = [Float](repeating: .nan, count: scene.width * scene.height)
    for row in 0..<scene.height {
      for column in 0..<scene.width {
        guard
          let ground = camera.groundPoint(
            atPixel: CGPoint(x: Double(column), y: Double(row))
          )
        else { continue }
        var depth = camera.cameraPoint(ground).z
        // A bag 0.4 m tall in the lower right of the view.
        if column > 170, row > 120 { depth *= (1.42 - 0.4) / 1.42 }
        if depth < 5 { depths[row * scene.width + column] = Float(depth) }
      }
    }

    let result = try XCTUnwrap(
      GroundHeightEstimator.estimate(
        depths: depths,
        width: scene.width,
        height: scene.height,
        intrinsics: scene.intrinsics,
        gravity: scene.gravity
      )
    )

    XCTAssertEqual(result.cameraHeight, 1.42, accuracy: 0.03)
    XCTAssertGreaterThan(result.support, 0.5)
  }

  func testDepthFrameWithNoGroundInRangeGivesNoHeight() {
    let scene = SyntheticScene()
    let depths = [Float](repeating: .nan, count: 64 * 48)
    XCTAssertNil(
      GroundHeightEstimator.estimate(
        depths: depths,
        width: 64,
        height: 48,
        intrinsics: scene.intrinsics.scaled(toWidth: 64, height: 48),
        gravity: scene.gravity
      )
    )
  }
}
