import Capture, {
  DunaCaptureView,
  type CapturedRecording,
  type CaptureOptions,
  type CaptureStatus,
  type CourtObservation,
} from "../../../modules/duna-capture";

/**
 * The recording engine as the capture screen uses it. Recording runs on
 * Apple's own camera and file-writing frameworks, writes a clean original
 * that survives a crash, and finds the court while the player sets up.
 *
 * `Recorder` is null in a build without the native module (the web preview,
 * an old development client).
 */
export const Recorder = Capture;
export const RecorderView = DunaCaptureView;

export interface RecorderHandlers {
  readonly onStatus?: (status: CaptureStatus) => void;
  readonly onCourt?: (court: CourtObservation | undefined) => void;
  readonly onPreview?: (frame: {
    readonly jpegBase64: string;
    readonly capturedAt: string;
  }) => void;
  /** iOS, not the player, ended the recording; the file is safe. */
  readonly onFinalized?: (recording: CapturedRecording) => void;
}

/** Listens to the engine. Returns the function that stops listening. */
export function subscribeToRecorder(handlers: RecorderHandlers): () => void {
  if (!Capture) return () => undefined;
  const subscriptions = [
    Capture.addListener("onStatus", (status) => handlers.onStatus?.(status)),
    Capture.addListener("onCourt", (event) =>
      handlers.onCourt?.(event.found ? event.court : undefined),
    ),
    Capture.addListener("onPreview", (frame) => handlers.onPreview?.(frame)),
    Capture.addListener("onRecordingFinalized", (recording) =>
      handlers.onFinalized?.(recording),
    ),
  ];
  return () => {
    for (const subscription of subscriptions) subscription.remove();
  };
}

/** Opens the camera for a recording and starts looking for the court. */
export async function openRecorder(options: CaptureOptions): Promise<void> {
  if (!Capture) {
    throw new Error("Recording is not available in this build.");
  }
  const permissions = await Capture.requestPermissions(
    options.audioEnabled ?? true,
  );
  if (!permissions.camera || !permissions.audio) {
    throw new Error(
      options.audioEnabled
        ? "Camera and microphone access are required for this setup."
        : "Camera access is required for this setup.",
    );
  }
  await Capture.prepare(options);
  Capture.setCourtDetection(true);
}

/**
 * Recordings still on this iPhone that never reached the upload queue:
 * ones a crash or a dead battery cut short (repaired first), and ones that
 * finished just as the app was closed. Oldest first.
 */
export async function recordingsLeftOnDevice(): Promise<
  readonly CapturedRecording[]
> {
  if (!Capture) return [];
  const repaired = await Capture.recoverRecordings().catch(() => []);
  const saved = await Capture.savedRecordings().catch(() => []);
  const seen = new Set<string>();
  return [...saved, ...repaired].filter((recording) => {
    if (seen.has(recording.recordingId)) return false;
    seen.add(recording.recordingId);
    return true;
  });
}
