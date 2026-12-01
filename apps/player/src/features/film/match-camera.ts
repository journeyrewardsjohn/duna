/**
 * This phone as a camera on a match.
 *
 * When a phone films an event's match, the server reserves the video it will
 * record into and shows it on the match as a camera angle. A second phone
 * does it with the code it scanned, straight away, because the code only
 * works for a few minutes and a match lasts much longer.
 *
 * This file holds that one fact for the Film screen: which match this phone
 * is a camera on, and the video reserved for it. Joining never blocks or
 * fails a recording: if it is refused the video is simply saved to the
 * person's own Film. Nothing here touches the camera.
 */

export interface MatchCamera {
  readonly matchId: string;
  /** The reserved video; the upload is told to use it. */
  readonly videoId: string;
  readonly streamId: string;
  /** "Second camera, invited by Mara L." */
  readonly byline: string;
  readonly joinedAt: string;
}

export type CameraJoinOutcome =
  | { readonly kind: "joined"; readonly camera: MatchCamera }
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "failed" };

type JoinAnswer =
  | {
      readonly joined: true;
      readonly videoId: string;
      readonly streamId: string;
      readonly byline: string;
    }
  | { readonly joined: false; readonly message: string };

export interface MatchCameraDeps {
  readonly join: (input: {
    readonly matchId: string;
    readonly title: string;
    readonly joinToken?: string;
    readonly deviceLabel?: string;
    readonly idempotencyKey: string;
  }) => Promise<JoinAnswer>;
  readonly leave: (input: { readonly videoId: string }) => Promise<unknown>;
  readonly newKey: () => string;
  readonly now: () => Date;
  /** Kept across a restart, so a recovered recording still finds its video. */
  readonly save: (camera: MatchCamera | undefined) => void;
  /**
   * Starts telling the match this camera is still filming; returns the stop.
   * Runs from the moment the phone joins until its recording is queued or it
   * leaves. A reservation picked up after a restart is not checked in: its
   * recording is over.
   */
  readonly checkIn?: (videoId: string) => () => void;
}

/** A reservation older than this belongs to a recording that is long over. */
export const MATCH_CAMERA_KEEP_HOURS = 12;

export function matchCameraIsCurrent(
  camera: MatchCamera | undefined,
  now: Date,
): camera is MatchCamera {
  if (!camera) return false;
  const joined = Date.parse(camera.joinedAt);
  return (
    Number.isFinite(joined) &&
    now.getTime() - joined < MATCH_CAMERA_KEEP_HOURS * 3_600_000
  );
}

/** Reads what `save` stored. Anything unexpected is no camera. */
export function parseStoredMatchCamera(
  stored: string | null | undefined,
  now: Date,
): MatchCamera | undefined {
  if (!stored) return undefined;
  try {
    const value = JSON.parse(stored) as Partial<MatchCamera>;
    const camera =
      typeof value.matchId === "string" &&
      typeof value.videoId === "string" &&
      typeof value.streamId === "string" &&
      typeof value.joinedAt === "string"
        ? {
            matchId: value.matchId,
            videoId: value.videoId,
            streamId: value.streamId,
            byline: typeof value.byline === "string" ? value.byline : "",
            joinedAt: value.joinedAt,
          }
        : undefined;
    return matchCameraIsCurrent(camera, now) ? camera : undefined;
  } catch {
    return undefined;
  }
}

export interface MatchCameraSession {
  readonly current: () => MatchCamera | undefined;
  readonly restore: (camera: MatchCamera | undefined) => void;
  /** Become a camera on this match. Safe to call again for the same match. */
  readonly join: (input: {
    readonly matchId: string;
    readonly title: string;
    readonly joinToken?: string;
    readonly deviceLabel?: string;
  }) => Promise<CameraJoinOutcome>;
  /**
   * The upload for this match takes the reserved video. Returns nothing when
   * this phone is not a camera on that match; a camera on a different match
   * is left, since its recording went elsewhere.
   */
  readonly take: (matchId: string | undefined) => string | undefined;
  /** Nothing was recorded: take the angle off the match. Never throws. */
  readonly leave: () => void;
}

export function createMatchCameraSession(
  deps: MatchCameraDeps,
): MatchCameraSession {
  let camera: MatchCamera | undefined;
  // A join still on its way to the server. `wanted` turns false when the
  // recording it was for has already been queued or dropped: its answer,
  // when it comes, is then given straight back.
  let joining:
    | { matchId: string; wanted: boolean; done: Promise<CameraJoinOutcome> }
    | undefined;

  let stopCheckIn: (() => void) | undefined;
  const set = (next: MatchCamera | undefined) => {
    stopCheckIn?.();
    stopCheckIn = next ? deps.checkIn?.(next.videoId) : undefined;
    camera = next;
    deps.save(next);
  };
  const drop = (videoId: string) => {
    void deps.leave({ videoId }).catch(() => undefined);
  };
  const leave = () => {
    if (joining) joining.wanted = false;
    const leaving = camera;
    if (!leaving) return;
    set(undefined);
    drop(leaving.videoId);
  };
  const held = () =>
    matchCameraIsCurrent(camera, deps.now()) ? camera : undefined;

  return {
    current: held,
    restore: (stored) => {
      if (!camera && matchCameraIsCurrent(stored, deps.now())) camera = stored;
    },
    join: async (input) => {
      const already = held();
      if (already?.matchId === input.matchId)
        return { kind: "joined", camera: already };
      if (already) leave();
      if (joining?.wanted && joining.matchId === input.matchId)
        return joining.done;
      const attempt = { matchId: input.matchId, wanted: true } as {
        matchId: string;
        wanted: boolean;
        done: Promise<CameraJoinOutcome>;
      };
      attempt.done = (async (): Promise<CameraJoinOutcome> => {
        try {
          const answer = await deps.join({
            ...input,
            idempotencyKey: deps.newKey(),
          });
          if (!answer.joined)
            return { kind: "refused", message: answer.message };
          if (!attempt.wanted) {
            drop(answer.videoId);
            return { kind: "failed" };
          }
          const joined: MatchCamera = {
            matchId: input.matchId,
            videoId: answer.videoId,
            streamId: answer.streamId,
            byline: answer.byline,
            joinedAt: deps.now().toISOString(),
          };
          set(joined);
          return { kind: "joined", camera: joined };
        } catch {
          return { kind: "failed" };
        } finally {
          if (joining === attempt) joining = undefined;
        }
      })();
      joining = attempt;
      return attempt.done;
    },
    take: (matchId) => {
      // Whatever is still on its way is too late for this recording.
      if (joining) joining.wanted = false;
      const reserved = camera;
      if (!reserved) return undefined;
      if (!matchCameraIsCurrent(reserved, deps.now())) {
        set(undefined);
        return undefined;
      }
      if (reserved.matchId !== matchId) {
        leave();
        return undefined;
      }
      set(undefined);
      return reserved.videoId;
    },
    leave,
  };
}

// --- "Still filming" ---------------------------------------------------------

/** How often a camera tells its match it is still filming. */
export const CAMERA_CHECK_IN_MS = 60_000;

/**
 * What the match says about this camera. Anything other than the three
 * final answers (a quiet spell the match noticed, for one) means "keep
 * checking in": the next call that gets through brings the angle back.
 */
export type CameraCheckInStatus = string;

/** The angle is over for good: finished, taken off, or never there. */
const FINAL_CHECK_IN_STATUSES: ReadonlySet<string> = new Set([
  "ended",
  "removed",
  "none",
]);

/**
 * Tells the match, once a minute, that this camera is still filming. A match
 * shows a camera that has gone quiet for five minutes as ended, so a phone
 * that dies or loses its signal does not stay "live" there.
 *
 * It stops by itself only when the match says the angle is over for good
 * (the broadcast was finished, the club took it off). After a failed call,
 * or an answer that the camera had gone quiet (no signal on the sand is
 * common), it simply tries again at the next minute, and the first call
 * that gets through shows the camera live again. Nothing here can affect
 * the recording. Returns the stop.
 */
export function startCameraCheckIn(
  videoId: string,
  deps: {
    readonly touch: (input: { readonly videoId: string }) => Promise<{
      readonly touched: boolean;
      readonly status: CameraCheckInStatus;
    }>;
    readonly every: (run: () => void, ms: number) => unknown;
    readonly cancel: (timer: unknown) => void;
    readonly onGone?: (status: CameraCheckInStatus) => void;
  },
): () => void {
  let stopped = false;
  let asking = false;
  function stop(): void {
    if (stopped) return;
    stopped = true;
    deps.cancel(timer);
  }
  const timer = deps.every(() => {
    if (stopped || asking) return;
    asking = true;
    void deps
      .touch({ videoId })
      .then((answer) => {
        if (
          stopped ||
          answer.touched ||
          !FINAL_CHECK_IN_STATUSES.has(answer.status)
        )
          return;
        stop();
        deps.onGone?.(answer.status);
      })
      .catch(() => undefined)
      .finally(() => {
        asking = false;
      });
  }, CAMERA_CHECK_IN_MS);
  return stop;
}

/** What the record setup says after a second phone tried to join. */
export function cameraJoinNotice(
  outcome: CameraJoinOutcome,
  invited: boolean,
): string | undefined {
  if (outcome.kind === "joined") {
    return invited
      ? `You are on this match as a camera (${outcome.camera.byline || "second camera"}). Record when you are ready.`
      : undefined;
  }
  if (!invited) return undefined;
  return outcome.kind === "refused"
    ? `${outcome.message} You can still record: the video is saved to your own Film.`
    : "Duna could not add this phone to the match just now. You can still record: the video is saved to your own Film.";
}

// --- The code the first phone shows -----------------------------------------

export type CameraCode =
  | { readonly kind: "none" }
  | { readonly kind: "creating" }
  | {
      readonly kind: "ready";
      readonly token: string;
      readonly expiresAt: string;
    }
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "failed" };

export function cameraCodeIsLive(code: CameraCode, now: Date): boolean {
  return code.kind === "ready" && Date.parse(code.expiresAt) > now.getTime();
}

/** "Works until 5:42 PM", in the phone's own time. */
export function cameraCodeExpiryLabel(
  expiresAt: string,
  locale?: string,
): string {
  const time = new Date(expiresAt).toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
  return `Works until ${time}`;
}
