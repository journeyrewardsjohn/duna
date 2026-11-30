import type { StyleProp, ViewStyle } from "react-native";

export type CapturePhase =
  | "idle"
  | "preview"
  /** Record was pressed; waiting for the first frame to reach the file. */
  | "starting"
  | "recording"
  /** iOS has taken the camera for a moment (a call, system pressure). */
  | "interrupted"
  /** Frames stopped unexpectedly; the camera is being restarted. */
  | "recovering"
  | "finishing"
  | "failed";

export type CaptureWarning =
  "hot" | "very-hot" | "battery-critical" | "storage-low" | "storage-full";

export type CaptureEndReason =
  | "user-stopped"
  | "entered-background"
  | "camera-lost"
  | "storage-full"
  | "writer-failed"
  | "recovered-after-crash";

export interface CaptureOptions {
  readonly audioEnabled?: boolean;
  readonly orientation?: "landscape" | "portrait";
  /** H.264 plays everywhere today; HEVC roughly halves the upload. */
  readonly codec?: "h264" | "hevc";
  readonly videoBitsPerSecond?: number;
}

export interface CaptureStatus {
  readonly phase: CapturePhase;
  /** The same state names the Watch app and older capture screens use. */
  readonly healthState:
    | "preview"
    | "preparing"
    | "active"
    | "recovering"
    | "interrupted"
    | "obscured"
    | "failed"
    | "stopped";
  /** True once the camera has delivered a real frame. */
  readonly cameraActive: boolean;
  readonly lensObscured: boolean;
  readonly recordingId?: string;
  /** Wall-clock time of the first frame in the file. */
  readonly startedAt?: string;
  readonly thermal: "nominal" | "fair" | "serious" | "critical";
  /** -1 when iOS has not reported a battery level yet. */
  readonly batteryPercent: number;
  readonly batteryCharging: boolean;
  /** Lowered automatically when the phone is at its thermal limit. */
  readonly framesPerSecond: number;
  readonly droppedFrames: number;
  readonly deviceOrientation: "landscape" | "portrait" | "unknown";
  /** False when the phone is held against the chosen orientation. */
  readonly orientationMatches: boolean;
  readonly warnings: readonly CaptureWarning[];
  readonly message?: string;
}

/** A span where the camera delivered no frames. The file keeps the gap. */
export interface CaptureInterruption {
  readonly reason: string;
  readonly beganAt: string;
  readonly endedAt?: string;
}

/**
 * A clean camera original on disk. Video time equals wall-clock time since
 * `startedAt`, so score events and heart-rate samples line up directly.
 */
export interface CapturedRecording {
  readonly recordingId: string;
  readonly state: "finalized" | "recovered";
  readonly fileUri: string;
  readonly fileName: string;
  readonly mimeType: "video/quicktime";
  readonly bytes: number;
  /** Whole seconds, at least 1. */
  readonly durationSeconds: number;
  readonly exactDurationSeconds: number;
  readonly startedAt?: string;
  readonly endedAt?: string;
  readonly endReason?: CaptureEndReason;
  readonly hasAudio: boolean;
  readonly codec: "h264" | "hevc";
  readonly orientation: "landscape" | "portrait";
  readonly width: number;
  readonly height: number;
  readonly framesPerSecond: number;
  readonly droppedFrames: number;
  readonly interruptions: readonly CaptureInterruption[];
  /** One JSON object per line: what happened to the camera, and when. */
  readonly healthLogUri: string;
  /** The court as found or marked when recording started. */
  readonly court?: CourtObservation;
}

export interface CourtPoint {
  /** Fractions of the frame: 0,0 top left to 1,1 bottom right. */
  readonly x: number;
  readonly y: number;
}

/**
 * The two court sizes: "short" is 16 × 8 m, the norm on sand; "full" is
 * 18 × 9 m, the indoor size, sometimes marked out on sand for larger groups.
 */
export type CourtSize = "short" | "full";

/**
 * Where the court is in the frame, and how sure the finder is.
 *
 * Each line is drawable as it stands: an empty list, or the two ends of the
 * part of that line in front of the camera. A point may lie outside 0...1
 * when that part of the court is out of frame.
 */
export interface CourtObservation {
  readonly source: "automatic" | "manual";
  /** 0 to 1. */
  readonly confidence: number;
  /**
   * True when this is a suggestion for the player to confirm or adjust rather
   * than a detection to rely on: typically the sidelines and net were found
   * but neither end line was in view.
   */
  readonly needsConfirmation: boolean;
  readonly leftSideline: readonly CourtPoint[];
  readonly rightSideline: readonly CourtPoint[];
  readonly farEndLine: readonly CourtPoint[];
  /** Often out of frame when filming from behind the court. */
  readonly nearEndLine: readonly CourtPoint[];
  /** Where the net meets the sand, sideline to sideline. */
  readonly netBase: readonly CourtPoint[];
  /** The top tape, sideline to sideline. */
  readonly netTop: readonly CourtPoint[];
  readonly size: CourtSize;
  /**
   * False when nothing with a real-world size settled short versus full. The
   * lines alone cannot: a full court looks the same as a short one seen from
   * a little further away. A LiDAR camera height or a clearly read net does.
   */
  readonly sizeCertain: boolean;
  readonly courtLengthMeters: number;
  readonly courtWidthMeters: number;
  readonly netHeightMeters: number;
  /** False when the net's height is an assumption rather than a reading. */
  readonly netHeightSeen: boolean;
  readonly cameraHeightMeters: number;
  /** "measured" by LiDAR, or "solved" from the court's size. */
  readonly cameraHeightSource: "measured" | "solved";
  /** Court centre relative to the camera, on the sand. */
  readonly distanceMeters: number;
  readonly offsetRightMeters: number;
  readonly yawDegrees: number;
  /** What was actually seen, as opposed to worked out from the rest. */
  readonly seen: {
    readonly sidelines: number;
    readonly farEndLine: boolean;
    readonly nearEndLine: boolean;
    readonly net: boolean;
    readonly posts: number;
  };
  /** What the fit was made from, so analysis can re-project later. */
  readonly gravity: readonly number[];
  readonly focalLengthOverWidth: number;
}

export interface CapturePreviewFrame {
  readonly jpegBase64: string;
  readonly capturedAt: string;
}

export type DunaCaptureModuleEvents = {
  onStatus: (status: CaptureStatus) => void;
  /** Also fires when iOS, not the player, ended the recording. */
  onRecordingFinalized: (recording: CapturedRecording) => void;
  /** A small still every couple of seconds for alignment checks. */
  onPreview: (frame: CapturePreviewFrame) => void;
  /** About once a second while the court finder is on. */
  onCourt: (event: {
    readonly found: boolean;
    readonly court?: CourtObservation;
  }) => void;
};

export interface DunaCaptureViewProps {
  readonly style?: StyleProp<ViewStyle>;
  /** Fill the view (cropping) instead of letterboxing. Defaults to true. */
  readonly fill?: boolean;
}
