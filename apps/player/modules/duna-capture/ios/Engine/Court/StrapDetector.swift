import Foundation

/// Finds pixels that look like part of a boundary line lying on the ground.
///
/// A boundary line is thin and long: it differs in colour from the ground
/// immediately on both sides of it, and those two sides look like each other.
/// That last part is what tells a line from an edge. A curb, a shadow
/// boundary or the rim of the sand has different colours on its two sides
/// and scores nothing. A ball or a footprint differs from its surroundings
/// in every direction rather than just across itself, and is suppressed too.
struct StrapMap {
  let width: Int
  let height: Int
  /// Strength per pixel, 0 where nothing line-like was seen.
  let strength: [Float]
  /// Which of four directions the line runs across (index of its normal:
  /// 0 = normal along x, 1 = 45°, 2 = along y, 3 = 135°).
  let normalIndex: [UInt8]

  static let normals: [(dx: Float, dy: Float)] = [
    (1, 0), (0.7071, 0.7071), (0, 1), (-0.7071, 0.7071),
  ]

  init(frame: FrameImage, ground: GroundMask) {
    width = frame.width
    height = frame.height
    let width = frame.width
    let height = frame.height
    var strength = [Float](repeating: 0, count: width * height)
    var normalIndex = [UInt8](repeating: 0, count: width * height)
    // Near lines are many pixels wide and far ones barely one, so the two
    // sides are sampled at several distances.
    let reaches: [Float] = [2, 4, 7]
    let margin = 8

    frame.luma.withUnsafeBufferPointer { luma in
      frame.cb.withUnsafeBufferPointer { cb in
        frame.cr.withUnsafeBufferPointer { cr in
          ground.density.withUnsafeBufferPointer { density in
            for row in margin..<(height - margin) {
              for column in margin..<(width - margin) {
                let index = row * width + column
                // The line itself sits in ground: skip the sky, trees, walls.
                guard density[index] > 0.35 else { continue }
                let y0 = luma[index]
                let b0 = cb[index]
                let r0 = cr[index]
                var responses: (Float, Float, Float, Float) = (0, 0, 0, 0)
                withUnsafeMutablePointer(to: &responses) { pointer in
                  let response = UnsafeMutableRawPointer(pointer)
                    .assumingMemoryBound(to: Float.self)
                  for (k, normal) in StrapMap.normals.enumerated() {
                    var best: Float = 0
                    for reach in reaches {
                      let ox = Int((normal.dx * reach).rounded())
                      let oy = Int((normal.dy * reach).rounded())
                      let a = (row + oy) * width + column + ox
                      let b = (row - oy) * width + column - ox
                      guard density[a] > 0.55, density[b] > 0.55 else { continue }
                      let da =
                        abs(y0 - luma[a]) + 2 * (abs(b0 - cb[a]) + abs(r0 - cr[a]))
                      let db =
                        abs(y0 - luma[b]) + 2 * (abs(b0 - cb[b]) + abs(r0 - cr[b]))
                      let sides =
                        abs(luma[a] - luma[b])
                        + 2 * (abs(cb[a] - cb[b]) + abs(cr[a] - cr[b]))
                      let value = min(da, db) - 1.5 * sides
                      if value > best { best = value }
                    }
                    response[k] = best
                  }
                  var top = 0
                  for k in 1..<4 where response[k] > response[top] { top = k }
                  let across = response[top]
                  let along = response[(top + 2) % 4]
                  let value = across - along
                  if value > 0 {
                    strength[index] = value
                    normalIndex[index] = UInt8(top)
                  }
                }
              }
            }
          }
        }
      }
    }
    // A real line carries on. Churned sand is full of short dark marks that
    // look line-like for a few pixels and then stop, so keep a pixel only
    // if the line it claims to be part of is also there a little way along
    // in both directions.
    var kept = [Float](repeating: 0, count: width * height)
    let reach = 10
    strength.withUnsafeBufferPointer { values in
      for row in reach..<(height - reach) {
        for column in reach..<(width - reach) {
          let index = row * width + column
          let own = values[index]
          guard own > 0 else { continue }
          let normal = StrapMap.normals[Int(normalIndex[index])]
          let alongX = -normal.dy
          let alongY = normal.dx
          var supported = 0
          for step in [-8, -4, 4, 8] {
            let baseX = Float(column) + alongX * Float(step)
            let baseY = Float(row) + alongY * Float(step)
            var found: Float = 0
            for lateral in -3...3 {
              let x = Int((baseX + normal.dx * Float(lateral)).rounded())
              let y = Int((baseY + normal.dy * Float(lateral)).rounded())
              let value = values[y * width + x]
              if value > found { found = value }
            }
            if found >= own * 0.35 { supported += 1 }
          }
          if supported >= 3 { kept[index] = own }
        }
      }
    }
    self.strength = kept
    self.normalIndex = normalIndex

    // A line far away is thinner and fainter than one at the camera's feet,
    // and so is the sand texture around it, so "strong" is judged against
    // each horizontal band of the frame separately.
    var floors = [Float](repeating: 12, count: StrapMap.bands)
    for band in 0..<StrapMap.bands {
      let rows = (band * height / StrapMap.bands)..<((band + 1) * height / StrapMap.bands)
      var values: [Float] = []
      for row in rows {
        for column in 0..<width {
          let value = kept[row * width + column]
          if value > 0 { values.append(value) }
        }
      }
      guard values.count > 50 else { continue }
      values.sort()
      floors[band] = max(9, values[Int(Double(values.count) * 0.90)])
    }
    bandFloor = floors
  }

  static let bands = 9
  /// Strength a pixel needs, per horizontal band, to count as line-like.
  let bandFloor: [Float]

  @inline(__always)
  func floor(row: Int) -> Float {
    bandFloor[min(StrapMap.bands - 1, row * StrapMap.bands / height)]
  }

  @inline(__always)
  func isStrong(_ index: Int) -> Bool {
    strength[index] >= floor(row: index / width)
  }
}
