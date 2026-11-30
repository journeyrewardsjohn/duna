import CoreGraphics
import Foundation

/// A straight line of strap pixels found in the frame.
struct ImageLine: Equatable {
  /// A point on the line (the weighted middle of its pixels).
  var point: CGPoint
  /// Unit direction.
  var direction: CGPoint
  /// How far the supporting pixels reach from `point` along `direction`.
  var start: Double
  var end: Double
  /// Sum of strap strength along it.
  var weight: Double
  /// Share of its length that actually has strap pixels. Straps are often
  /// partly buried, so this is rarely 1.
  var coverage: Double
  /// How much stronger the line is than the strips of ground just beside
  /// it. Churned sand is equally busy everywhere, so it scores about 1; a
  /// real strap stands well clear of its surroundings.
  var distinctness: Double

  var length: Double { end - start }

  func position(_ along: Double) -> CGPoint {
    CGPoint(
      x: point.x + direction.x * along,
      y: point.y + direction.y * along
    )
  }

  /// Signed distance of a pixel from the line.
  func distance(to pixel: CGPoint) -> Double {
    let dx = Double(pixel.x - point.x)
    let dy = Double(pixel.y - point.y)
    return dx * Double(-direction.y) + dy * Double(direction.x)
  }
}

/// Collects strap pixels into long straight lines.
///
/// Every strap pixel votes for the lines it could lie on; lines that many
/// pixels agree on win. A strap that dips under the sand for a stretch still
/// collects votes from both visible parts, which is why this works on real
/// courts where no line is visible end to end.
enum LineFinder {
  struct Options {
    var maximumLines = 20
    /// Shortest line worth keeping, as a share of the frame's width.
    var minimumLength = 0.12
    var minimumCoverage = 0.3
    /// Kept low on purpose. A far sideline beside a churned court barely
    /// stands out from the sand next to it, and dropping a real sideline
    /// loses the whole court, while an extra line costs only time: the
    /// assembler accepts nothing that does not make a court.
    var minimumDistinctness = 1.5
  }

  static func find(in map: StrapMap, options: Options = Options()) -> [ImageLine] {
    let width = map.width
    let height = map.height
    // Only clearly line-like pixels vote, each judged against its own band
    // of the frame.
    let bands = StrapMap.bands
    let bandFloor = map.bandFloor
    var total = 0
    for value in map.strength where value > 0 { total += 1 }
    guard total > 200 else { return [] }

    struct Pixel {
      var x: Float
      var y: Float
      var weight: Float
      var normal: UInt8
      var used: Bool
    }
    var pixels: [Pixel] = []
    for row in 0..<height {
      for column in 0..<width {
        let value = map.strength[row * width + column]
        let own = bandFloor[min(bands - 1, row * bands / height)]
        if value >= own {
          pixels.append(
            Pixel(
              x: Float(column),
              y: Float(row),
              // Weight relative to the band, capped so one very dark blob
              // cannot make a line.
              weight: min(value / own, 4) * 12,
              normal: map.normalIndex[row * width + column],
              used: false
            )
          )
        }
      }
    }

    let thetaBins = 360
    let diagonal = Float((width * width + height * height)).squareRoot()
    let rhoBins = Int(diagonal * 2) + 2
    var cosines = [Float](repeating: 0, count: thetaBins)
    var sines = [Float](repeating: 0, count: thetaBins)
    for bin in 0..<thetaBins {
      let theta = Float(bin) * .pi / Float(thetaBins)
      cosines[bin] = cos(theta)
      sines[bin] = sin(theta)
    }

    func accumulate() -> [Float] {
      var votes = [Float](repeating: 0, count: thetaBins * rhoBins)
      votes.withUnsafeMutableBufferPointer { buffer in
        for pixel in pixels where !pixel.used {
          // Vote only for lines running roughly the way this pixel's own
          // neighbourhood says the line runs.
          let centre = Int(pixel.normal) * thetaBins / 4
          for offset in -60...60 {
            let bin = ((centre + offset) % thetaBins + thetaBins) % thetaBins
            let rho = pixel.x * cosines[bin] + pixel.y * sines[bin]
            let index = bin * rhoBins + Int(rho + diagonal + 0.5)
            buffer[index] += pixel.weight
          }
        }
      }
      return votes
    }

    var lines: [ImageLine] = []
    let minimumLength = Double(width) * options.minimumLength
    var votes = accumulate()

    for round in 0..<(options.maximumLines * 3) {
      if lines.count >= options.maximumLines { break }
      // Re-count every few rounds so pixels already claimed stop voting.
      if round > 0, round % 4 == 0 { votes = accumulate() }
      // Score each candidate line against the lines just beside it. Busy
      // sand votes for every parallel line alike and cancels out; a strap
      // votes only for its own.
      var best: Float = 0
      var bestIndex = -1
      votes.withUnsafeBufferPointer { buffer in
        for bin in 0..<thetaBins {
          let base = bin * rhoBins
          for rho in 16..<(rhoBins - 16) {
            let value = buffer[base + rho]
            guard value > best else { continue }
            var beside: Float = 0
            for offset in 6...14 {
              beside += buffer[base + rho - offset] + buffer[base + rho + offset]
            }
            let score = value - 1.4 * beside / 18
            if score > best {
              best = score
              bestIndex = base + rho
            }
          }
        }
      }
      guard bestIndex >= 0, best > 12 * 10 else { break }
      let bin = bestIndex / rhoBins
      let rho = Float(bestIndex % rhoBins) - diagonal
      // Clear this peak's neighbourhood whatever happens next.
      votes.withUnsafeMutableBufferPointer { buffer in
        for db in -4...4 {
          let b = ((bin + db) % thetaBins + thetaBins) % thetaBins
          for dr in -6...6 {
            let r = bestIndex % rhoBins + dr
            if r >= 0, r < rhoBins { buffer[b * rhoBins + r] = 0 }
          }
        }
      }

      // Gather the pixels near that line and fit a line through them.
      var normalX = cosines[bin]
      var normalY = sines[bin]
      var offset = rho
      var members: [Int] = []
      for pass in 0..<3 {
        members.removeAll(keepingCapacity: true)
        let tolerance: Float = pass == 0 ? 4 : 2.5
        var sumW: Float = 0
        var sumX: Float = 0
        var sumY: Float = 0
        for (index, pixel) in pixels.enumerated() where !pixel.used {
          let distance = pixel.x * normalX + pixel.y * normalY - offset
          if abs(distance) <= tolerance {
            members.append(index)
            sumW += pixel.weight
            sumX += pixel.weight * pixel.x
            sumY += pixel.weight * pixel.y
          }
        }
        guard members.count >= 20, sumW > 0 else { break }
        let meanX = sumX / sumW
        let meanY = sumY / sumW
        var sxx: Float = 0
        var sxy: Float = 0
        var syy: Float = 0
        for index in members {
          let pixel = pixels[index]
          let dx = pixel.x - meanX
          let dy = pixel.y - meanY
          sxx += pixel.weight * dx * dx
          sxy += pixel.weight * dx * dy
          syy += pixel.weight * dy * dy
        }
        // Direction of greatest spread is the line's direction.
        let angle = 0.5 * atan2(2 * sxy, sxx - syy)
        normalX = -sin(angle)
        normalY = cos(angle)
        offset = meanX * normalX + meanY * normalY
      }
      guard members.count >= 20 else { continue }

      let directionX = normalY
      let directionY = -normalX
      var sumW: Float = 0
      var sumX: Float = 0
      var sumY: Float = 0
      for index in members {
        sumW += pixels[index].weight
        sumX += pixels[index].weight * pixels[index].x
        sumY += pixels[index].weight * pixels[index].y
      }
      let centreX = sumX / sumW
      let centreY = sumY / sumW
      // Walk along the line in short steps and note which have strap
      // pixels: that gives the line's real extent and how much is buried.
      let step: Float = 6
      var occupied: [Int: Float] = [:]
      for index in members {
        let along =
          (pixels[index].x - centreX) * directionX
          + (pixels[index].y - centreY) * directionY
        occupied[Int((along / step).rounded(.down)), default: 0] += pixels[index].weight
      }
      // Keep the longest stretch whose gaps are short: a few buried metres
      // are fine, a line that only reappears across the frame is not.
      let cells = occupied.keys.sorted()
      guard let first = cells.first else { continue }
      var bestRun = (start: first, end: first, filled: 1)
      var run = (start: first, end: first, filled: 1)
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
      let start = Double(Float(bestRun.start) * step)
      let end = Double(Float(bestRun.end + 1) * step)
      let coverage = Double(bestRun.filled) / Double(bestRun.end - bestRun.start + 1)

      var weight = 0.0
      for index in members {
        let along = Double(
          (pixels[index].x - centreX) * directionX
            + (pixels[index].y - centreY) * directionY
        )
        if along >= start - 3, along <= end + 3 {
          pixels[index].used = true
          weight += Double(pixels[index].weight)
        }
      }
      // Compare with the two strips of ground alongside, over the same
      // stretch.
      var beside = 0.0
      for pixel in pixels {
        let distance = Double(pixel.x * normalX + pixel.y * normalY - offset)
        guard abs(distance) > 6, abs(distance) <= 16 else { continue }
        let along = Double(
          (pixel.x - centreX) * directionX + (pixel.y - centreY) * directionY
        )
        if along >= start, along <= end { beside += Double(pixel.weight) }
      }
      // The line's own band is 5 px wide; the two strips total 20 px.
      let distinctness = weight / max(1, beside * 5 / 20)
      guard
        end - start >= minimumLength,
        coverage >= options.minimumCoverage,
        distinctness >= options.minimumDistinctness
      else { continue }
      // Leftover pixels of a strap already found make a second, slightly
      // skewed line along it. One line per strap.
      let middle = CGPoint(
        x: Double(centreX + directionX * Float((start + end) / 2)),
        y: Double(centreY + directionY * Float((start + end) / 2))
      )
      let repeated = lines.contains { other in
        let dot = abs(
          Double(directionX) * Double(other.direction.x)
            + Double(directionY) * Double(other.direction.y)
        )
        guard dot > cos(4 * .pi / 180), abs(other.distance(to: middle)) < 8 else {
          return false
        }
        // Along the other line, does this one's middle fall within it?
        let along =
          Double(middle.x - other.point.x) * Double(other.direction.x)
          + Double(middle.y - other.point.y) * Double(other.direction.y)
        return along > other.start - 12 && along < other.end + 12
      }
      if repeated { continue }
      lines.append(
        ImageLine(
          point: CGPoint(x: Double(centreX), y: Double(centreY)),
          direction: CGPoint(x: Double(directionX), y: Double(directionY)),
          start: start,
          end: end,
          weight: weight,
          coverage: coverage,
          distinctness: distinctness
        )
      )
    }
    return lines.sorted { $0.weight > $1.weight }
  }
}
