import CoreGraphics
import Foundation
import simd

/// The two court sizes Duna meets. On sand the short court is the norm; the
/// full court is the indoor size and is sometimes marked out on sand for
/// larger groups.
enum CourtSize: String, Codable, CaseIterable {
  case short
  case full

  var width: Double { self == .short ? 8 : 9 }
  var length: Double { self == .short ? 16 : 18 }
}

/// A court assembled from what was found in one frame.
struct CourtSolution {
  /// Camera with the gravity used and the solved (or measured) height.
  var camera: GroundCamera
  /// Unit direction along the sidelines on the sand (x right, z ahead).
  var axis: SIMD2<Double>
  /// Unit direction across the court.
  var across: SIMD2<Double>
  /// Court centre on the sand, metres from the point below the camera.
  var centre: SIMD2<Double>
  var size: CourtSize
  /// True when something with a real-world size settled short versus full
  /// (a measured camera height, or a net height that fits only one).
  var sizeCertain: Bool
  var netHeight: Double
  var netHeightSeen: Bool
  var cameraHeight: Double
  var cameraHeightMeasured: Bool
  /// What was actually seen.
  var sidelinesSeen: Int
  var farEndLineSeen: Bool
  var nearEndLineSeen: Bool
  var netSeen: Bool
  var postsSeen: Int
  /// 0...1.
  var confidence: Double
  /// The two sidelines as found in the frame.
  var leftSideline: ImageLine?
  var rightSideline: ImageLine?

  func ground(along: Double, lateral: Double, height: Double = 0) -> SIMD3<Double> {
    let point = centre + axis * along + across * lateral
    return SIMD3(point.x, height, point.y)
  }

  func project(along: Double, lateral: Double, height: Double = 0) -> CGPoint? {
    camera.project(ground(along: along, lateral: lateral, height: height))
  }

  /// Corners in order around the court; nil where one is behind the camera.
  var corners: [CGPoint?] {
    let halfWidth = size.width / 2
    let halfLength = size.length / 2
    return [
      project(along: -halfLength, lateral: -halfWidth),
      project(along: -halfLength, lateral: halfWidth),
      project(along: halfLength, lateral: halfWidth),
      project(along: halfLength, lateral: -halfWidth),
    ]
  }
}

/// Turns lines found on the ground into a court.
///
/// The order of work follows what real courts reliably show:
/// 1. Two sidelines. With the camera's tilt known, lines that are parallel on
///    the sand are easy to pair, and their spacing is the court's width in
///    units of the camera's height.
/// 2. An end line, looked for only where one could be: straight across,
///    between those two sidelines. A targeted look finds a faint, far,
///    half-buried strap that a blind search would miss.
/// 3. The net, looked for one court-width in from the end line (a court is
///    twice as long as it is wide, whichever size it is), or swept for along
///    the court when no end line is in view.
/// 4. Real-world scale. Lines alone cannot tell a short court from a full
///    one seen from a little further away; a measured camera height or the
///    net's height can.
struct CourtAssembler {
  struct Inputs {
    var frame: FrameImage
    var straps: StrapMap
    var lines: [ImageLine]
    /// For the frame's own size.
    var intrinsics: CameraIntrinsics
    /// Gravity in camera coordinates, from the motion sensor. Nil only for
    /// photos and clips that carry none; it is then worked out from the
    /// lines themselves, assuming the camera was held level side to side.
    var gravity: SIMD3<Double>?
    /// From LiDAR when in range.
    var measuredCameraHeight: Double?
    /// The frame's brightness at full size, for the faint far lines.
    var fine: LumaPlane?
  }

  /// Plausible lens heights, metres: a phone lying on a bag to a fence mount.
  static let cameraHeightRange = 0.35...4.5
  static let netHeightRange = 1.95...2.50

  func solve(_ inputs: Inputs) -> CourtSolution? {
    if let gravity = inputs.gravity {
      return GroundCamera(intrinsics: inputs.intrinsics, gravity: gravity, height: 1)
        .flatMap { solve(inputs, camera: $0) }?.solution
    }
    // No sensor reading: try each tilt the lines themselves suggest and
    // keep the most convincing court.
    var best: CourtSolution?
    for gravity in gravityCandidates(inputs) {
      guard
        let camera = GroundCamera(intrinsics: inputs.intrinsics, gravity: gravity, height: 1),
        let found = solve(inputs, camera: camera)
      else { continue }
      var solution = found.solution
      // With the tilt itself a guess, more can go wrong. A phone filming a
      // court by hand or on a stand is not three metres up; and a reading
      // from one corner, which already leans on the net alone for the
      // court's size, is offered as a suggestion to check, never as a
      // detection.
      guard solution.cameraHeight <= Self.unsensedCameraHeightLimit else { continue }
      if found.fromCorner {
        solution.confidence = min(solution.confidence, Self.unsensedCornerConfidence)
      }
      if solution.confidence > (best?.confidence ?? 0) { best = solution }
    }
    return best
  }

  static let unsensedCameraHeightLimit = 3.0
  static let unsensedCornerConfidence = 0.55

  /// Tilts worth considering when no sensor gives one, radians down.
  private static let tiltRange = (-4 * Double.pi / 180)...(30 * Double.pi / 180)

  /// Court width over camera height must make sense for both court sizes.
  static let spacingRange =
    (8 / cameraHeightRange.upperBound)...(9 / cameraHeightRange.lowerBound)

  // MARK: - Gravity

  private func gravityCandidates(_ inputs: Inputs) -> [SIMD3<Double>] {
    if let gravity = inputs.gravity { return [gravity] }
    // No sensor reading: any two lines that meet above the ground could be
    // the two sidelines meeting on the horizon. Try each such pair.
    var candidates: [SIMD3<Double>] = []
    let lines = inputs.lines
    for i in 0..<lines.count {
      for j in (i + 1)..<lines.count {
        guard let meet = Self.intersection(lines[i], lines[j]) else { continue }
        let y = Double(meet.y)
        guard y > -Double(inputs.frame.height) * 0.3,
          y < Double(inputs.frame.height) * 0.75
        else { continue }
        let pitch = atan((inputs.intrinsics.cy - y) / inputs.intrinsics.fy)
        // Someone filming a court holds the phone about level or looking
        // a little down at it, never up at the sky.
        guard Self.tiltRange.contains(pitch) else { continue }
        func add(_ gravity: SIMD3<Double>) {
          if candidates.count < 20,
            !candidates.contains(where: { simd_length($0 - gravity) < 0.004 })
          {
            candidates.append(gravity)
          }
        }
        // Held level side to side: the horizon is level through that point.
        add(SIMD3(0, cos(pitch), sin(pitch)))
        // Better, when a third line crosses those two: if it is an end
        // line it is square to the sidelines on the sand, and two square
        // directions on the sand fix which way is down outright, lean and
        // all.
        let k = inputs.intrinsics
        func ray(_ pixel: CGPoint) -> SIMD3<Double> {
          SIMD3((Double(pixel.x) - k.cx) / k.fx, (Double(pixel.y) - k.cy) / k.fy, 1)
        }
        let along = simd_normalize(ray(meet))
        for (index, cross) in lines.enumerated() where index != i && index != j {
          guard cross.length > Double(inputs.frame.width) * 0.2 else { continue }
          let plane = simd_normalize(
            simd_cross(ray(cross.position(cross.start)), ray(cross.position(cross.end)))
          )
          let across = simd_cross(plane, along)
          // A line through the same far point is a third parallel line,
          // not a crossing one.
          guard simd_length(across) > 0.3 else { continue }
          var down = simd_normalize(simd_cross(along, simd_normalize(across)))
          if down.y < 0 { down = -down }
          let lean = atan2(down.x, down.y)
          guard abs(lean) < 0.12, Self.tiltRange.contains(asin(down.z)) else { continue }
          add(down)
        }
      }
    }
    candidates.append(contentsOf: cornerGravityCandidates(inputs, known: candidates))
    return candidates
  }

  /// Tilts suggested by two lines that could be a court's corner. From a
  /// corner there is no pair of lines meeting on the horizon, but the two
  /// lines at the corner are square to each other on the sand, and with the
  /// phone held level side to side only certain tilts make them so.
  private func cornerGravityCandidates(
    _ inputs: Inputs,
    known: [SIMD3<Double>]
  ) -> [SIMD3<Double>] {
    let k = inputs.intrinsics
    let width = Double(inputs.frame.width)
    let height = Double(inputs.frame.height)
    func ray(_ pixel: CGPoint) -> SIMD3<Double> {
      SIMD3((Double(pixel.x) - k.cx) / k.fx, (Double(pixel.y) - k.cy) / k.fy, 1)
    }
    /// Normal of the plane through the lens and a line in the picture.
    func plane(_ line: ImageLine) -> SIMD3<Double> {
      simd_normalize(simd_cross(ray(line.position(line.start)), ray(line.position(line.end))))
    }
    var found: [SIMD3<Double>] = []
    let lines = inputs.lines.filter { $0.length > width * 0.12 }
    for i in 0..<lines.count {
      for j in (i + 1)..<lines.count where found.count < 16 {
        // They have to meet in or near the picture, at a real angle.
        guard let meet = Self.intersection(lines[i], lines[j]),
          Double(meet.x) > -0.3 * width, Double(meet.x) < 1.3 * width,
          Double(meet.y) > 0, Double(meet.y) < 1.5 * height
        else { continue }
        let cosine = abs(
          Double(lines[i].direction.x * lines[j].direction.x)
            + Double(lines[i].direction.y * lines[j].direction.y)
        )
        guard cosine < cos(15 * .pi / 180) else { continue }
        let first = plane(lines[i])
        let second = plane(lines[j])
        // With "down" at (0, cos t, sin t), the two lines are square on the
        // sand when a quadratic in tan t is zero.
        let dot = simd_dot(first, second)
        let a = dot - first.z * second.z
        let b = -(first.y * second.z + second.y * first.z)
        let c = dot - first.y * second.y
        var roots: [Double] = []
        if abs(a) < 1e-9 {
          if abs(b) > 1e-9 { roots.append(-c / b) }
        } else {
          let inside = b * b - 4 * a * c
          guard inside >= 0 else { continue }
          roots.append((-b + inside.squareRoot()) / (2 * a))
          roots.append((-b - inside.squareRoot()) / (2 * a))
        }
        for root in roots {
          let tilt = atan(root)
          guard Self.tiltRange.contains(tilt) else { continue }
          let gravity = SIMD3(0, cos(tilt), sin(tilt))
          let repeated = (known + found).contains { simd_length($0 - gravity) < 0.006 }
          if !repeated { found.append(gravity) }
        }
      }
    }
    return found
  }

  private static func intersection(_ first: ImageLine, _ second: ImageLine) -> CGPoint? {
    let d1 = first.direction
    let d2 = second.direction
    let cross = Double(d1.x * d2.y - d1.y * d2.x)
    guard abs(cross) > 0.02 else { return nil }
    let dx = Double(second.point.x - first.point.x)
    let dy = Double(second.point.y - first.point.y)
    let t = (dx * Double(d2.y) - dy * Double(d2.x)) / cross
    return first.position(t)
  }

  // MARK: - Assembly for one camera tilt

  /// A court reading with the figure used to choose between readings.
  struct Ranked {
    var solution: CourtSolution
    var standing: Double
    /// How clearly the net was seen where this reading puts it.
    var net: Double
    /// Built from one corner rather than from two sidelines.
    var fromCorner = false
  }

  /// Two ways of assembling a court, for the two ways a court is filmed.
  /// From behind, both sidelines run away from the camera. From a corner,
  /// one sideline and one end line meet in front of the camera and run off
  /// to either side. Whichever reading is better supported wins.
  private func solve(_ inputs: Inputs, camera: GroundCamera) -> Ranked? {
    let behind = solveFromSidelines(inputs, camera: camera)
    let corner = solveFromCorner(inputs, camera: camera)
    guard let behind else { return corner }
    guard let corner else { return behind }
    // Two sidelines with an end line stopping at both of them fix a court
    // more exactly than one corner can, so that reading is believed when
    // it is a detection in its own right.
    let anchored =
      (behind.solution.farEndLineSeen || behind.solution.nearEndLineSeen)
      && behind.solution.confidence >= CourtDetectionTap.detectionConfidence
    guard anchored else {
      return corner.standing > behind.standing ? corner : behind
    }
    // Unless the two readings describe different courts and the corner
    // one has much the clearer net. Two courts can share a corner on the
    // sand, one turned a quarter turn from the other, and their lines look
    // alike; what tells them apart is which one has a net standing across
    // it. From behind a court both readings find the same net, so this
    // never overrides a true behind-the-court reading.
    let apart = simd_length(corner.solution.centre - behind.solution.centre)
    let aligned = abs(simd_dot(corner.solution.axis, behind.solution.axis))
    let different = apart > 2 || aligned < cos(20 * .pi / 180)
    if different, corner.net > behind.net + 0.25 {
      return corner
    }
    return behind
  }

  private func solveFromSidelines(_ inputs: Inputs, camera: GroundCamera) -> Ranked? {
    let width = Double(inputs.frame.width)
    let height = Double(inputs.frame.height)

    // Things standing on the sand: posts (or legs). The foot is the lower end.
    var posts: [SIMD2<Double>] = []
    for line in inputs.lines where Self.isUpright(line, camera: camera) {
      let ends = [line.position(line.start), line.position(line.end)]
      let foot = ends.max { $0.y < $1.y }!
      if let ground = camera.groundPoint(atPixel: foot) {
        posts.append(SIMD2(ground.x, ground.z))
      }
    }

    // Two ways of proposing the sidelines, because each is strong where
    // the other is weak. Searching on the sand finds broken, half-buried
    // lines in busy sand; pairing lines found in the picture finds short
    // clean stretches among clutter. Every proposal then has to pass the
    // same checks below, so proposing more costs time, not accuracy.
    var pairs = GroundLineSearch.sidelinePairs(
      straps: inputs.straps,
      camera: camera,
      spacing: Self.spacingRange,
      limit: 12
    )
    let strongestOnSand = pairs.first?.score ?? 1
    for proposal in Self.pictureLinePairs(inputs.lines, camera: camera, scale: strongestOnSand) {
      let repeated = pairs.contains {
        simd_dot($0.axis, proposal.axis) > cos(2 * .pi / 180)
          && abs($0.offsetA - proposal.offsetA) < 0.15
          && abs($0.offsetB - proposal.offsetB) < 0.15
      }
      if !repeated { pairs.append(proposal) }
    }
    pairs.sort { $0.score > $1.score }
    var best: CourtSolution?
    var bestStanding = 0.0
    var bestNetScore = 0.0
    let strongest = max(1, pairs.first?.score ?? 1)
    for pair in pairs {
      let axis = pair.axis
      let across = pair.across
      let offsetA = pair.offsetA
      let offsetB = pair.offsetB
      let spacing = offsetB - offsetA
      let middle = (offsetA + offsetB) / 2

      func pixel(along: Double, lateral: Double, up: Double = 0) -> CGPoint? {
        let point = axis * along + across * lateral
        return camera.project(SIMD3(point.x, up, point.y))
      }

      // Where along the court is there a line straight across it?
      let endLines = findEndLines(
        inputs: inputs,
        pixel: pixel,
        from: min(offsetA, offsetB),
        to: max(offsetA, offsetB),
        frameWidth: width,
        frameHeight: height
      )

      // Candidate places for the net.
      var netCandidates: [(along: Double, far: Double?, near: Double?)] = []
      for end in endLines {
        // The net is one court-width in from an end line.
        netCandidates.append((end - spacing, end, nil))
        netCandidates.append((end + spacing, nil, end))
      }
      for a in endLines {
        for b in endLines where b > a {
          if abs((b - a) - 2 * spacing) < 0.12 * spacing {
            netCandidates.append(((a + b) / 2, b, a))
          }
        }
      }
      let alongStart = min(pair.extentA.lowerBound, pair.extentB.lowerBound)
      // A sideline is two court-widths long and the net stands at its
      // middle, so no visible part of a sideline can lie beyond a corner
      // of the court. Measured in the frame, in pixels, because far away
      // one pixel is metres of sand. A found line can run on past its
      // strap into something else, so only the better-behaved of the two
      // sidelines has to agree.
      func overrun(_ image: ImageLine, lateral: Double, net: Double) -> (far: Double, near: Double) {
        func along(_ corner: CGPoint) -> Double {
          Double(corner.x - image.point.x) * Double(image.direction.x)
            + Double(corner.y - image.point.y) * Double(image.direction.y)
        }
        var far = 0.0
        var near = 0.0
        if let corner = pixel(along: net + spacing, lateral: lateral) {
          let at = along(corner)
          // These lines start at the end nearer the camera.
          far = image.end - at
        }
        if let corner = pixel(along: net - spacing, lateral: lateral) {
          let at = along(corner)
          near = at - image.start
        }
        return (far, near)
      }
      if endLines.isEmpty {
        // No end line in view: sweep along the court for the net.
        var along = max(alongStart, 1.0)
        while along < alongStart + 3 * spacing + 30 {
          netCandidates.append((along, nil, nil))
          along += max(0.03, along * 0.012)
        }
      }

      for candidate in netCandidates {
        guard candidate.along > 0.5 else { continue }
        let runA = overrun(pair.lineA, lateral: offsetA, net: candidate.along)
        let runB = overrun(pair.lineB, lateral: offsetB, net: candidate.along)
        // Far away a found line readily runs on to the curb or fence
        // behind the court, so the far allowance grows with the line.
        let farAllowance = 12 + 0.06 * min(pair.lineA.length, pair.lineB.length)
        guard min(runA.far, runB.far) < farAllowance,
          min(runA.near, runB.near) < 25
        else { continue }
        guard
          let net = bestNet(
            inputs: inputs,
            pixel: pixel,
            along: candidate.along,
            from: min(offsetA, offsetB),
            to: max(offsetA, offsetB),
            spacing: spacing
          )
        else { continue }
        // Without an end line the net must be seen clearly to count.
        let anchored = candidate.far != nil || candidate.near != nil
        guard anchored || net.score > 0.5 else { continue }

        // Posts stand at the net's line, outside the sidelines.
        let postsSeen = posts.filter { post in
          let along = simd_dot(post, axis)
          let lateral = abs(simd_dot(post, across) - middle)
          return abs(along - candidate.along) < 0.12 * spacing
            && lateral > spacing * 0.5 && lateral < spacing * 1.1
        }.count

        let scale = resolveScale(
          spacing: spacing,
          netRatio: net.score > 0.35 ? net.heightOverWidth : nil,
          measuredHeight: inputs.measuredCameraHeight
        )
        guard let scale else { continue }

        // The camera is pointed at the court it is filming: the court's
        // middle is in the picture and within a sensible distance.
        let centreGround = (axis * candidate.along + across * middle) * scale.cameraHeight
        guard simd_length(centreGround) < 35,
          let centrePixel = pixel(along: candidate.along, lateral: middle),
          centrePixel.x > -0.1 * width, centrePixel.x < 1.1 * width,
          centrePixel.y > 0, centrePixel.y < height
        else { continue }

        // Breadth of evidence: one thing is never enough, and neither is
        // a pair of lines with one line across them. To be believed a
        // court needs its sidelines plus two more things out of the far
        // end line, the near end line and the net.
        let netSeen = net.score > 0.35
        var evidence = 0.25  // two parallel sidelines
        if candidate.far != nil || candidate.near != nil { evidence += 0.20 }
        if candidate.far != nil, candidate.near != nil { evidence += 0.15 }
        if netSeen { evidence += 0.30 * min(1, net.score / 0.8) }
        evidence += 0.05 * Double(min(2, postsSeen))
        let lineQuality = min(
          1,
          (pair.lineA.distinctness + pair.lineB.distinctness) / 10
        )
        let confidence = min(1, evidence * (0.6 + 0.4 * lineQuality))
        // When two readings are backed by the same kinds of evidence,
        // the one built on the stronger pair of lines wins.
        // Among equals, the place where the net's bands line up most
        // sharply.
        let standing =
          confidence * (0.8 + 0.2 * pair.score / strongest)
          + 0.0002 * min(200, net.sharpness)
        guard standing > bestStanding else { continue }
        bestStanding = standing
        bestNetScore = net.score

        var scaled = camera
        scaled.height = scale.cameraHeight
        best = CourtSolution(
          camera: scaled,
          axis: axis,
          across: across,
          centre: centreGround,
          size: scale.size,
          sizeCertain: scale.certain,
          netHeight: scale.netHeight ?? 2.43,
          netHeightSeen: scale.netHeight != nil,
          cameraHeight: scale.cameraHeight,
          cameraHeightMeasured: inputs.measuredCameraHeight != nil,
          sidelinesSeen: 2,
          farEndLineSeen: candidate.far != nil,
          nearEndLineSeen: candidate.near != nil,
          netSeen: netSeen,
          postsSeen: postsSeen,
          confidence: confidence,
          leftSideline: pair.lineA,
          rightSideline: pair.lineB
        )
      }
    }
    return best.map { Ranked(solution: $0, standing: bestStanding, net: bestNetScore) }
  }

  /// Pairs of lines found in the picture that are parallel on the sand.
  private static func pictureLinePairs(
    _ lines: [ImageLine],
    camera: GroundCamera,
    scale: Double
  ) -> [SidelinePair] {
    struct OnSand {
      var line: ImageLine
      var near: SIMD2<Double>
      var far: SIMD2<Double>
      var direction: SIMD2<Double>
    }
    var onSand: [OnSand] = []
    for line in lines where !isUpright(line, camera: camera) {
      var points: [SIMD2<Double>] = []
      for step in 0...8 {
        let along = line.start + (line.end - line.start) * Double(step) / 8
        guard let ground = camera.groundPoint(atPixel: line.position(along)), ground.z < 80
        else { continue }
        points.append(SIMD2(ground.x, ground.z))
      }
      guard let first = points.first, let last = points.last,
        simd_length(last - first) > 0.5
      else { continue }
      // Kept so that `start` is the end nearer the camera.
      if simd_length(first) <= simd_length(last) {
        onSand.append(
          OnSand(line: line, near: first, far: last, direction: simd_normalize(last - first))
        )
      } else {
        var flipped = line
        flipped.direction = CGPoint(x: -line.direction.x, y: -line.direction.y)
        flipped.start = -line.end
        flipped.end = -line.start
        onSand.append(
          OnSand(line: flipped, near: last, far: first, direction: simd_normalize(first - last))
        )
      }
    }
    var pairs: [SidelinePair] = []
    for i in 0..<onSand.count {
      for j in (i + 1)..<onSand.count {
        let one = onSand[i]
        let other = onSand[j]
        guard simd_dot(one.direction, other.direction) > cos(3.5 * .pi / 180) else { continue }
        var axis = simd_normalize(one.direction + other.direction)
        // Only courts running away from the camera, as on the sand search.
        guard abs(axis.y) > 0.5 else { continue }
        if axis.y < 0 { axis = -axis }
        let across = SIMD2(axis.y, -axis.x)
        let offsetOne = simd_dot((one.near + one.far) / 2, across)
        let offsetOther = simd_dot((other.near + other.far) / 2, across)
        guard spacingRange.contains(abs(offsetOne - offsetOther)) else { continue }
        let left = offsetOne < offsetOther ? one : other
        let right = offsetOne < offsetOther ? other : one
        func extent(_ line: OnSand) -> ClosedRange<Double> {
          let low = simd_dot(line.near, axis)
          let high = simd_dot(line.far, axis)
          return min(low, high)...max(low, high)
        }
        let quality = min(1, max(0.3, min(one.line.distinctness, other.line.distinctness) / 4))
        pairs.append(
          SidelinePair(
            axis: axis,
            across: across,
            offsetA: min(offsetOne, offsetOther),
            offsetB: max(offsetOne, offsetOther),
            lineA: left.line,
            lineB: right.line,
            extentA: extent(left),
            extentB: extent(right),
            // A little below the best pair found on the sand, so that when
            // two readings are otherwise equal the sand search is believed.
            score: 0.8 * scale * quality
          )
        )
      }
    }
    return pairs
  }

  /// A line counts as upright when it points at the spot in the frame where
  /// all vertical things converge, which gravity gives us.
  static func isUpright(_ line: ImageLine, camera: GroundCamera) -> Bool {
    let up = camera.up
    let middle = line.position((line.start + line.end) / 2)
    var toward: SIMD2<Double>
    if abs(up.z) > 1e-3 {
      let vanishing = SIMD2(
        camera.intrinsics.fx * up.x / up.z + camera.intrinsics.cx,
        camera.intrinsics.fy * up.y / up.z + camera.intrinsics.cy
      )
      toward = vanishing - SIMD2(Double(middle.x), Double(middle.y))
    } else {
      toward = SIMD2(up.x, up.y)
    }
    guard simd_length(toward) > 1e-6 else { return false }
    toward = simd_normalize(toward)
    let direction = SIMD2(Double(line.direction.x), Double(line.direction.y))
    return abs(simd_dot(toward, direction)) > cos(7 * .pi / 180)
  }

  // MARK: - End lines

  /// Scans along the court for places where the ground has a strap running
  /// straight across between the sidelines. Returns positions along the axis.
  ///
  /// At each place it asks, point by point across the court, "is there a thin
  /// line here with ground either side?" and counts the share that say yes.
  /// Churned sand says yes here and there at random; a strap says yes most of
  /// the way across, at one place only. Using the full-size frame matters:
  /// the far end line is two or three pixels thick.
  private func findEndLines(
    inputs: Inputs,
    pixel: (Double, Double, Double) -> CGPoint?,
    from: Double,
    to: Double,
    frameWidth: Double,
    frameHeight: Double
  ) -> [Double] {
    let straps = inputs.straps
    let fine = inputs.fine
    let fineScale = fine.map { Double($0.width) / frameWidth } ?? 1
    let middle = (from + to) / 2
    let spacing = to - from
    /// Share of the points across the court, between two lateral positions
    /// at one place along it, that sit on a thin line. Nil when too few of
    /// them are in the frame to say.
    func share(along: Double, from low: Double, to high: Double, points: Int, needed: Int) -> Double? {
      guard let centrePixel = pixel(along, middle, 0),
        centrePixel.y > 0, Double(centrePixel.y) < frameHeight,
        // Direction across the court, in the frame, at this place.
        let left = pixel(along, from, 0),
        let right = pixel(along, to, 0)
      else { return nil }
      let acrossX = Double(right.x - left.x)
      let acrossY = Double(right.y - left.y)
      let acrossLength = (acrossX * acrossX + acrossY * acrossY).squareRoot()
      guard acrossLength > 30 else { return nil }
      // Unit normal to the line in the frame.
      let normalX = -acrossY / acrossLength
      let normalY = acrossX / acrossLength
      var hits = 0.0
      var count = 0.0
      for step in 1..<points {
        let lateral = low + (high - low) * Double(step) / Double(points)
        guard let point = pixel(along, lateral, 0),
          point.x >= 8, point.y >= 8,
          Double(point.x) < frameWidth - 9, Double(point.y) < frameHeight - 9
        else { continue }
        count += 1
        // Coarse map first (it also sees colour).
        var strong = false
        for dy in -1...1 {
          let index = (Int(point.y) + dy) * straps.width + Int(point.x)
          if straps.strength[index] > 0, straps.isStrong(index) { strong = true }
        }
        // Then the full-size brightness: a thin line darker or lighter than
        // the ground on both sides of it.
        if !strong, let fine {
          let x = Double(point.x) * fineScale
          let y = Double(point.y) * fineScale
          var bestResponse = 0.0
          for shift in -2...2 {
            let cx = x + normalX * Double(shift)
            let cy = y + normalY * Double(shift)
            let reach = 4.0
            let centre = fine.value(x: cx, y: cy)
            let a = fine.value(x: cx + normalX * reach, y: cy + normalY * reach)
            let b = fine.value(x: cx - normalX * reach, y: cy - normalY * reach)
            let response = min(abs(centre - a), abs(centre - b)) - 1.5 * abs(a - b)
            bestResponse = max(bestResponse, response)
          }
          if bestResponse > 14 { strong = true }
        }
        if strong { hits += 1 }
      }
      guard Int(count) >= needed else { return nil }
      return hits / count
    }

    var samples: [(along: Double, share: Double)] = []
    var along = 0.6
    while along < 60 {
      defer { along += max(0.006, along * along * 0.0009) }
      if let value = share(along: along, from: from, to: to, points: 60, needed: 24) {
        samples.append((along, value))
      }
    }
    guard samples.count > 20 else { return [] }
    var found: [Double] = []
    for index in 0..<samples.count {
      let sample = samples[index]
      guard sample.share >= 0.5 else { continue }
      // Compare with what is typical a little before and after.
      var nearby: [Double] = []
      for offset in [-14, -11, -8, -5, 5, 8, 11, 14] {
        let other = index + offset
        if other >= 0, other < samples.count { nearby.append(samples[other].share) }
      }
      guard nearby.count >= 4 else { continue }
      nearby.sort()
      let typical = nearby[nearby.count / 2]
      guard sample.share > typical + 0.28, sample.share > typical * 1.9 else { continue }
      // Keep the strongest sample of each cluster.
      if let last = found.last, abs(last - sample.along) < 0.06 * spacing {
        let lastShare = samples.first { $0.along == last }?.share ?? 0
        if sample.share > lastShare { found[found.count - 1] = sample.along }
        continue
      }
      found.append(sample.along)
    }
    // An end line stops at the corners. A line that carries on well past
    // either sideline is not this court's end line: either it is something
    // else, or these are not the sidelines. Busy sand looks a little
    // line-like everywhere, so "carries on" is judged against the sand just
    // before and after, exactly as the line itself was.
    return found.filter { along in
      let stride = max(0.006, along * along * 0.0009)
      let inside = share(along: along, from: from, to: to, points: 60, needed: 24) ?? 1
      for side in [
        (from - 0.32 * spacing, from - 0.07 * spacing),
        (to + 0.07 * spacing, to + 0.32 * spacing),
      ] {
        guard
          let outside = share(along: along, from: side.0, to: side.1, points: 16, needed: 8),
          outside >= 0.5, outside >= 0.75 * inside
        else { continue }
        var nearby: [Double] = []
        for offset in [-14.0, -11, -8, -5, 5, 8, 11, 14] {
          if let other = share(
            along: along + offset * stride, from: side.0, to: side.1, points: 16, needed: 8
          ) {
            nearby.append(other)
          }
        }
        guard nearby.count >= 4 else { continue }
        nearby.sort()
        let typical = nearby[nearby.count / 2]
        if outside > typical + 0.2 { return false }
      }
      return true
    }
  }

  // MARK: - Net

  struct NetReading {
    /// 0 none, about 1 both bands clear across the court.
    var score: Double
    var heightOverWidth: Double
    /// How sharply the two bands line up, without the ceiling `score` has.
    /// The same net can be matched from a little nearer or further by
    /// calling it a little lower or higher; this peaks at the one distance
    /// where both bands sit exactly right.
    var sharpness: Double
  }

  /// Looks for the net standing over the court at one place along it: a top
  /// band and, a metre below, a bottom band, both running across between the
  /// sidelines. Tries the range of heights a net can be at.
  ///
  /// A net band is often dark tape in front of dark trees, so no single
  /// point on it stands out. What gives it away is that it is the same all
  /// the way across: at every point along it the picture changes the same
  /// way going up off the band and the same way going down off it. Leaves,
  /// fences and crowds change every which way and cancel out when added up
  /// across the court; a band adds up.
  func bestNet(
    inputs: Inputs,
    pixel: (Double, Double, Double) -> CGPoint?,
    along: Double,
    from: Double,
    to: Double,
    spacing: Double
  ) -> NetReading? {
    let frame = inputs.frame
    typealias Colour = SIMD3<Double>
    func colour(_ point: CGPoint) -> Colour? {
      let x = Int(point.x.rounded())
      let y = Int(point.y.rounded())
      guard x >= 0, y >= 0, x < frame.width, y < frame.height else { return nil }
      let index = y * frame.width + x
      return Colour(
        Double(frame.luma[index]),
        2 * Double(frame.cb[index]),
        2 * Double(frame.cr[index])
      )
    }
    /// How band-like the picture is at this height: the agreed change going
    /// up off it and going down off it, in the weaker of the two directions.
    func bandness(height: Double) -> Double? {
      let step = 0.017 * spacing
      var up = Colour.zero
      var down = Colour.zero
      var count = 0.0
      for index in 3..<38 {
        let lateral = from + spacing * Double(index) / 40
        guard
          let c = pixel(along, lateral, height).flatMap(colour),
          let a = pixel(along, lateral, height + step).flatMap(colour),
          let b = pixel(along, lateral, height - step).flatMap(colour)
        else { continue }
        up += a - c
        down += b - c
        count += 1
      }
      guard count >= 16 else { return nil }
      up /= count
      down /= count
      var best = 0.0
      for channel in 0..<3 where up[channel] * down[channel] > 0 {
        best = max(best, min(abs(up[channel]), abs(down[channel])))
      }
      return best
    }

    var best: NetReading?
    // Net height over court width, across both court sizes and the range
    // of heights nets are set at.
    var ratio = Self.netHeightRange.lowerBound / 9
    while ratio <= Self.netHeightRange.upperBound / 8 {
      defer { ratio += 0.002 }
      let top = ratio * spacing
      // Middle of the top band, and the bottom band a metre below (a metre
      // is 1/8 or 1/9 of the width; the difference is within the band).
      guard
        let upper = bandness(height: top - 0.005 * spacing),
        let lower = bandness(height: top - 0.118 * spacing)
      else { continue }
      // The top band has to be there; the bottom one is often hidden by
      // players, so it adds confidence rather than being required.
      let score = min(1, upper / 22) * (0.6 + 0.4 * min(1, lower / 22))
      let sharpness = upper + lower
      if score > (best?.score ?? 0)
        || (score == best?.score && sharpness > (best?.sharpness ?? 0))
      {
        best = NetReading(score: score, heightOverWidth: ratio, sharpness: sharpness)
      }
    }
    return best
  }

  // MARK: - Scale

  struct Scale {
    var size: CourtSize
    var certain: Bool
    var cameraHeight: Double
    var netHeight: Double?
  }

  /// Lines give the court's width in units of camera height. Something with
  /// a known real size has to turn that into metres.
  func resolveScale(
    spacing: Double,
    netRatio: Double?,
    measuredHeight: Double?
  ) -> Scale? {
    if let measuredHeight {
      // A measured camera height settles it outright.
      let width = spacing * measuredHeight
      let size: CourtSize = abs(width - 8) <= abs(width - 9) ? .short : .full
      guard abs(width - size.width) < 0.9 else { return nil }
      return Scale(
        size: size,
        certain: abs(width - size.width) < 0.35,
        cameraHeight: measuredHeight,
        netHeight: netRatio.map { $0 * width }
      )
    }
    var options: [(size: CourtSize, netHeight: Double?, fit: Double)] = []
    for size in CourtSize.allCases {
      let cameraHeight = size.width / spacing
      guard Self.cameraHeightRange.contains(cameraHeight) else { continue }
      guard let netRatio else {
        options.append((size, nil, size == .short ? 0.6 : 0.3))
        continue
      }
      let netHeight = netRatio * size.width
      guard Self.netHeightRange.contains(netHeight) else { continue }
      // How close to a height nets are actually set at.
      let standard = [2.43, 2.24, 2.35, 2.12, 2.0]
        .map { abs($0 - netHeight) }.min() ?? 1
      // On sand the short court is the norm, so the full court has to fit
      // clearly better to be chosen without a measured height.
      let fit = max(0, 1 - standard / 0.12) * (size == .short ? 1 : 0.6)
      options.append((size, netHeight, fit))
    }
    guard let chosen = options.max(by: { $0.fit < $1.fit }) else { return nil }
    let rival = options.filter { $0.size != chosen.size }.map(\.fit).max() ?? 0
    return Scale(
      size: chosen.size,
      certain: chosen.netHeight != nil && chosen.fit - rival > 0.35,
      cameraHeight: chosen.size.width / spacing,
      netHeight: chosen.netHeight
    )
  }
}
