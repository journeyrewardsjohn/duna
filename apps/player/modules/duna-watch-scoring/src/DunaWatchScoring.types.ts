export type WatchSetScore = {
  readonly a: number;
  readonly b: number;
};

export type WatchScoreDraft = {
  readonly type: "duna.scoreDraft";
  readonly draftId: string;
  readonly source: "apple-watch";
  readonly matchId?: string;
  readonly teamA: string;
  readonly teamB: string;
  readonly sets: readonly WatchSetScore[];
  readonly capturedAt: string;
  /**
   * The Watch keeps this draft in step with every point ("live") and marks
   * it "complete" when the match is won. Older Watch builds omit it and
   * only send a finished score.
   */
  readonly status?: "live" | "complete";
  readonly playersA?: readonly string[];
  readonly playersB?: readonly string[];
};

export type WatchMatchContext = {
  readonly matchId?: string;
  readonly teamA: string;
  readonly teamB: string;
  /** First names, in serve order, for the Watch's serve tracker. */
  readonly playersA?: readonly string[];
  readonly playersB?: readonly string[];
};

/** A setting changed on the Watch. */
export type WatchPreference = {
  /** The score drawn over the film or stream. */
  readonly scoreOverlay?: boolean;
};

export type WatchScoreSnapshot = {
  readonly setIndex: number;
  readonly sets: readonly WatchSetScore[];
  readonly serving?: "A" | "B";
  readonly status: "not-started" | "live" | "complete" | "forfeit";
};

export type WatchMatchFormat = {
  readonly setsToWin: number;
  readonly maximumSets: number;
  readonly pointTargets: readonly number[];
  readonly winBy: 1 | 2;
  /** A zero value means that set has no hard cap. */
  readonly hardCaps: readonly number[];
  readonly sideSwitchIntervals: readonly number[];
};

export type WatchVisionEvent = {
  readonly type: "duna.visionEvent";
  readonly eventId: string;
  readonly sessionId: string;
  readonly source: "apple-watch";
  readonly eventType:
    | "rally-won"
    | "favorite"
    | "undo"
    | "side-change"
    | "set-ended"
    | "review-marker";
  readonly matchId?: string;
  readonly winnerSide?: "A" | "B";
  readonly targetEventId?: string;
  readonly elapsedMs: number;
  readonly occurredAt: string;
  readonly score: WatchScoreSnapshot;
  readonly label?: string;
  readonly payload?: Readonly<Record<string, unknown>>;
};

export type WatchVisionContext = {
  readonly sessionId: string;
  readonly captureMode: "record" | "live";
  readonly videoId?: string;
  readonly matchId?: string;
  readonly teamA: string;
  readonly teamB: string;
  readonly recordingStartedAt?: string;
  readonly status: "setup" | "ready" | "recording" | "ended";
  readonly score?: WatchScoreSnapshot;
  /** Wall-clock authority for score snapshots. The Watch ignores an older
   * phone snapshot after a newer local tap. */
  readonly scoreUpdatedAt?: string;
  readonly format?: WatchMatchFormat;
  /** First names, in serve order, for the Watch's serve tracker. */
  readonly playersA?: readonly string[];
  readonly playersB?: readonly string[];
  /** Whether the score is drawn over the film or stream. */
  readonly scoreOverlay?: boolean;
  /** Someone else is keeping the official live score, so the Watch leaves
   * the overlay off and says why. */
  readonly officialScoring?: boolean;
};

export type DunaWatchScoringModuleEvents = {
  onScoreDraft: (payload: { readonly json: string }) => void;
  onVisionEvent: (payload: { readonly json: string }) => void;
  onWatchPreference: (payload: { readonly json: string }) => void;
};
