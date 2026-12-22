import { describe, expect, it } from "vitest";
import {
  courtCalibrationChecklist,
  draggedAnchorPoint,
  edgeDragGain,
  deriveNetLine,
  edgeVisibility,
  geometryFromGuidance,
  geometrySettings,
  moveAntennaAnchor,
  moveCourtCorner,
  moveNetTopAnchor,
  moveNetTopLine,
  nearLineStep,
  shiftNearLine,
  toggleAntennas,
  visibleCornerCount,
  withNearLineOffscreen,
} from "./court-calibration";

describe("court calibration geometry", () => {
  it("keeps an intentionally off-screen near line instead of clamping it", () => {
    const partial = withNearLineOffscreen(geometryFromGuidance(undefined));

    expect(partial.corners[2].y).toBeGreaterThan(1);
    expect(partial.corners[3].y).toBeGreaterThan(1);
    expect(partial.nearLineVisible).toBe(false);
    expect(partial.edgeVisibility.near).toBe(false);
    expect(visibleCornerCount(partial)).toBe(2);
  });

  it("derives the ground-plane net line halfway along a 16-by-8 court", () => {
    const geometry = geometryFromGuidance(undefined);
    const net = deriveNetLine(geometry.corners);

    expect(net[0].x).toBeCloseTo(
      (geometry.corners[0].x + geometry.corners[3].x) / 2,
    );
    expect(net[1].y).toBeCloseTo(
      (geometry.corners[1].y + geometry.corners[2].y) / 2,
    );
  });

  it("preserves manual geometry fields for Vision remote sync", () => {
    let geometry = moveCourtCorner(geometryFromGuidance(undefined), 3, {
      x: -0.12,
      y: 1.18,
    });
    geometry = toggleAntennas(geometry, true);
    const saved = geometrySettings(geometry);
    const restored = geometryFromGuidance(undefined, saved);

    expect(restored.corners[3]).toEqual({ x: -0.12, y: 1.18 });
    expect(restored.mode).toBe("manual");
    expect(restored.antennaPoints).toHaveLength(2);
    expect(restored.edgeVisibility).toEqual(
      edgeVisibility(restored.corners, restored.netTopLine),
    );
  });

  it("keeps antenna tips attached to the net and lets each tip be refined", () => {
    let geometry = toggleAntennas(geometryFromGuidance(undefined), true);
    const originalTip = geometry.antennaPoints![0];
    const originalNet = geometry.netLine[0];
    geometry = moveNetTopAnchor(geometry, 0, {
      x: originalNet.x + 0.1,
      y: originalNet.y - 0.2,
    });

    expect(geometry.antennaPoints![0]).toEqual({
      x: originalTip.x + 0.1,
      y: originalTip.y - 0.2,
    });
    geometry = moveAntennaAnchor(geometry, 0, { x: 0.2, y: 0.12 });
    expect(geometry.antennaPoints![0]).toEqual({ x: 0.2, y: 0.12 });
  });

  it("moves the complete net and its antennas as one rigid guide", () => {
    let geometry = toggleAntennas(geometryFromGuidance(undefined), true);
    const originalNet = geometry.netTopLine ?? geometry.netLine;
    const originalAntennas = geometry.antennaPoints!;
    const center = {
      x: (originalNet[0].x + originalNet[1].x) / 2 + 0.12,
      y: (originalNet[0].y + originalNet[1].y) / 2 - 0.08,
    };

    geometry = moveNetTopLine(geometry, center);

    expect(geometry.netTopLine![0]).toEqual({
      x: originalNet[0].x + 0.12,
      y: originalNet[0].y - 0.08,
    });
    expect(geometry.netTopLine![1].x - geometry.netTopLine![0].x).toBeCloseTo(
      originalNet[1].x - originalNet[0].x,
    );
    expect(geometry.antennaPoints![1]).toEqual({
      x: originalAntennas[1].x + 0.12,
      y: originalAntennas[1].y - 0.08,
    });
  });

  it("walks the player through each missing calibration signal", () => {
    const initial = courtCalibrationChecklist(undefined, "landscape");
    expect(initial.find((step) => step.active)?.id).toBe("ground");

    const framed = courtCalibrationChecklist(
      {
        acceptable: false,
        calibratedAt: "2026-08-17T12:00:00.000Z",
        confidence: 0.8,
        courtDetected: true,
        groundPlaneDetected: true,
        lidarAvailable: true,
        netDetected: true,
        orientationMatches: true,
        preferredOrientation: "landscape",
        qualityGrade: "good",
        qualityScore: 72,
        visibleCornerCount: 3,
        warnings: [],
      },
      "landscape",
    );

    expect(framed.find((step) => step.active)?.id).toBe("coverage");
    expect(framed.find((step) => step.id === "ground")?.detail).toContain(
      "LiDAR",
    );

    const obstructed = courtCalibrationChecklist(
      {
        acceptable: false,
        calibratedAt: "2026-09-02T12:00:00.000Z",
        confidence: 0.22,
        foregroundObstructionLikely: true,
        orientationMatches: true,
        preferredOrientation: "landscape",
        qualityGrade: "limited",
        qualityScore: 48,
        warnings: ["A close grid may be crossing the camera view."],
      },
      "landscape",
    );
    expect(obstructed.find((step) => step.active)?.id).toBe("clear-view");
    expect(
      obstructed.find((step) => step.id === "clear-view")?.detail,
    ).toContain("close grid");
  });
});

describe("pushing court corners beyond the frame", () => {
  it("moves the near line further out along its sidelines, a step at a time", () => {
    const start = withNearLineOffscreen(geometryFromGuidance(undefined));
    const further = shiftNearLine(start, nearLineStep);
    const nearY = (g: typeof start) => (g.corners[2].y + g.corners[3].y) / 2;

    expect(nearY(further)).toBeCloseTo(nearY(start) + nearLineStep);
    // The far corners stay; the near corners spread along the sidelines.
    expect(further.corners[0]).toEqual(start.corners[0]);
    expect(further.corners[2].x).toBeGreaterThan(start.corners[2].x);
    expect(further.corners[3].x).toBeLessThan(start.corners[3].x);
    expect(further.nearLineVisible).toBe(false);

    const closer = shiftNearLine(further, -nearLineStep * 3);
    expect(nearY(closer)).toBeLessThan(1);
    expect(closer.nearLineVisible).toBe(closer.edgeVisibility.near);
  });

  it("never pulls the near line past the far line", () => {
    const geometry = geometryFromGuidance(undefined);
    const squashed = shiftNearLine(geometry, -5);
    expect(squashed.corners[2].y).toBeGreaterThan(geometry.corners[1].y);
  });

  it("follows the finger on screen and gains five times beyond the frame", () => {
    const middle = draggedAnchorPoint({ x: 0.5, y: 0.5 }, 0.1, 0.1);
    expect(middle.x).toBeCloseTo(0.6);
    expect(middle.y).toBeCloseTo(0.6);

    // An off-screen corner drawn at the bottom edge: a short drag down still
    // carries it much further.
    const offscreen = draggedAnchorPoint({ x: 0.1, y: 1.2 }, 0, 0.04);
    expect(offscreen.y).toBeCloseTo(1.2 + 0.04 * edgeDragGain);

    // Back toward the middle it returns at the same rate it went out.
    const out = draggedAnchorPoint({ x: 0.5, y: 0.9 }, 0, 0.1);
    expect(out.y).toBeCloseTo(1);
    const further = draggedAnchorPoint(out, 0, 0.06);
    expect(further.y).toBeCloseTo(1.3);
    const returned = draggedAnchorPoint(further, 0, -0.16);
    expect(returned.y).toBeCloseTo(0.9);
  });
});
