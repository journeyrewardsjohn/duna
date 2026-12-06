/**
 * The web score sheet's rules (SITE-LIVE-2), without React or the DOM so they
 * can be tested: what the sheet shows for a person, the queue of entries not
 * yet sent, and how the server's log and this device's entries become one
 * score. The server's log is the truth; this device's entries are added to
 * it until the server holds them, and are never dropped without a person
 * saying so.
 */
import {
  createUndoEvent,
  foldScore,
  type MatchFormat,
  type ScoreEvent,
  type ScoreState,
} from "@duna/league-engine";
import type { LiveEndPreview, LiveScoreSheet } from "./live-types";

/** One entry of this device, numbered as the server expects it. */
export interface QueuedEntry {
  readonly sequence: number;
  readonly monotonicCounter: number;
  readonly event: ScoreEvent;
}

/** What this browser keeps for one match, so a reload loses nothing. */
export interface LocalSheet {
  /** This person pressed "Keep score" here and has not stopped. */
  readonly holding: boolean;
  /** Entries not yet sent, oldest first. */
  readonly queue: readonly QueuedEntry[];
  /** Entries the server took that its log has not shown this page yet. */
  readonly sent: readonly QueuedEntry[];
}

export const EMPTY_SHEET: LocalSheet = { holding: false, queue: [], sent: [] };

export type SheetMode =
  /** This device keeps the score. */
  | "scoring"
  /** The server says this person may claim. */
  | "offer"
  /** This person keeps score, on another device or browser. */
  | "elsewhere"
  /** The server refuses, with words. */
  | "refused"
  /** Their turn ended (taken over, removed, replaced, locked, finished). */
  | "ended";

/**
 * What the sheet shows. Only the server makes someone the scorekeeper; this
 * device's own record says whether the turn is held here.
 */
export function sheetMode(
  sheet: Pick<LiveScoreSheet, "you" | "claim">,
  local: Pick<LocalSheet, "holding">,
  /** Set after a claim on this page, until the server's answer shows it. */
  claimedHere = false,
): SheetMode {
  // Stopping by choice is not an ended turn: the sheet simply offers again.
  if (sheet.you.ended && sheet.you.ended.reason !== "released" && !claimedHere)
    return "ended";
  if (claimedHere) return "scoring";
  if (sheet.you.scorekeeper) return local.holding ? "scoring" : "elsewhere";
  return sheet.claim.allowed ? "offer" : "refused";
}

/** The server's log with this device's entries after it, as one log. */
export function sheetEvents(
  server: LiveScoreSheet["events"],
  local: Pick<LocalSheet, "queue" | "sent">,
): ScoreEvent[] {
  const known = new Set(server.map((event) => event.id));
  return [
    // The server's entries are the engine's own (`final` closes a set).
    ...(server as readonly ScoreEvent[]),
    ...[...local.sent, ...local.queue]
      .filter((entry) => !known.has(entry.event.id))
      .map((entry) => entry.event),
  ];
}

export function sheetScore(
  server: LiveScoreSheet["events"],
  local: Pick<LocalSheet, "queue" | "sent">,
  format: MatchFormat,
): ScoreState {
  return foldScore(sheetEvents(server, local), format);
}

/**
 * A newer log from the server: drop what it now holds, and what it has moved
 * past without holding (the club set the score). Unsent entries always stay.
 */
export function reconcile(
  server: Pick<LiveScoreSheet, "events" | "nextSequence">,
  local: LocalSheet,
): LocalSheet {
  const known = new Set(server.events.map((event) => event.id));
  return {
    ...local,
    queue: local.queue.filter((entry) => !known.has(entry.event.id)),
    sent: local.sent.filter(
      (entry) =>
        !known.has(entry.event.id) && entry.sequence >= server.nextSequence,
    ),
  };
}

/** The numbers the next entry from this device carries. */
export function nextNumbers(
  server: Pick<LiveScoreSheet, "nextSequence" | "nextMonotonicCounter">,
  local: Pick<LocalSheet, "queue" | "sent">,
): { sequence: number; monotonicCounter: number } {
  const mine = [...local.sent, ...local.queue];
  return {
    sequence: Math.max(
      server.nextSequence,
      ...mine.map((entry) => entry.sequence + 1),
    ),
    monotonicCounter: Math.max(
      server.nextMonotonicCounter,
      ...mine.map((entry) => entry.monotonicCounter + 1),
    ),
  };
}

/** Adds a point for a team to the queue. */
export function addPoint(
  server: Pick<LiveScoreSheet, "nextSequence" | "nextMonotonicCounter">,
  local: LocalSheet,
  input: { id: string; winner: "A" | "B"; occurredAt: string },
): LocalSheet {
  return {
    ...local,
    queue: [
      ...local.queue,
      {
        ...nextNumbers(server, local),
        event: {
          id: input.id,
          type: "rally-won",
          winner: input.winner,
          occurredAt: input.occurredAt,
        },
      },
    ],
  };
}

/**
 * Adds a team's timeout to the queue: it travels with the points, in order,
 * and Undo takes it back. The engine allows `timeoutsPerTeamPerSet` a set.
 */
export function addTimeout(
  server: Pick<LiveScoreSheet, "nextSequence" | "nextMonotonicCounter">,
  local: LocalSheet,
  input: { id: string; team: "A" | "B"; occurredAt: string },
): LocalSheet {
  return {
    ...local,
    queue: [
      ...local.queue,
      {
        ...nextNumbers(server, local),
        event: {
          id: input.id,
          type: "timeout",
          team: input.team,
          occurredAt: input.occurredAt,
        },
      },
    ],
  };
}

/** "Timeout" with how many are taken: "1 of 1 taken this set". */
export function timeoutWords(taken: number, allowed: number): string {
  return `${Math.min(taken, allowed)} of ${allowed} taken this set`;
}

/**
 * Takes back the last point. One that has not been sent is simply removed
 * from the queue; one the server holds gets an undo entry. Undefined when
 * there is nothing to take back.
 */
export function addUndo(
  server: Pick<
    LiveScoreSheet,
    "events" | "nextSequence" | "nextMonotonicCounter"
  >,
  local: LocalSheet,
  input: { id: string; occurredAt: string },
): LocalSheet | undefined {
  const last = local.queue.at(-1);
  if (last?.event.type === "rally-won" || last?.event.type === "timeout") {
    return { ...local, queue: local.queue.slice(0, -1) };
  }
  const undo = createUndoEvent(sheetEvents(server.events, local), input);
  if (!undo) return undefined;
  return {
    ...local,
    queue: [...local.queue, { ...nextNumbers(server, local), event: undo }],
  };
}

/** Whether the next point for a team would end the match. */
export function pointEndsMatch(
  server: LiveScoreSheet["events"],
  local: Pick<LocalSheet, "queue" | "sent">,
  format: MatchFormat,
  winner: "A" | "B",
): boolean {
  const after = foldScore(
    [
      ...sheetEvents(server, local),
      {
        id: "00000000-0000-4000-8000-000000000000",
        type: "rally-won",
        winner,
        occurredAt: new Date(0).toISOString(),
      },
    ],
    format,
  );
  return after.status === "complete";
}

/** "2 points waiting to send", or nothing when everything is sent. */
export function waitingWords(
  count: number,
  online: boolean,
  staleAfterMinutes = 3,
): string {
  if (count === 0) return "Every point is sent.";
  const points = `${count} ${count === 1 ? "entry" : "entries"}`;
  // Honest about the stale rule (FINDINGS F5): after this long without
  // signal another person may take the turn, and unsent entries stay here.
  return online
    ? `${points} waiting to send.`
    : `Offline. ${points} saved on this device and sent when you are back online. After ${staleAfterMinutes} minutes without signal someone else can take over the score, and entries not sent by then stay on this device only.`;
}

/** Who goes where when the match ends, one sentence a later match. */
export function advanceWords(preview: LiveEndPreview): string[] {
  return (preview.downstream ?? []).flatMap((entry) => {
    const teams = [entry.after.teamA?.name, entry.after.teamB?.name].filter(
      (name): name is string => Boolean(name),
    );
    const before = new Set(
      [entry.before.teamA?.name, entry.before.teamB?.name].filter(Boolean),
    );
    const moved = teams.filter((name) => !before.has(name));
    if (moved.length === 0) return [];
    return [`${moved.join(" and ")} to ${entry.match.label}.`];
  });
}

/** "21–17, 21–19" from a folded score. */
export function scoreWords(score: Pick<ScoreState, "sets">): string {
  return score.sets
    .filter((set) => set.a + set.b > 0)
    .map((set) => `${set.a}–${set.b}`)
    .join(", ");
}

const KEY = (matchId: string) => `duna.score.${matchId}`;
const DEVICE_KEY = "duna.score.device";

/** This browser's scoring device id: made once, kept on the device. */
export function deviceId(storage: Pick<Storage, "getItem" | "setItem">) {
  try {
    const held = storage.getItem(DEVICE_KEY);
    if (held && held.length >= 8) return held;
    const made = `web-${crypto.randomUUID()}`;
    storage.setItem(DEVICE_KEY, made);
    return made;
  } catch {
    // Storage is blocked: the id lasts as long as the page.
    return `web-${crypto.randomUUID()}`;
  }
}

export function readLocal(
  storage: Pick<Storage, "getItem">,
  matchId: string,
): LocalSheet {
  try {
    const raw = storage.getItem(KEY(matchId));
    if (!raw) return EMPTY_SHEET;
    const value = JSON.parse(raw) as Partial<LocalSheet>;
    const entries = (list: unknown): QueuedEntry[] =>
      Array.isArray(list)
        ? list.filter(
            (entry): entry is QueuedEntry =>
              typeof entry?.sequence === "number" &&
              typeof entry?.monotonicCounter === "number" &&
              typeof entry?.event?.id === "string",
          )
        : [];
    return {
      holding: value.holding === true,
      queue: entries(value.queue),
      sent: entries(value.sent),
    };
  } catch {
    return EMPTY_SHEET;
  }
}

/** False when the browser would not keep it: the page then says so. */
export function writeLocal(
  storage: Pick<Storage, "setItem" | "removeItem">,
  matchId: string,
  local: LocalSheet,
): boolean {
  try {
    if (!local.holding && local.queue.length === 0 && local.sent.length === 0) {
      storage.removeItem(KEY(matchId));
    } else {
      storage.setItem(KEY(matchId), JSON.stringify(local));
    }
    return true;
  } catch {
    return false;
  }
}
