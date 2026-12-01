import CoreGraphics
import Foundation
import simd

/// Two parallel lines on the sand, found together.
struct SidelinePair {
  /// Unit direction along the lines on the sand (x right, z ahead).
  var axis: SIMD2<Double>
  /// Unit direction across them.
  var across: SIMD2<Double>
  /// Where each line sits across the court, in camera heights.
  /// `offsetA` is the smaller.
  var offsetA: Double
  var offsetB: Double
  /// The same two lines as they appear in the frame. `start` is the end
  /// nearer the camera.
  var lineA: ImageLine
  var lineB: ImageLine
  /// How far along the court each was actually seen, in camera heights.
  var extentA: ClosedRange<Double>
  var extentB: ClosedRange<Double>
  var score: Double
}

/// One line on the sand, with how much of it was seen.
struct GroundLine {
  /// Unit direction on the sand (x right, z ahead), from `near` to `far`.
  var direction: SIMD2<Double>
  /// The two ends of the stretch that was seen, in camera heights. `near`
  /// is the end that comes first along the line in the frame.
  var near: SIMD2<Double>
  var far: SIMD2<Double>
  var line: ImageLine
  var strength: Double
}

/// Finds pairs of parallel lines on the sand.
///
/// Looking for each sideline separately in the picture does not survive
/// real sand: a churned court is so full of short line-like marks that a
/// half-buried sideline is easily skewed or lost, and with one sideline
/// gone there is no court. So the two are looked for together, on the sand
/// rather than in the picture.
///
/// The phone knows which way is down, so every line-like pixel can be
/// placed on the sand. Seen from above, the sidelines are two parallel
/// lines. For each direction the court could run, every pixel is filed by
/// how far across the court it lies; a line running that way puts all its
/// pixels at one distance, however broken it is, while footprints spread
/// evenly. Two tall spikes a court-width apart, in the same direction, are
/// the sidelines.
enum GroundLineSearch {
  /// Degrees either side of straight ahead that the court may run.
  private static let yawLimit = 60.0
  private static let yawStep = 0.5
  private static let lateralLimit = 12.0
  private static let lateralStep = 0.02
  /// How close to the point under the camera a line may pass, in camera
  /// heights, before it is taken for something standing up.
  private static let uprightMargin = 0.3

  private struct Pixel {
    var x: Float
    var y: Float
    var groundX: Float
    var groundZ: Float
    /// How line-like, against the sand around it, scaled by how much
    /// strap a pixel at that distance covers.
    var weight: Float
  }

  /// One line: the way it runs and how far across it lies.
  private struct Peak {
    var yaw: Double
    var lateral: Double
    var value: Float
    var ratio: Float
  }

  private struct Candidate {
    var score: Float
    /// The line lying further left, then the one further right.
    var a: Peak
    var b: Peak
    var yaw: Double { (a.yaw + b.yaw) / 2 }
  }

  /// `spacing`: the range of distances between the two lines worth
  /// considering, in camera heights. Strongest pair first.
  static func sidelinePairs(
    straps: StrapMap,
    camera: GroundCamera,
    spacing: ClosedRange<Double>,
    limit: Int = 6
  ) -> [SidelinePair] {
    let pixels = groundPixels(straps: straps, camera: camera)
    guard pixels.count > 200 else { return [] }
    let chosen = rank(pixels: pixels, spacing: spacing, limit: limit)
    return chosen.compactMap { candidate in
      guard
        let first = imageLine(
          pixels: pixels, camera: camera,
          line: refine(pixels: pixels, peak: candidate.a)
        ),
        let second = imageLine(
          pixels: pixels, camera: camera,
          line: refine(pixels: pixels, peak: candidate.b)
        )
      else { return nil }
      // The court runs the way the two lines run on average; each line's
      // place across the court is where its seen stretch sits.
      var axis = simd_normalize(first.axis + second.axis)
      if axis.y < 0 { axis = -axis }
      let across = SIMD2(axis.y, -axis.x)
      func extent(_ ends: (SIMD2<Double>, SIMD2<Double>)) -> ClosedRange<Double> {
        let low = simd_dot(ends.0, axis)
        let high = simd_dot(ends.1, axis)
        return min(low, high)...max(low, high)
      }
      let offsetFirst = simd_dot((first.ends.0 + first.ends.1) / 2, across)
      let offsetSecond = simd_dot((second.ends.0 + second.ends.1) / 2, across)
      guard offsetFirst < offsetSecond, spacing.contains(offsetSecond - offsetFirst)
      else { return nil }
      return SidelinePair(
        axis: axis,
        across: across,
        offsetA: offsetFirst,
        offsetB: offsetSecond,
        lineA: first.line,
        lineB: second.line,
        extentA: extent(first.ends),
        extentB: extent(second.ends),
        score: Double(candidate.score)
      )
    }
  }

  /// The strongest lines for every direction, one list per direction from
  /// `-limit` degrees upward in steps of `yawStep`.
  private static func peaksByDirection(
    pixels: [Pixel],
    limit yawLimit: Double,
    count yawBins: Int
  ) -> [[Peak]] {
    let lateralBins = Int(2 * lateralLimit / lateralStep)
    var votes = [Float](repeating: 0, count: lateralBins)
    var prefix = [Float](repeating: 0, count: lateralBins + 1)
    var contrast = [Float](repeating: 0, count: lateralBins)
    var ratio = [Float](repeating: 0, count: lateralBins)
    var peaksByYaw: [[Peak]] = []

    for yawBin in 0..<yawBins {
      let yaw = (-yawLimit + Double(yawBin) * yawStep) * .pi / 180
      let cosine = Float(cos(yaw))
      let sine = Float(sin(yaw))
      for index in 0..<lateralBins { votes[index] = 0 }
      votes.withUnsafeMutableBufferPointer { buffer in
        for pixel in pixels {
          let lateral = pixel.groundX * cosine - pixel.groundZ * sine
          let position = (lateral + Float(lateralLimit)) / Float(lateralStep)
          let bin = Int(position)
          guard bin >= 0, bin < lateralBins - 1 else { continue }
          let share = position - Float(bin)
          buffer[bin] += pixel.weight * (1 - share)
          buffer[bin + 1] += pixel.weight * share
        }
      }
      for index in 0..<lateralBins { prefix[index + 1] = prefix[index] + votes[index] }
      // Each place is judged against the sand a hand's width to either
      // side, so that busy sand, which is busy everywhere, cancels out.
      for index in 14..<(lateralBins - 14) {
        let own = prefix[index + 2] - prefix[index - 1]
        let beside =
          (prefix[index + 13] - prefix[index + 5] + prefix[index - 4] - prefix[index - 12])
          * 3 / 16
        contrast[index] = own - 1.4 * beside
        ratio[index] = own / (beside + 1)
      }
      var found: [(bin: Int, value: Float)] = []
      for index in 15..<(lateralBins - 15) {
        let value = contrast[index]
        guard value > 30, ratio[index] > 1.8,
          value >= contrast[index - 1], value > contrast[index + 1]
        else { continue }
        // A post, or a player's legs, standing on the sand looks from one
        // camera exactly like a line on the sand running straight away
        // from the camera's feet. Such lines are left out. The cost: a
        // sideline cannot be found if the phone stands in line with it.
        let lateral = -lateralLimit + Double(index) * lateralStep
        guard abs(lateral) > uprightMargin else { continue }
        found.append((index, value))
      }
      found.sort { $0.value > $1.value }
      // One spike per line: drop weaker ones right beside a stronger.
      var kept: [Peak] = []
      for peak in found where kept.count < 6 {
        let lateral = -lateralLimit + Double(peak.bin) * lateralStep
        if !kept.contains(where: { abs($0.lateral - lateral) < 0.16 }) {
          kept.append(Peak(yaw: yaw, lateral: lateral, value: peak.value, ratio: ratio[peak.bin]))
        }
      }
      peaksByYaw.append(kept)
    }
    return peaksByYaw
  }

  /// Single lines on the sand running in any direction, strongest first.
  /// From a corner of the court the two lines that meet there run off to
  /// either side rather than away from the camera, so the sideline search
  /// above (which looks for a pair running roughly away) cannot see them.
  static func lines(
    straps: StrapMap,
    camera: GroundCamera,
    limit: Int = 14
  ) -> [GroundLine] {
    let pixels = groundPixels(straps: straps, camera: camera)
    guard pixels.count > 200 else { return [] }
    // Half a turn covers every direction a line can run.
    let yawBins = Int(180 / yawStep)
    let all = peaksByDirection(pixels: pixels, limit: 90, count: yawBins)
      .flatMap { $0 }
      .sorted { $0.value > $1.value }
    var chosen: [Peak] = []
    for peak in all where chosen.count < limit {
      let repeated = chosen.contains { other in
        // The same line seen at a neighbouring direction, including across
        // the wrap from one end of the half turn to the other.
        var turn = abs(other.yaw - peak.yaw)
        var lateral = other.lateral
        if turn > .pi / 2 {
          turn = .pi - turn
          lateral = -lateral
        }
        return turn < 5 * .pi / 180 && abs(lateral - peak.lateral) < 0.6
      }
      if !repeated { chosen.append(peak) }
    }
    return chosen.compactMap { peak in
      guard let found = imageLine(
        pixels: pixels, camera: camera, line: refine(pixels: pixels, peak: peak)
      ) else { return nil }
      return GroundLine(
        direction: simd_normalize(found.ends.1 - found.ends.0),
        near: found.ends.0,
        far: found.ends.1,
        line: found.line,
        strength: Double(peak.value)
      )
    }
  }

  private static func rank(
    pixels: [Pixel],
    spacing: ClosedRange<Double>,
    limit: Int
  ) -> [Candidate] {
    let yawBins = Int(2 * yawLimit / yawStep) + 1
    let peaksByYaw = peaksByDirection(pixels: pixels, limit: yawLimit, count: yawBins)

    // Real straps are never perfectly straight or perfectly parallel, and
    // the tilt reading is never perfect either, so two lines may differ in
    // direction by a couple of degrees and still be a pair.
    var candidates: [Candidate] = []
    let reach = Int(2.5 / yawStep)
    for first in 0..<yawBins {
      for second in first...min(yawBins - 1, first + reach) {
        for (i, one) in peaksByYaw[first].enumerated() {
          for (j, other) in peaksByYaw[second].enumerated() {
            if first == second, j <= i { continue }
            guard spacing.contains(abs(one.lateral - other.lateral)) else { continue }
            // The weaker line decides: a court needs both.
            let weaker = min(one.value, other.value)
            let stronger = max(one.value, other.value)
            let apart = Float(second - first)
            candidates.append(
              Candidate(
                score: (weaker + 0.3 * stronger) * (1 - 0.04 * apart),
                a: one.lateral < other.lateral ? one : other,
                b: one.lateral < other.lateral ? other : one
              )
            )
          }
        }
      }
    }

    candidates.sort { $0.score > $1.score }
    var chosen: [Candidate] = []
    for candidate in candidates where chosen.count < limit {
      let repeated = chosen.contains {
        abs($0.yaw - candidate.yaw) < 3 * .pi / 180
          && abs($0.a.lateral - candidate.a.lateral) < 0.3
          && abs($0.b.lateral - candidate.b.lateral) < 0.3
      }
      if !repeated { chosen.append(candidate) }
    }
    return chosen
  }

  // MARK: - Pixels on the sand

  private static func groundPixels(straps: StrapMap, camera: GroundCamera) -> [Pixel] {
    let k = camera.intrinsics
    var pixels: [Pixel] = []
    for row in 0..<straps.height {
      let floor = straps.floor(row: row)
      for column in 0..<straps.width {
        let value = straps.strength[row * straps.width + column]
        guard value >= floor else { continue }
        let ray = SIMD3<Double>(
          (Double(column) - k.cx) / k.fx,
          (Double(row) - k.cy) / k.fy,
          1
        )
        let vertical = simd_dot(ray, camera.up)
        guard vertical < -1e-4 else { continue }
        // Camera height taken as 1: distances are in camera heights.
        let distance = 1 / -vertical
        let x = simd_dot(ray, camera.right) * distance
        let z = simd_dot(ray, camera.forward) * distance
        guard z > 0.3, z < 25, abs(x) < 25 else { continue }
        // One pixel far away stands for much more strap than one at the
        // camera's feet. Without this the near end of a sideline outvotes
        // the far end and the direction is poorly held.
        let reach = Float(pow(min(z, 14), 1.5) / 10)
        pixels.append(
          Pixel(
            x: Float(column),
            y: Float(row),
            groundX: Float(x),
            groundZ: Float(z),
            weight: min(value / floor, 6) * reach
          )
        )
      }
    }
    return pixels
  }

  // MARK: - Fine adjustment

  /// Settles one line's direction and position more finely than the first
  /// pass.
  private static func refine(pixels: [Pixel], peak: Peak) -> Peak {
    let cosine = Float(cos(peak.yaw))
    let sine = Float(sin(peak.yaw))
    let near = pixels.filter { pixel in
      abs(Double(pixel.groundX * cosine - pixel.groundZ * sine) - peak.lateral) < 0.5
    }
    let step = 0.01
    let bins = 100
    var best = peak
    var bestValue: Float = -1
    for turn in -6...6 {
      let yaw = peak.yaw + Double(turn) * 0.1 * .pi / 180
      let cosine = Float(cos(yaw))
      let sine = Float(sin(yaw))
      var values = [Float](repeating: 0, count: bins)
      for pixel in near {
        let lateral = Double(pixel.groundX * cosine - pixel.groundZ * sine)
        let bin = Int(((lateral - peak.lateral) / step).rounded()) + bins / 2
        if bin >= 0, bin < bins { values[bin] += pixel.weight }
      }
      var top = 2
      var topValue: Float = -1
      for index in 2..<(bins - 2) {
        let value = values[index - 1] + values[index] + values[index + 1]
        if value > topValue {
          topValue = value
          top = index
        }
      }
      guard topValue > bestValue else { continue }
      var sum: Float = 0
      var moment: Float = 0
      for index in (top - 2)...(top + 2) {
        sum += values[index]
        moment += values[index] * Float(index)
      }
      let centre = sum > 0 ? Double(moment / sum) : Double(top)
      bestValue = topValue
      best.yaw = yaw
      best.lateral = peak.lateral + (centre - Double(bins / 2)) * step
    }
    return best
  }

  // MARK: - Back to the picture

  /// The line as it lies in the frame, with how much of it was seen.
  private static func imageLine(
    pixels: [Pixel],
    camera: GroundCamera,
    line peak: Peak
  ) -> (line: ImageLine, axis: SIMD2<Double>, ends: (SIMD2<Double>, SIMD2<Double>))? {
    let axis = SIMD2(sin(peak.yaw), cos(peak.yaw))
    let across = SIMD2(cos(peak.yaw), -sin(peak.yaw))
    let offset = peak.lateral
    let focal = Float(camera.intrinsics.fx)
    var members: [(pixel: Pixel, along: Double)] = []
    for pixel in pixels {
      let lateral =
        Double(pixel.groundX) * across.x + Double(pixel.groundZ) * across.y
      // Two and a half pixels either side, whatever the distance.
      let tolerance = max(0.025, Double(2.5 * pixel.groundZ / focal))
      guard abs(lateral - offset) <= tolerance else { continue }
      members.append(
        (pixel, Double(pixel.groundX) * axis.x + Double(pixel.groundZ) * axis.y)
      )
    }
    guard members.count >= 12,
      let nearest = members.map(\.along).min(),
      let farthest = members.map(\.along).max()
    else { return nil }
    func project(_ along: Double) -> CGPoint? {
      let point = axis * along + across * offset
      return camera.project(SIMD3(point.x, 0, point.y) * camera.height)
    }
    guard let from = project(nearest), let to = project(farthest) else { return nil }
    let length = hypot(Double(to.x - from.x), Double(to.y - from.y))
    guard length > 20 else { return nil }
    let direction = CGPoint(
      x: Double(to.x - from.x) / length,
      y: Double(to.y - from.y) / length
    )
    // Walk along it in short steps noting which have strap pixels, and
    // keep the longest stretch whose gaps are short.
    let step = 6.0
    var occupied: [Int: Double] = [:]
    for member in members {
      let along =
        (Double(member.pixel.x) - Double(from.x)) * Double(direction.x)
        + (Double(member.pixel.y) - Double(from.y)) * Double(direction.y)
      occupied[Int((along / step).rounded(.down)), default: 0] += Double(member.pixel.weight)
    }
    let cells = occupied.keys.sorted()
    guard let firstCell = cells.first else { return nil }
    var bestRun = (start: firstCell, end: firstCell, filled: 1)
    var run = bestRun
    for cell in cells.dropFirst() {
      if cell - run.end <= 10 {
        run.end = cell
        run.filled += 1
      } else {
        if run.end - run.start > bestRun.end - bestRun.start { bestRun = run }
        run = (cell, cell, 1)
      }
    }
    if run.end - run.start > bestRun.end - bestRun.start { bestRun = run }
    let start = Double(bestRun.start) * step
    let end = Double(bestRun.end + 1) * step
    guard end - start >= 40 else { return nil }
    var weight = 0.0
    for (cell, value) in occupied where cell >= bestRun.start && cell <= bestRun.end {
      weight += value
    }
    let line = ImageLine(
      point: from,
      direction: direction,
      start: start,
      end: end,
      weight: weight,
      coverage: Double(bestRun.filled) / Double(bestRun.end - bestRun.start + 1),
      distinctness: Double(peak.ratio)
    )
    /// Where a place on the line in the frame is on the sand.
    func ground(_ position: Double, otherwise along: Double) -> SIMD2<Double> {
      camera.groundPoint(atPixel: line.position(position))
        .map { SIMD2($0.x, $0.z) / camera.height }
        ?? axis * along + across * offset
    }
    return (line, axis, (ground(start, otherwise: nearest), ground(end, otherwise: farthest)))
  }
}
