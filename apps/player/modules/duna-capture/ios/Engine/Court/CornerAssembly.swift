import CoreGraphics
import Foundation
import simd

/// Assembling a court from one of its corners.
///
/// Filmed from a corner, the court shows two lines that meet square in
/// front of the camera: one sideline and one end line. Which is which is not
/// known, and neither is the court's size in the picture. The net settles
/// both: it stands one court-width along the sideline from the corner, runs
/// parallel to the end line, and is one court-width long. So each corner is
/// tried both ways round and at every plausible size, and the reading where
/// a net is actually standing in that place is kept. The far sideline and
/// far end line, where they can be seen, confirm it.
extension CourtAssembler {
  /// One of the two lines at a corner, as a ray leaving the corner.
  private struct Ray {
    var direction: SIMD2<Double>
    /// From the corner to the far end of what was seen, in camera heights.
    var reach: Double
    var line: ImageLine
    /// Set once the camera is known: whether the far end of what was seen
    /// is inside the picture. A strap that stops inside the picture stops
    /// at a corner; one that runs out of the picture says nothing.
    var endsInView = false
  }

  func solveFromCorner(_ inputs: Inputs, camera: GroundCamera) -> Ranked? {
    var lines = GroundLineSearch.lines(straps: inputs.straps, camera: camera)
    // Lines found in the picture as well: short clean stretches among
    // clutter are found better there (see the sideline search).
    for line in inputs.lines where !Self.isUpright(line, camera: camera) {
      // Only clean ones. A line found in the picture through busy sand can
      // be several degrees off its strap, and here there is no second
      // parallel line to catch that.
      guard line.distinctness >= 4, line.coverage >= 0.75 else { continue }
      guard
        let start = camera.groundPoint(atPixel: line.position(line.start)),
        let end = camera.groundPoint(atPixel: line.position(line.end))
      else { continue }
      let near = SIMD2(start.x, start.z)
      let far = SIMD2(end.x, end.z)
      guard simd_length(far - near) > 0.5, simd_length(near) < 40, simd_length(far) < 40
      else { continue }
      lines.append(
        GroundLine(
          direction: simd_normalize(far - near),
          near: near,
          far: far,
          line: line,
          strength: 0
        )
      )
    }

    var checked: [Int: Bool] = [:]
    func isStrap(_ index: Int, _ ray: Ray, from corner: SIMD2<Double>) -> Bool {
      if let known = checked[index] { return known }
      let path: (Double) -> CGPoint? = { share in
        let point = corner + ray.direction * ray.reach * (0.1 + 0.9 * share)
        return camera.project(SIMD3(point.x, 0, point.y))
      }
      let result = lineSeen(inputs, along: path)
      checked[index] = result
      return result
    }

    var best: Ranked?
    for i in 0..<lines.count {
      for j in (i + 1)..<lines.count {
        let one = lines[i]
        let other = lines[j]
        // Square on the sand?
        guard abs(simd_dot(one.direction, other.direction)) < sin(4 * .pi / 180),
          let corner = Self.meeting(one, other),
          simd_length(corner) < 25,
          let first = Self.ray(from: corner, along: one),
          let second = Self.ray(from: corner, along: other),
          // Busy sand lines up into "lines" by chance, and one of those
          // crossing a real sideline looks like a corner. Each of the two
          // lines has to be a strap, checked against the sand beside it.
          isStrap(i, first, from: corner),
          isStrap(j, second, from: corner)
        else { continue }
        for (side, end) in [(first, second), (second, first)] {
          if let found = court(inputs, camera: camera, corner: corner, side: side, end: end),
            found.standing > (best?.standing ?? 0)
          {
            best = found
          }
        }
      }
    }
    return best
  }

  // MARK: - Corners

  private static func meeting(_ one: GroundLine, _ other: GroundLine) -> SIMD2<Double>? {
    let cross = one.direction.x * other.direction.y - one.direction.y * other.direction.x
    guard abs(cross) > 0.2 else { return nil }
    let offset = other.near - one.near
    let along = (offset.x * other.direction.y - offset.y * other.direction.x) / cross
    return one.near + one.direction * along
  }

  /// The line as a ray leaving the corner, or nil when it does not end
  /// there: a strap stops at its corner, so what was seen of it has to lie
  /// on one side and start close by.
  private static func ray(from corner: SIMD2<Double>, along line: GroundLine) -> Ray? {
    let first = simd_dot(line.near - corner, line.direction)
    let second = simd_dot(line.far - corner, line.direction)
    let low = min(first, second)
    let high = max(first, second)
    // A found line can run on a little past its strap.
    let slack = 0.25 + 0.08 * (high - low)
    let direction: SIMD2<Double>
    let gap: Double
    let reach: Double
    if low >= -slack {
      direction = line.direction
      gap = max(0, low)
      reach = high
    } else if high <= slack {
      direction = -line.direction
      gap = max(0, -high)
      reach = -low
    } else {
      return nil
    }
    // Sand often covers the strap right at the corner, where feet land.
    guard reach - gap >= 0.6, gap <= max(1.5, 0.6 * (reach - gap)) else { return nil }
    return Ray(direction: direction, reach: reach, line: line.line)
  }

  // MARK: - One corner, one way round

  private func court(
    _ inputs: Inputs,
    camera: GroundCamera,
    corner: SIMD2<Double>,
    side: Ray,
    end: Ray
  ) -> Ranked? {
    let width = Double(inputs.frame.width)
    let height = Double(inputs.frame.height)
    func endsInView(_ ray: Ray) -> Bool {
      let end = corner + ray.direction * ray.reach
      guard let place = camera.project(SIMD3(end.x, 0, end.y)) else { return false }
      return place.x > 0.04 * width && place.x < 0.96 * width
        && place.y > 0.04 * height && place.y < 0.96 * height
    }
    var side = side
    var end = end
    side.endsInView = endsInView(side)
    end.endsInView = endsInView(end)
    let axis = side.direction
    // Exactly square to the sideline.
    let leaning = end.direction - axis * simd_dot(end.direction, axis)
    guard simd_length(leaning) > 0.5 else { return nil }
    let across = simd_normalize(leaning)

    func pixel(_ along: Double, _ lateral: Double, _ up: Double) -> CGPoint? {
      let point = corner + axis * along + across * lateral
      return camera.project(SIMD3(point.x, up, point.y))
    }

    /// The net one court-width along from the corner, for a court of
    /// width `spacing` (in camera heights), and how it would be scaled.
    func reading(_ spacing: Double) -> (net: NetReading, scale: Scale)? {
      guard
        let net = bestNet(
          inputs: inputs, pixel: pixel, along: spacing, from: 0, to: spacing, spacing: spacing
        ),
        // With no second line to say where along the court the net is, it
        // has to be seen clearly.
        net.score > 0.5,
        let scale = resolveScale(
          spacing: spacing,
          netRatio: net.heightOverWidth,
          measuredHeight: inputs.measuredCameraHeight
        )
      else { return nil }
      return (net, scale)
    }

    // The sideline is two court-widths long and the end line one, so what
    // was seen of each puts a floor under the court's size.
    // (`ray` already allows for a found line running on a little past its
    // strap, so the floor is held close.)
    let smallest = max(
      Self.spacingRange.lowerBound,
      0.93 * max(side.reach / 2, end.reach)
    )
    let largest = Self.spacingRange.upperBound
    guard smallest < largest else { return nil }

    /// Everything that speaks for a court of this size at this corner.
    struct Support {
      var spacing: Double
      var net: NetReading
      var scale: Scale
      var farSideline: Bool
      var farEndLine: Bool
      /// The end line was seen to stop one court-width from the corner.
      var endLineStops: Bool
      /// The sideline was seen to stop two court-widths from the corner.
      var sidelineStops: Bool
      /// The end line was seen to stop well short of a court-width. A real
      /// end line can be buried at its far end, but a short stray mark that
      /// happens to cross a sideline looks exactly like this.
      var endLineShort: Bool

      var evidence: Double {
        var total = 0.25  // two lines meeting square at a corner
        // Here the net alone says which way round the court lies and how
        // big it is, so how clearly it is seen counts all the way up.
        total += 0.30 * min(1, net.score)
        // Each of these is a second corner of the court, or a third line.
        for seen in [farSideline, farEndLine, endLineStops, sidelineStops] where seen {
          total += 0.15
        }
        if endLineShort { total -= 0.12 }
        return max(0, min(1, total))
      }
      var rank: Double { evidence + 0.0005 * min(200, net.sharpness) }
    }
    func support(_ spacing: Double) -> Support? {
      guard let found = reading(spacing) else { return nil }
      return Support(
        spacing: spacing,
        net: found.net,
        scale: found.scale,
        farSideline: lineSeen(inputs) { pixel(2 * spacing * $0, spacing, 0) },
        farEndLine: lineSeen(inputs) { pixel(2 * spacing, spacing * $0, 0) },
        endLineStops: end.endsInView && abs(end.reach - spacing) < 0.07 * spacing,
        sidelineStops: side.endsInView && abs(side.reach - 2 * spacing) < 0.14 * spacing,
        endLineShort: end.endsInView && end.reach < 0.85 * spacing
      )
    }

    // Every size, coarsely; plus the two sizes the lines themselves point
    // to by where they stop. Then finely round the best.
    var sizes: [Double] = []
    var spacing = smallest
    while spacing <= largest {
      sizes.append(spacing)
      spacing *= 1.03
    }
    for hinted in [end.reach, side.reach / 2] where hinted > smallest && hinted < largest {
      sizes.append(hinted)
    }
    var chosen: Support?
    for candidate in sizes {
      if let found = support(candidate), found.rank > (chosen?.rank ?? 0) { chosen = found }
    }
    guard let coarse = chosen else { return nil }
    for step in -8...8 where step != 0 {
      let candidate = coarse.spacing * pow(1.004, Double(step))
      guard candidate >= Self.spacingRange.lowerBound else { continue }
      if let found = support(candidate), found.rank > (chosen?.rank ?? 0) { chosen = found }
    }
    guard var chosen else { return nil }
    // Where another line of the court can be seen, it places the court far
    // more exactly than the net does: settle the size on it.
    if chosen.farSideline || chosen.farEndLine {
      func lineShare(_ spacing: Double) -> Double {
        var total = 0.0
        if chosen.farSideline {
          total += strapShare(inputs, along: { pixel(2 * spacing * $0, spacing, 0) }, shifted: 0) ?? 0
        }
        if chosen.farEndLine {
          total += strapShare(inputs, along: { pixel(2 * spacing, spacing * $0, 0) }, shifted: 0) ?? 0
        }
        return total
      }
      var bestShare = lineShare(chosen.spacing)
      for step in -12...12 where step != 0 {
        let candidate = chosen.spacing * pow(1.002, Double(step))
        let share = lineShare(candidate)
        if share > bestShare + 0.02, let found = support(candidate) {
          bestShare = share
          chosen = found
        }
      }
    } else if chosen.endLineStops {
      // Or the end line's own length, seen corner to corner.
      if let found = support(end.reach) { chosen = found }
    }
    let size = chosen.spacing

    // The camera is pointed at the court it is filming.
    let centre = corner + axis * size + across * (size / 2)
    let centreMetres = centre * chosen.scale.cameraHeight
    guard simd_length(centreMetres) < 35,
      let centrePixel = pixel(size, size / 2, 0),
      centrePixel.x > -0.1 * width, centrePixel.x < 1.1 * width,
      centrePixel.y > 0, centrePixel.y < height
    else { return nil }

    let farSideline = chosen.farSideline
    let farEndLine = chosen.farEndLine || chosen.sidelineStops
    let lineQuality = min(1, (side.line.distinctness + end.line.distinctness) / 10)
    let confidence = min(1, chosen.evidence * (0.6 + 0.4 * lineQuality))
    let standing = confidence * 0.95 + 0.0002 * min(200, chosen.net.sharpness)

    // The court is described the same way however it was found: its length
    // running away from the camera. Seen from a far corner that means
    // turning the description round; the court itself is unchanged.
    let awayFromCamera = axis.y >= 0
    let courtAxis = awayFromCamera ? axis : -axis
    var scaled = camera
    scaled.height = chosen.scale.cameraHeight
    let solution = CourtSolution(
      camera: scaled,
      axis: courtAxis,
      across: SIMD2(courtAxis.y, -courtAxis.x),
      centre: centreMetres,
      size: chosen.scale.size,
      sizeCertain: chosen.scale.certain,
      netHeight: chosen.scale.netHeight ?? 2.43,
      netHeightSeen: chosen.scale.netHeight != nil,
      cameraHeight: chosen.scale.cameraHeight,
      cameraHeightMeasured: inputs.measuredCameraHeight != nil,
      sidelinesSeen: farSideline ? 2 : 1,
      farEndLineSeen: awayFromCamera ? farEndLine : true,
      nearEndLineSeen: awayFromCamera ? true : farEndLine,
      netSeen: true,
      postsSeen: 0,
      confidence: confidence,
      leftSideline: side.line,
      rightSideline: nil
    )
    return Ranked(solution: solution, standing: standing, net: chosen.net.score, fromCorner: true)
  }

  // MARK: - Is there a line here?

  /// Whether a strap lies along a stretch of sand, given as a function
  /// from 0...1 along the stretch to a place in the frame. "Lies along it"
  /// is judged against the sand a few pixels to either side, because busy
  /// sand looks a little line-like everywhere.
  func lineSeen(_ inputs: Inputs, along path: (Double) -> CGPoint?) -> Bool {
    guard let found = strapContrast(inputs, along: path), found.own >= 0.5 else {
      return false
    }
    return found.own > found.typical + 0.28 && found.own > found.typical * 1.9
  }

  /// How much of a stretch sits on a thin line, and how much of the sand a
  /// few pixels to either side does.
  func strapContrast(
    _ inputs: Inputs,
    along path: (Double) -> CGPoint?
  ) -> (own: Double, typical: Double)? {
    guard let own = strapShare(inputs, along: path, shifted: 0) else { return nil }
    var nearby: [Double] = []
    for shift in [-13.0, -10, -7, -4, 4, 7, 10, 13] {
      if let other = strapShare(inputs, along: path, shifted: shift) { nearby.append(other) }
    }
    guard nearby.count >= 4 else { return nil }
    nearby.sort()
    return (own, nearby[nearby.count / 2])
  }

  /// Share of the points along a stretch that sit on a thin line with
  /// ground either side. `shifted` moves every point that many pixels
  /// sideways, for comparing with the sand beside the stretch. Nil when too
  /// little of the stretch is in the frame to say.
  func strapShare(
    _ inputs: Inputs,
    along path: (Double) -> CGPoint?,
    shifted: Double,
    points: Int = 48,
    needed: Int = 16
  ) -> Double? {
    let straps = inputs.straps
    let frameWidth = Double(inputs.frame.width)
    let frameHeight = Double(inputs.frame.height)
    let fine = inputs.fine
    let fineScale = fine.map { Double($0.width) / frameWidth } ?? 1
    var places: [CGPoint?] = []
    for step in 0...points { places.append(path(Double(step) / Double(points))) }
    var hits = 0.0
    var count = 0.0
    for step in 1..<points {
      guard let place = places[step] else { continue }
      // Which way the stretch runs in the frame just here.
      guard
        let before = places[step - 1] ?? places[step],
        let after = places[step + 1] ?? places[step]
      else { continue }
      let runX = Double(after.x - before.x)
      let runY = Double(after.y - before.y)
      let run = (runX * runX + runY * runY).squareRoot()
      guard run > 0.5 else { continue }
      let normalX = -runY / run
      let normalY = runX / run
      let x = Double(place.x) + normalX * shifted
      let y = Double(place.y) + normalY * shifted
      guard x >= 8, y >= 8, x < frameWidth - 9, y < frameHeight - 9 else { continue }
      count += 1
      // The coarse map first (it also sees colour).
      var strong = false
      for offset in -1...1 {
        let column = Int((x + normalX * Double(offset)).rounded())
        let row = Int((y + normalY * Double(offset)).rounded())
        let index = row * straps.width + column
        if straps.strength[index] > 0, straps.isStrong(index) { strong = true }
      }
      // Then the full-size brightness: a thin line darker or lighter than
      // the ground on both sides of it.
      if !strong, let fine {
        var response = 0.0
        for shift in -2...2 {
          let cx = x * fineScale + normalX * Double(shift)
          let cy = y * fineScale + normalY * Double(shift)
          let reach = 4.0
          let centre = fine.value(x: cx, y: cy)
          let a = fine.value(x: cx + normalX * reach, y: cy + normalY * reach)
          let b = fine.value(x: cx - normalX * reach, y: cy - normalY * reach)
          response = max(response, min(abs(centre - a), abs(centre - b)) - 1.5 * abs(a - b))
        }
        if response > 14 { strong = true }
      }
      if strong { hits += 1 }
    }
    guard Int(count) >= needed else { return nil }
    return hits / count
  }
}
