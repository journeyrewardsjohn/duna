/**
 * The courtside score queue (the one `ScorerScreen` already keeps, same
 * storage key and the same procedures), as plain logic: entries made without
 * signal wait on the phone, are sent in the order they were made, and a
 * disagreement between two devices is found and put to a person.
 *
 * The conflict rule:
 * - Nothing waiting, or the waiting entries continue the server's log
 *   (`pending[0].sequence === server.nextSequence`): no conflict, send.
 * - Another device is the match's scoring device: its score stands. This
 *   phone's waiting entries cannot be sent; they can only be put aside. A
 *   director can still record the result that stands (End match).
 * - The same device, but the server's log moved on without these entries
 *   (the desk or a reinstall scored in between): a person chooses. "Keep the
 *   sent score" puts the waiting entries aside. "Keep this phone's score"
 *   takes back what was sent since (one undo each), then sends this phone's
 *   entries after it, so the log ends on this phone's score. Only possible
 *   when the server's log still begins with what this phone had.
 */
import {
  createUndoEvent,
  foldScore,
  type MatchFormat,
  type ScoreEvent,
} from "@duna/league-engine";

export interface PendingScoreEvent {
  readonly sequence: number;
  readonly monotonicCounter: number;
  readonly event: ScoreEvent;
}

export interface ScoreQueue {
  /** Every event this phone shows: sent ones, then the waiting ones. */
  readonly events: readonly ScoreEvent[];
  readonly pending: readonly PendingScoreEvent[];
  readonly nextSequence: number;
  readonly nextCounter: number;
}

export interface ServerLog {
  readonly deviceId: string;
  readonly events: readonly ScoreEvent[];
  readonly nextSequence: number;
  readonly nextMonotonicCounter: number;
}

/** The most events one `appendMatchEvents` call takes. */
export const SEND_BATCH = 100;

export function queueFromServer(server: ServerLog): ScoreQueue {
  return {
    events: server.events,
    pending: [],
    nextSequence: server.nextSequence,
    nextCounter: server.nextMonotonicCounter,
  };
}

/** Adds an entry: it takes the next sequence and waits to be sent. */
export function enqueue(queue: ScoreQueue, event: ScoreEvent): ScoreQueue {
  return {
    events: [...queue.events, event],
    pending: [
      ...queue.pending,
      {
        sequence: queue.nextSequence,
        monotonicCounter: queue.nextCounter,
        event,
      },
    ],
    nextSequence: queue.nextSequence + 1,
    nextCounter: queue.nextCounter + 1,
  };
}

/** The next entries to send: the oldest first, never out of order. */
export function nextBatch(
  queue: ScoreQueue,
  size: number = SEND_BATCH,
): readonly PendingScoreEvent[] {
  return [...queue.pending]
    .sort((a, b) => a.sequence - b.sequence)
    .slice(0, size);
}

/**
 * After the server accepted a batch: its log is the truth, and whatever is
 * still waiting (made while the batch was in the air) stays after it.
 */
export function acknowledge(queue: ScoreQueue, server: ServerLog): ScoreQueue {
  const waiting = queue.pending.filter(
    (entry) => entry.sequence >= server.nextSequence,
  );
  return {
    events: [...server.events, ...waiting.map((entry) => entry.event)],
    pending: waiting,
    nextSequence: Math.max(
      server.nextSequence,
      (waiting.at(-1)?.sequence ?? 0) + 1,
    ),
    nextCounter: Math.max(
      server.nextMonotonicCounter,
      (waiting.at(-1)?.monotonicCounter ?? 0) + 1,
    ),
  };
}

export type Reconciliation =
  | { readonly kind: "clean"; readonly queue: ScoreQueue }
  | { readonly kind: "resume"; readonly queue: ScoreQueue }
  | {
      readonly kind: "conflict";
      readonly reason: "other-device" | "moved-on";
      /** This phone's waiting entries can be made to stand. */
      readonly canKeepMine: boolean;
      readonly mine: ScoreQueue;
      readonly theirs: ScoreQueue;
    };

function startsWith(
  log: readonly ScoreEvent[],
  prefix: readonly ScoreEvent[],
): boolean {
  return (
    log.length >= prefix.length &&
    prefix.every((event, index) => log[index]?.id === event.id)
  );
}

/** Compares what the phone saved with the server's log. */
export function reconcile(
  saved: Pick<ScoreQueue, "events" | "pending"> | null,
  server: ServerLog,
  deviceId: string,
): Reconciliation {
  const theirs = queueFromServer(server);
  const pending = saved?.pending ?? [];
  if (!saved || pending.length === 0) {
    if (server.deviceId !== deviceId)
      return {
        kind: "conflict",
        reason: "other-device",
        canKeepMine: false,
        mine: theirs,
        theirs,
      };
    return { kind: "clean", queue: theirs };
  }
  const sent = saved.events.slice(0, saved.events.length - pending.length);
  const mine: ScoreQueue = {
    events: saved.events,
    pending,
    nextSequence: (pending.at(-1)?.sequence ?? 0) + 1,
    nextCounter: (pending.at(-1)?.monotonicCounter ?? 0) + 1,
  };
  if (server.deviceId !== deviceId)
    return {
      kind: "conflict",
      reason: "other-device",
      canKeepMine: false,
      mine,
      theirs,
    };
  if (
    pending[0]!.sequence === server.nextSequence &&
    startsWith(server.events, sent) &&
    server.events.length === sent.length
  ) {
    return {
      kind: "resume",
      queue: {
        ...mine,
        events: [...server.events, ...pending.map((entry) => entry.event)],
      },
    };
  }
  return {
    kind: "conflict",
    reason: "moved-on",
    canKeepMine: startsWith(server.events, sent),
    mine,
    theirs,
  };
}

/**
 * "Keep this phone's score": takes back what the server got since this
 * phone's last sent entry, then puts this phone's entries after it.
 */
export function keepMine(
  mine: ScoreQueue,
  server: ServerLog,
  make: { readonly id: () => string; readonly now: () => string },
): ScoreQueue {
  const sentCount = mine.events.length - mine.pending.length;
  const extra = server.events.length - sentCount;
  let queue = queueFromServer(server);
  for (let index = 0; index < extra; index += 1) {
    const undo = createUndoEvent(queue.events, {
      id: make.id(),
      occurredAt: make.now(),
    });
    if (!undo) break;
    queue = enqueue(queue, undo);
  }
  for (const entry of mine.pending) queue = enqueue(queue, entry.event);
  return queue;
}

export interface ScoreSummary {
  readonly sets: readonly (readonly [number, number])[];
  readonly setsWon: readonly [number, number];
  readonly current: readonly [number, number];
  readonly setNumber: number;
  readonly complete: boolean;
  readonly winner?: "A" | "B";
}

/** A log as a score, for the sheet and for comparing two devices. */
export function summarize(
  events: readonly ScoreEvent[],
  format: MatchFormat,
): ScoreSummary {
  const state = foldScore(events, format);
  const sets = state.sets.map((set) => [set.a, set.b] as const);
  const current = sets[state.setIndex] ?? ([0, 0] as const);
  const complete = state.status === "complete" || state.status === "forfeit";
  return {
    sets,
    setsWon: [state.setsWon.A, state.setsWon.B],
    current,
    setNumber: state.setIndex + 1,
    complete,
    ...(state.winner ? { winner: state.winner } : {}),
  };
}

/** "21-17, 18-16": a summary in words. */
export function summaryText(summary: ScoreSummary): string {
  const played = summary.sets.filter(([a, b]) => a + b > 0);
  return played.length ? played.map(([a, b]) => `${a}-${b}`).join(", ") : "0-0";
}

/** Whether one more point for a side ends the match (ask before sending it). */
export function pointEndsMatch(
  events: readonly ScoreEvent[],
  format: MatchFormat,
  side: "A" | "B",
): boolean {
  const next = foldScore(
    [
      ...events,
      { id: "probe", type: "rally-won", winner: side, occurredAt: "" },
    ],
    format,
  );
  return next.status === "complete";
}

/** The sets a finished (or stopped) log holds, as a result to record. */
export function resultSets(
  summary: ScoreSummary,
): (readonly [number, number])[] {
  return summary.sets.filter(([a, b]) => a + b > 0);
}
