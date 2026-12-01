import { describe, expect, it } from "vitest";
import type {
  CaptureStatus,
  CourtObservation,
} from "../../../modules/duna-capture";
import {
  courtCorners,
  courtDimensions,
  courtHeadline,
  courtSizeForLength,
  guidanceFromCourt,
  healthFromStatus,
  preparedFromRecording,
} from "./court-guidance";

const now = new Date("2026-11-30T18:00:00.000Z");

function court(overrides: Partial<CourtObservation> = {}): CourtObservation {
  return {
    source: "automatic",
    confidence: 0.75,
    needsConfirmation: false,
    leftSideline: [
      { x: -0.4, y: 1.6 },
      { x: 0.4, y: 0.58 },
    ],
    rightSideline: [
      { x: 1.3, y: 1.5 },
      { x: 0.7, y: 0.58 },
    ],
    farEndLine: [
      { x: 0.4, y: 0.58 },
      { x: 0.7, y: 0.58 },
    ],
    nearEndLine: [],
    netBase: [
      { x: 0.33, y: 0.66 },
      { x: 0.78, y: 0.66 },
    ],
    netTop: [
      { x: 0.33, y: 0.42 },
      { x: 0.78, y: 0.42 },
    ],
    size: "short",
    sizeCertain: true,
    courtLengthMeters: 16,
    courtWidthMeters: 8,
    netHeightMeters: 2.43,
    netHeightSeen: true,
    cameraHeightMeters: 1.8,
    cameraHeightSource: "solved",
    distanceMeters: 13,
    offsetRightMeters: 0.8,
    yawDegrees: 2,
    seen: {
      sidelines: 2,
      farEndLine: true,
      nearEndLine: false,
      net: true,
      posts: 0,
    },
    gravity: [0, 0.99, 0.02],
    focalLengthOverWidth: 0.73,
    ...overrides,
  };
}

function status(overrides: Partial<CaptureStatus> = {}): CaptureStatus {
  return {
    phase: "preview",
    healthState: "preview",
    cameraActive: true,
    lensObscured: false,
    thermal: "nominal",
    batteryPercent: 80,
    batteryCharging: false,
    framesPerSecond: 30,
    droppedFrames: 0,
    deviceOrientation: "landscape",
    orientationMatches: true,
    warnings: [],
    ...overrides,
  };
}

describe("court corners", () => {
  it("puts a near corner that is out of frame just below the bottom edge, on its sideline", () => {
    const corners = courtCorners(court());
    expect(corners).toBeDefined();
    const [farLeft, farRight, nearRight, nearLeft] = corners!;
    expect(farLeft).toEqual({ x: 0.4, y: 0.58 });
    expect(farRight).toEqual({ x: 0.7, y: 0.58 });
    expect(nearLeft.y).toBeCloseTo(1.14);
    expect(nearRight.y).toBeCloseTo(1.14);
    // On the line from the far corner through the reported near point.
    const slope = (-0.4 - 0.4) / (1.6 - 0.58);
    expect(nearLeft.x).toBeCloseTo(0.4 + slope * (1.14 - 0.58));
  });

  it("keeps a near corner that is in view where it is", () => {
    const corners = courtCorners(
      court({
        leftSideline: [
          { x: 0.1, y: 0.9 },
          { x: 0.4, y: 0.5 },
        ],
        rightSideline: [
          { x: 0.9, y: 0.9 },
          { x: 0.6, y: 0.5 },
        ],
      }),
    );
    expect(corners?.[3]).toEqual({ x: 0.1, y: 0.9 });
    expect(corners?.[2]).toEqual({ x: 0.9, y: 0.9 });
  });

  it("turns both sidelines round together when they arrive far end first", () => {
    const corners = courtCorners(
      court({
        leftSideline: [
          { x: 0.4, y: 0.5 },
          { x: 0.1, y: 0.9 },
        ],
        rightSideline: [
          { x: 0.6, y: 0.5 },
          { x: 0.9, y: 0.9 },
        ],
      }),
    );
    expect(corners?.[0]).toEqual({ x: 0.4, y: 0.5 });
    expect(corners?.[1]).toEqual({ x: 0.6, y: 0.5 });
    expect(corners?.[2]).toEqual({ x: 0.9, y: 0.9 });
    expect(corners?.[3]).toEqual({ x: 0.1, y: 0.9 });
  });

  it("keeps the same end line's corners together on a court seen from a corner", () => {
    // The near sideline runs away up the frame; the far one runs across it
    // and is higher at its "near" end than the near sideline's far end.
    const corners = courtCorners(
      court({
        leftSideline: [
          { x: 0.2, y: 0.95 },
          { x: 0.05, y: 0.55 },
        ],
        rightSideline: [
          { x: 0.95, y: 0.7 },
          { x: 0.6, y: 0.5 },
        ],
      }),
    );
    // Far-left, far-right, near-right, near-left.
    expect(corners?.[0]).toEqual({ x: 0.05, y: 0.55 });
    expect(corners?.[1]).toEqual({ x: 0.6, y: 0.5 });
    expect(corners?.[2]).toEqual({ x: 0.95, y: 0.7 });
    expect(corners?.[3]).toEqual({ x: 0.2, y: 0.95 });
  });

  it("gives nothing without both sidelines", () => {
    expect(courtCorners(court({ leftSideline: [] }))).toBeUndefined();
  });

  it("keeps wild coordinates inside what the server accepts", () => {
    const corners = courtCorners(
      court({
        leftSideline: [
          { x: -40, y: 0.9 },
          { x: 0.4, y: 0.5 },
        ],
      }),
    );
    for (const corner of corners ?? []) {
      expect(corner.x).toBeGreaterThanOrEqual(-1.5);
      expect(corner.x).toBeLessThanOrEqual(2.5);
      expect(corner.y).toBeLessThanOrEqual(2.5);
    }
  });
});

describe("guidance from the court finder", () => {
  it("says so plainly when no court has been found", () => {
    const guidance = guidanceFromCourt({
      orientation: "landscape",
      status: status(),
      now,
    });
    expect(guidance.courtDetected).toBe(false);
    expect(guidance.acceptable).toBe(false);
    expect(guidance.corners).toBeUndefined();
    expect(guidance.qualityScore).toBe(0);
    expect(courtHeadline(guidance, "landscape")).toBe("Looking for the court");
  });

  it("treats a confident court as ready and carries its size and height", () => {
    const guidance = guidanceFromCourt({
      court: court(),
      orientation: "landscape",
      status: status(),
      now,
    });
    expect(guidance.acceptable).toBe(true);
    expect(guidance.qualityGrade).toBe("good");
    expect(guidance.qualityScore).toBe(75);
    expect(guidance.courtSize).toBe("short");
    expect(guidance.cameraHeightMeters).toBe(1.8);
    expect(guidance.projectionSource).toBe("vision");
    expect(guidance.nearLineVisible).toBe(false);
    expect(guidance.edgeVisibility?.far).toBe(true);
    expect(guidance.netTopLine).toHaveLength(2);
    expect(guidance.calibratedAt).toBe("2026-11-30T18:00:00.000Z");
    expect(courtHeadline(guidance, "landscape")).toBe("Court found");
  });

  it("asks for a check when the finder is only suggesting", () => {
    const guidance = guidanceFromCourt({
      court: court({
        confidence: 0.53,
        needsConfirmation: true,
        seen: {
          sidelines: 2,
          farEndLine: false,
          nearEndLine: false,
          net: true,
          posts: 0,
        },
      }),
      orientation: "landscape",
      status: status(),
      now,
    });
    expect(guidance.acceptable).toBe(false);
    expect(guidance.qualityGrade).toBe("limited");
    expect(guidance.needsConfirmation).toBe(true);
    expect(guidance.warnings[0]).toContain("Check the outline");
    expect(courtHeadline(guidance, "landscape")).toBe("Check the court");
  });

  it("says when the court size is an assumption", () => {
    const guidance = guidanceFromCourt({
      court: court({ sizeCertain: false }),
      orientation: "landscape",
      now,
    });
    expect(guidance.warnings.join(" ")).toContain("Assuming a short court");
  });

  it("marks a LiDAR-measured camera height as measured", () => {
    const guidance = guidanceFromCourt({
      court: court({ cameraHeightSource: "measured" }),
      orientation: "landscape",
      now,
    });
    expect(guidance.projectionSource).toBe("lidar");
  });

  it("accepts corners the player marked without second-guessing them", () => {
    const guidance = guidanceFromCourt({
      court: court({ source: "manual", confidence: 1 }),
      orientation: "landscape",
      status: status(),
      now,
    });
    expect(guidance.calibrationMode).toBe("manual");
    expect(guidance.acceptable).toBe(true);
    expect(guidance.warnings).toEqual([]);
    expect(courtHeadline(guidance, "landscape")).toBe("Court set by you");
  });

  it("is not ready while the phone is held the wrong way round", () => {
    const guidance = guidanceFromCourt({
      court: court(),
      orientation: "landscape",
      status: status({
        deviceOrientation: "portrait",
        orientationMatches: false,
      }),
      now,
    });
    expect(guidance.acceptable).toBe(false);
    expect(courtHeadline(guidance, "landscape")).toBe("Rotate to landscape");
  });
});

describe("recordings and camera health", () => {
  it("carries the engine's recording id so its copy can be deleted later", () => {
    const prepared = preparedFromRecording({
      recordingId: "rec-1",
      state: "finalized",
      fileUri: "file:///recordings/rec-1/duna-rec-1.mov",
      fileName: "duna-rec-1.mov",
      mimeType: "video/quicktime",
      bytes: 1_000,
      durationSeconds: 12,
      exactDurationSeconds: 12.4,
      hasAudio: true,
      codec: "h264",
      orientation: "landscape",
      width: 1920,
      height: 1080,
      framesPerSecond: 30,
      droppedFrames: 0,
      interruptions: [],
      healthLogUri: "file:///recordings/rec-1/health.jsonl",
    });
    expect(prepared).toMatchObject({
      recordingId: "rec-1",
      fileName: "duna-rec-1.mov",
      mimeType: "video/quicktime",
      durationSeconds: 12,
    });
  });

  it("passes camera health through under the names the screen already uses", () => {
    expect(
      healthFromStatus(
        status({
          healthState: "interrupted",
          cameraActive: false,
          message: "Another app is using the camera.",
        }),
      ),
    ).toEqual({
      state: "interrupted",
      cameraActive: false,
      batteryPercent: 80,
      batteryCharging: false,
      message: "Another app is using the camera.",
    });
  });
});

describe("court sizes", () => {
  it("knows the two sizes", () => {
    expect(courtSizeForLength(16)).toBe("short");
    expect(courtSizeForLength(18)).toBe("full");
    expect(courtDimensions("short")).toEqual({
      courtLengthMeters: 16,
      courtWidthMeters: 8,
    });
    expect(courtDimensions("full")).toEqual({
      courtLengthMeters: 18,
      courtWidthMeters: 9,
    });
  });
});
