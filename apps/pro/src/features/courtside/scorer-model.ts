/**
 * Courtside scoring, pure: which score sheet a match opens, what the picker
 * offers for it, what the format and the sending state say, and how points
 * saved on this phone are put back when a match is opened again. No React
 * and no network.
 *
 * An event's match (a match in a division of a session) is scored on the
 * shared score sheet (`ScoreSheet`, `player.live.scoring.*`), the same one
 * Courts opens. Every other match keeps the device-locked scorer
 * (`operator.startMatchScoring` / `appendMatchEvents`).
 */
import type { MatchFormat, ScoreEvent, ScoreState } from "@duna/league-engine";
import type { OperatorMatch, PendingScoreEvent } from "./scoring-types";

/** A match that belongs to an event: it has a session behind its division. */
export function isEventMatch(
  match: Pick<OperatorMatch, "sessionId"> | undefined,
): match is Pick<OperatorMatch, "sessionId"> & { readonly sessionId: string } {
  return Boolean(match?.sessionId);
}

export type PickerKind = "sheet" | "begin" | "resume" | "elsewhere";

export interface PickerAction {
  readonly kind: PickerKind;
  readonly label: string;
  /** Why the button cannot be pressed, said beside it. */
  readonly note?: string;
  readonly disabled: boolean;
}

/** What the picker offers for a match on this phone. */
export function pickerAction(
  match: Pick<OperatorMatch, "status" | "authoritativeDeviceId" | "sessionId">,
  deviceId: string | undefined,
  busy: boolean,
): PickerAction {
  // The shared sheet says who holds an event's match; it is never locked here.
  if (isEventMatch(match))
    return {
      kind: "sheet",
      label: match.status === "live" ? "Open the score sheet" : "Keep score",
      disabled: busy,
    };
  const elsewhere =
    match.status === "live" &&
    Boolean(match.authoritativeDeviceId) &&
    match.authoritativeDeviceId !== deviceId;
  if (elsewhere)
    return {
      kind: "elsewhere",
      label: "Scored on another device",
      note: "A live match stays with the device that started it.",
      disabled: true,
    };
  return {
    kind: match.status === "live" ? "resume" : "begin",
    label: match.status === "live" ? "Resume scoring" : "Begin scoring",
    ...(deviceId ? {} : { note: "Getting this phone ready to score." }),
    disabled: busy || !deviceId,
  };
}

/** "Set 2 · best of 3 · to 21". */
export function formatLine(
  state: Pick<ScoreState, "setIndex">,
  format: Pick<MatchFormat, "maximumSets" | "pointTargets">,
): string {
  const target =
    format.pointTargets[state.setIndex] ?? format.pointTargets.at(-1) ?? 21;
  return `Set ${state.setIndex + 1} · best of ${format.maximumSets} · to ${target}`;
}

/** "Set 1: 21-17   Set 2: 14-9". */
export function setsLine(state: Pick<ScoreState, "sets">): string {
  return state.sets
    .map((set, index) => `Set ${index + 1}: ${set.a}-${set.b}`)
    .join("   ");
}

export interface SendView {
  /** The chip at the top: "Sent", "Sending", "3 waiting", "Preview". */
  readonly chip: string;
  readonly tone: "ok" | "warn" | "neutral";
  /** The line under the targets. */
  readonly line: string;
  /** What pressing the send control does next. */
  readonly action: string;
  readonly hint: string;
}

/**
 * The sending state. A point is saved on the phone first; when Duna cannot
 * be reached the points wait in order and go together.
 */
export function sendView(input: {
  readonly preview: boolean;
  readonly offline: boolean;
  readonly busy: boolean;
  readonly pending: number;
}): SendView {
  const waiting =
    input.pending === 1 ? "1 point waiting" : `${input.pending} points waiting`;
  if (input.preview)
    return {
      chip: "Preview",
      tone: "neutral",
      line: "Preview only: nothing is sent.",
      action: input.offline
        ? "Stop holding points"
        : "Hold points on this phone",
      hint: "Preview: shows how points wait without signal",
    };
  if (input.offline)
    return {
      chip: input.pending ? waiting : "Holding points",
      tone: "warn",
      line: input.pending
        ? `${waiting} on this phone. They go in order when you send them.`
        : "Points are held on this phone until you send them.",
      action: input.pending
        ? `Send ${waiting.replace(" waiting", "")}`
        : "Send points as they happen",
      hint: input.pending
        ? "Sends the waiting points to Duna in order"
        : "Goes back to sending each point at once",
    };
  return {
    chip: input.busy ? "Sending" : "Sent",
    tone: "ok",
    line: input.busy ? "Sending to Duna." : "Every point is saved in Duna.",
    action: "Hold points on this phone",
    hint: "For a court with no signal: points wait here and go together later",
  };
}

export interface ServerScoring {
  readonly events: readonly ScoreEvent[];
  readonly nextSequence: number;
  readonly nextMonotonicCounter: number;
}

export type RestoredQueue =
  | { readonly kind: "server" }
  | {
      readonly kind: "queue";
      readonly pending: readonly PendingScoreEvent[];
      readonly events: readonly ScoreEvent[];
      readonly nextSequence: number;
      readonly nextCounter: number;
    }
  /** Saved points that no longer follow the server's order: kept aside, not sent. */
  | { readonly kind: "mismatch"; readonly count: number }
  | { readonly kind: "unreadable" };

/**
 * Points saved on this phone when the match was last open. They are put
 * back only when they continue exactly where the server's score ends;
 * otherwise the server's score stands and the saved points are set aside.
 */
export function restoreQueue(
  saved: string | null,
  server: ServerScoring,
): RestoredQueue {
  if (!saved) return { kind: "server" };
  let pending: readonly PendingScoreEvent[];
  try {
    const parsed = JSON.parse(saved) as {
      readonly pending?: readonly PendingScoreEvent[];
    };
    pending = Array.isArray(parsed.pending) ? parsed.pending : [];
  } catch {
    return { kind: "unreadable" };
  }
  if (pending.length === 0) return { kind: "server" };
  if (pending[0]?.sequence !== server.nextSequence)
    return { kind: "mismatch", count: pending.length };
  const last = pending.at(-1)!;
  return {
    kind: "queue",
    pending,
    events: [...server.events, ...pending.map((envelope) => envelope.event)],
    nextSequence: last.sequence + 1,
    nextCounter: last.monotonicCounter + 1,
  };
}

export const scoreKey = (matchId: string) => `duna-pro-score-${matchId}`;
export const PREVIEW_SCORE_KEY = "duna-pro-score-preview";
/** Where saved points that no longer fit are kept, so nothing is thrown away. */
export const asideKey = (matchId: string) => `duna-pro-score-aside-${matchId}`;

export const SCORER_COPY = {
  exit: "Exit scoring. Progress is saved",
  mismatch:
    "Points saved on this phone no longer follow the score in Duna. They were set aside on this phone and not sent; the score in Duna is shown.",
  unreadable:
    "Points saved on this phone could not be read. The score in Duna is shown.",
  elsewhere: "This live match is being scored on another device.",
  kept: "The point is saved on this phone and waits to be sent.",
} as const;
