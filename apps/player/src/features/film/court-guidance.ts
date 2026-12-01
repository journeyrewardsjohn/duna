import type {
  CapturedRecording,
  CaptureStatus,
  CourtObservation,
  CourtPoint,
  CourtSize,
} from "../../../modules/duna-capture";
import type {
  CaptureGuidance,
  CaptureHealth,
  CaptureLine,
  CapturePoint,
  DunaCourtCalibration,
  PreparedVideo,
} from "../../../modules/duna-video-capture";

/**
 * Turns what the recording engine reports into the shapes the capture screen,
 * the upload queue and the server already work with. Nothing here touches the
 * camera, so it can be tested on its own.
 */

export const COURT_MODEL_VERSION = "duna-court-2026-11-30";

/**
 * Where an out-of-frame near corner is placed: just below the bottom edge,
 * on its sideline. The corner editor uses the same convention.
 */
const NEAR_OFFSCREEN_Y = 1.14;

/** From this confidence up the outline can be used without asking. */
export const COURT_DETECTION_CONFIDENCE = 0.6;

/** A finished recording, ready for the upload queue. */
export interface RecordedVideo extends PreparedVideo {
  /** The engine's own id, needed to delete its copy once ours is safe. */
  readonly recordingId: string;
  readonly startedAt?: string;
  readonly endReason?: CapturedRecording["endReason"];
}

/** What the new court finder knows beyond the older calibration fields. */
export interface CourtExtras {
  readonly courtSize?: CourtSize;
  /** False when nothing with a real-world size settled short versus full. */
  readonly courtSizeCertain?: boolean;
  /** False when the net height is an assumption rather than a reading. */
  readonly netHeightSeen?: boolean;
  readonly needsConfirmation?: boolean;
  /** Which way is down in the frame, for re-projecting later. */
  readonly gravity?: readonly number[];
  readonly focalLengthOverWidth?: number;
}

export type CourtGuidance = CaptureGuidance & CourtExtras;
export type RecordedCourtCalibration = DunaCourtCalibration & CourtExtras;

export function preparedFromRecording(
  recording: CapturedRecording,
): RecordedVideo {
  return {
    recordingId: recording.recordingId,
    fileUri: recording.fileUri,
    fileName: recording.fileName,
    mimeType: recording.mimeType,
    bytes: recording.bytes,
    durationSeconds: recording.durationSeconds,
    startedAt: recording.startedAt,
    endReason: recording.endReason,
  };
}

export function healthFromStatus(status: CaptureStatus): CaptureHealth {
  return {
    state: status.healthState,
    cameraActive: status.cameraActive,
    batteryPercent: status.batteryPercent,
    batteryCharging: status.batteryCharging,
    message: status.message,
  };
}

/** 18 × 9 is the full court; anything else is treated as the short court. */
export function courtSizeForLength(courtLengthMeters: number): CourtSize {
  return courtLengthMeters >= 17 ? "full" : "short";
}

export function courtDimensions(size: CourtSize): {
  readonly courtLengthMeters: number;
  readonly courtWidthMeters: number;
} {
  return size === "full"
    ? { courtLengthMeters: 18, courtWidthMeters: 9 }
    : { courtLengthMeters: 16, courtWidthMeters: 8 };
}

function bounded(point: CourtPoint): CapturePoint {
  return {
    x: Math.max(-1.5, Math.min(2.5, point.x)),
    y: Math.max(-1.5, Math.min(2.5, point.y)),
  };
}

function inFrame(point: CourtPoint): boolean {
  return point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

/**
 * The near corner of one sideline. When that corner is behind the camera, or
 * so far below the frame that its position means nothing, it is placed where
 * the sideline crosses a line just under the bottom edge.
 */
function nearCorner(far: CourtPoint, near: CourtPoint): CapturePoint {
  const usable =
    Number.isFinite(near.x) &&
    Number.isFinite(near.y) &&
    near.y <= NEAR_OFFSCREEN_Y &&
    near.x >= -1.5 &&
    near.x <= 2.5;
  if (usable) return bounded(near);
  const rise = near.y - far.y;
  if (!Number.isFinite(rise) || Math.abs(rise) < 0.001) {
    return bounded({ x: far.x, y: NEAR_OFFSCREEN_Y });
  }
  const amount = (NEAR_OFFSCREEN_Y - far.y) / rise;
  return bounded({
    x: far.x + (near.x - far.x) * amount,
    y: NEAR_OFFSCREEN_Y,
  });
}

interface SidelineEnds {
  readonly near: CourtPoint;
  readonly far: CourtPoint;
}

/**
 * Both sidelines with their ends named the same way: the two "near" ends
 * are on one end line and the two "far" ends on the other. The engine sends
 * each sideline from one end line to the other in the same order, so the
 * two are only ever turned round together. Deciding each on its own (by
 * which end is lower in the frame) would pair the wrong ends on a court
 * seen from a corner, where one sideline runs away up the frame and the
 * other across it.
 */
function sidelineEnds(
  court: CourtObservation,
): { readonly left: SidelineEnds; readonly right: SidelineEnds } | undefined {
  const [leftFirst, leftSecond] = court.leftSideline;
  const [rightFirst, rightSecond] = court.rightSideline;
  if (!leftFirst || !leftSecond || !rightFirst || !rightSecond) {
    return undefined;
  }
  // Further down the frame is nearer the camera, judged over both lines.
  const firstIsNear =
    leftFirst.y + rightFirst.y >= leftSecond.y + rightSecond.y;
  return firstIsNear
    ? {
        left: { near: leftFirst, far: leftSecond },
        right: { near: rightFirst, far: rightSecond },
      }
    : {
        left: { near: leftSecond, far: leftFirst },
        right: { near: rightSecond, far: rightFirst },
      };
}

/** Far-left, far-right, near-right, near-left; undefined without sidelines. */
export function courtCorners(
  court: CourtObservation,
):
  | readonly [CapturePoint, CapturePoint, CapturePoint, CapturePoint]
  | undefined {
  const sidelines = sidelineEnds(court);
  if (!sidelines) return undefined;
  const { left, right } = sidelines;
  return [
    bounded(left.far),
    bounded(right.far),
    nearCorner(right.far, right.near),
    nearCorner(left.far, left.near),
  ];
}

function line(points: readonly CourtPoint[]): CaptureLine | undefined {
  const first = points[0];
  const second = points[1];
  if (!first || !second) return undefined;
  return [bounded(first), bounded(second)];
}

function grade(confidence: number): CaptureGuidance["qualityGrade"] {
  if (confidence >= 0.8) return "excellent";
  if (confidence >= COURT_DETECTION_CONFIDENCE) return "good";
  if (confidence >= 0.5) return "limited";
  return "poor";
}

function courtWarnings(court: CourtObservation): string[] {
  const warnings: string[] = [];
  if (court.needsConfirmation) {
    warnings.push("Check the outline matches your court before you record.");
  }
  if (!court.seen.farEndLine && !court.seen.nearEndLine) {
    warnings.push("Neither end line is in view; step back if you can.");
  }
  if (!court.seen.net) {
    warnings.push("The net is not clearly in view.");
  }
  if (!court.sizeCertain) {
    warnings.push(
      court.size === "short"
        ? "Assuming a short court (16 × 8 m). Change it if this is a full court."
        : "Assuming a full court (18 × 9 m). Change it if this is a short court.",
    );
  }
  return warnings;
}

/**
 * The court as the capture screen draws and saves it. With no court yet, the
 * result says so and carries only what the camera itself reports.
 */
export function guidanceFromCourt(input: {
  readonly court?: CourtObservation;
  readonly status?: CaptureStatus;
  readonly orientation: "landscape" | "portrait";
  readonly now: Date;
}): CourtGuidance {
  const { court, status } = input;
  const orientation = {
    preferredOrientation: input.orientation,
    deviceOrientation: status?.deviceOrientation,
    orientationMatches: status?.orientationMatches,
  } as const;
  const corners = court ? courtCorners(court) : undefined;
  if (!court || !corners) {
    return {
      ...orientation,
      qualityGrade: "poor",
      qualityScore: 0,
      confidence: 0,
      acceptable: false,
      courtDetected: false,
      netDetected: false,
      groundPlaneDetected: false,
      warnings: [
        "Stand behind the end line with both sidelines and the net in view.",
      ],
      calibrationMode: "automatic",
      modelVersion: COURT_MODEL_VERSION,
      calibratedAt: input.now.toISOString(),
    };
  }
  const netTopLine = court.seen.net ? line(court.netTop) : undefined;
  const nearVisible = inFrame(corners[2]) && inFrame(corners[3]);
  const manual = court.source === "manual";
  return {
    ...orientation,
    qualityGrade: manual ? "good" : grade(court.confidence),
    qualityScore: Math.round(court.confidence * 100),
    confidence: court.confidence,
    acceptable:
      (manual || court.confidence >= COURT_DETECTION_CONFIDENCE) &&
      status?.orientationMatches !== false,
    warnings: manual ? [] : courtWarnings(court),
    corners,
    netLine: line(court.netBase),
    netTopLine,
    visibleCornerCount: corners.filter(inFrame).length,
    nearLineVisible: nearVisible,
    partialCourt: !corners.every(inFrame),
    edgeVisibility: {
      far: inFrame(corners[0]) && inFrame(corners[1]),
      right: inFrame(corners[1]) && inFrame(corners[2]),
      near: nearVisible,
      left: inFrame(corners[3]) && inFrame(corners[0]),
      net: Boolean(netTopLine?.every(inFrame)),
    },
    netDetected: court.seen.net,
    courtDetected: true,
    groundPlaneDetected: true,
    calibrationMode: manual ? "manual" : "automatic",
    modelVersion: COURT_MODEL_VERSION,
    projectionSource:
      court.cameraHeightSource === "measured" ? "lidar" : "vision",
    cameraHeightMeters: court.cameraHeightMeters,
    calibratedAt: input.now.toISOString(),
    courtSize: court.size,
    courtSizeCertain: court.sizeCertain,
    netHeightSeen: court.netHeightSeen,
    needsConfirmation: court.needsConfirmation,
    gravity: court.gravity,
    focalLengthOverWidth: court.focalLengthOverWidth,
  };
}

/**
 * The court saved with a recording, for a recording picked up after the app
 * was closed (the capture screen that would normally supply it is gone).
 */
export function calibrationFromRecording(
  recording: CapturedRecording,
  now: Date,
): RecordedCourtCalibration | undefined {
  const court = recording.court;
  if (!court) return undefined;
  const guidance = guidanceFromCourt({
    court,
    orientation: recording.orientation,
    now,
  });
  if (!guidance.courtDetected) return undefined;
  return {
    ...guidance,
    courtLengthMeters: court.courtLengthMeters,
    courtWidthMeters: court.courtWidthMeters,
    netHeightMeters: court.netHeightMeters,
    preferredOrientation: recording.orientation,
  };
}

/** One short line for the setup card: what the finder is seeing right now. */
export function courtHeadline(
  guidance: CourtGuidance | undefined,
  orientation: "landscape" | "portrait",
): string {
  if (guidance?.orientationMatches === false) return `Rotate to ${orientation}`;
  if (!guidance?.courtDetected) return "Looking for the court";
  if (guidance.calibrationMode === "manual") return "Court set by you";
  return guidance.needsConfirmation ? "Check the court" : "Court found";
}
