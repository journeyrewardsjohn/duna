/**
 * Keeping score of an event match (M-LIVE-2), as plain logic shared by the
 * Player and Pro score sheets: the queue of entries this phone has not sent
 * yet, the words for a refusal and for a turn that ended, and the one line
 * that says who is keeping score.
 *
 * The queue's rules (docs/product/duna-live.md, "A scorekeeper's turn"):
 * - an entry takes the next sequence as it is made, in tap order;
 * - a batch keeps its idempotency key until the server answers, so sending
 *   it again after a lost reply is the same request, never a second point;
 * - every answer moves the sent entries into the log and renumbers what was
 *   made meanwhile; a reload of the server's log (`rebase`) drops what it
 *   already holds and renumbers the rest;
 * - nothing is dropped silently: entries leave the queue only when the
 *   server has them or when a person puts them aside.
 *
 * No React and no engine here: the score is folded by the engine the app
 * passes (`ScoreEngine`), so this file has no dependency of its own and the
 * apps' unit tests run it without React Native. The React hook is
 * `useScorekeeper` and the sheet `ScoreSheet`, in `@duna/ui/native`.
 */

export type ScoreSide = "A" | "B";

export type ScorekeeperCapacity =
  "staff" | "officiating_team" | "entrant" | "member";

export type ScorekeeperSurface = "player" | "pro" | "hq" | "web";

export type ScoringRefusal =
  | "event_finished"
  | "match_not_playable"
  | "taken"
  | "locked_to_staff"
  | "staff_only"
  | "entrants_and_officials_only"
  | "adult_required";

export type ScorekeeperEndReason =
  | "released"
  | "taken_over"
  | "removed"
  | "replaced_stale"
  | "locked_to_staff"
  | "match_ended"
  | "event_finished";

/** An entry of the point log: all the queue needs to know of one. */
export interface LogEvent {
  readonly id: string;
  readonly type: string;
}

/** The score as the engine folds it (the fields the sheet reads). */
export interface FoldedScore {
  readonly status: "not-started" | "live" | "complete" | "forfeit";
  readonly sets: readonly {
    readonly a: number;
    readonly b: number;
    readonly winner?: ScoreSide;
  }[];
  readonly setIndex: number;
  readonly setsWon: { readonly A: number; readonly B: number };
  readonly serving: ScoreSide;
  readonly winner?: ScoreSide;
  /** Timeouts each team has taken in the set in play, when the engine counts them. */
  readonly timeouts?: { readonly A: number; readonly B: number };
}

/** The app's scoring engine (`@duna/league-engine`), passed in. */
export interface ScoreEngine<E extends LogEvent, F> {
  readonly fold: (events: readonly E[], format: F) => FoldedScore;
  readonly point: (side: ScoreSide, id: string, occurredAt: string) => E;
  /** The entry that takes back the last point, or nothing to take back. */
  readonly undo: (
    events: readonly E[],
    id: string,
    occurredAt: string,
  ) => E | undefined;
  /**
   * A team's timeout as a log entry. It travels in the same queue as a point
   * (kept on the phone without signal, sent in order) and `undo` takes it
   * back. An engine without timeouts leaves both of these out, and the sheet
   * then shows no Timeout control.
   */
  readonly timeout?: (side: ScoreSide, id: string, occurredAt: string) => E;
  /** How many timeouts a team has in one set under this format. */
  readonly timeoutsPerSet?: (format: F) => number;
}

export interface PendingEntry<E extends LogEvent> {
  readonly sequence: number;
  readonly monotonicCounter: number;
  readonly event: E;
}

export interface ScorekeeperQueue<E extends LogEvent> {
  readonly matchId: string;
  /** The server's log as this phone last knew it, oldest first. */
  readonly log: readonly E[];
  /** Made on this phone and not yet with the server, in order. */
  readonly pending: readonly PendingEntry<E>[];
  /** The numbers the next entry made here takes. */
  readonly nextSequence: number;
  readonly nextMonotonicCounter: number;
  /** The batch on its way, with the key it keeps until it is answered. */
  readonly inflight?: { readonly key: string; readonly ids: readonly string[] };
}

/** What the server says the next entry must carry. */
export interface ServerNumbers {
  readonly nextSequence: number;
  readonly nextMonotonicCounter: number;
}

/** The most entries one `recordPoint` call takes. */
export const SCOREKEEPER_BATCH = 100;

export function queueFromLog<E extends LogEvent>(
  matchId: string,
  log: readonly E[],
  numbers: ServerNumbers,
): ScorekeeperQueue<E> {
  return {
    matchId,
    log,
    pending: [],
    nextSequence: numbers.nextSequence,
    nextMonotonicCounter: numbers.nextMonotonicCounter,
  };
}

/** Adds an entry made on this phone; one already held is ignored. */
export function enqueueEntry<E extends LogEvent>(
  queue: ScorekeeperQueue<E>,
  event: E,
): ScorekeeperQueue<E> {
  if (
    queue.log.some((held) => held.id === event.id) ||
    queue.pending.some((held) => held.event.id === event.id)
  )
    return queue;
  return {
    ...queue,
    pending: [
      ...queue.pending,
      {
        sequence: queue.nextSequence,
        monotonicCounter: queue.nextMonotonicCounter,
        event,
      },
    ],
    nextSequence: queue.nextSequence + 1,
    nextMonotonicCounter: queue.nextMonotonicCounter + 1,
  };
}

/** Everything this phone shows: the log, then what waits to be sent. */
export function shownEvents<E extends LogEvent>(
  queue: ScorekeeperQueue<E>,
): readonly E[] {
  return queue.pending.length
    ? [...queue.log, ...queue.pending.map((entry) => entry.event)]
    : queue.log;
}

/**
 * The next batch, oldest first. A batch already on its way is returned
 * again with the same key (an idempotent retry); otherwise a new key.
 */
export function nextScoreBatch<E extends LogEvent>(
  queue: ScorekeeperQueue<E>,
  newKey: () => string,
  size: number = SCOREKEEPER_BATCH,
): {
  readonly queue: ScorekeeperQueue<E>;
  readonly key: string;
  readonly entries: readonly PendingEntry<E>[];
} | null {
  if (queue.pending.length === 0) return null;
  if (queue.inflight) {
    const ids = new Set(queue.inflight.ids);
    const entries = queue.pending.filter((entry) => ids.has(entry.event.id));
    // Only an unbroken run from the front can be the same request.
    if (
      entries.length === queue.inflight.ids.length &&
      entries.every((entry, index) => queue.pending[index] === entry)
    )
      return { queue, key: queue.inflight.key, entries };
  }
  const entries = queue.pending.slice(0, size);
  const key = newKey();
  return {
    queue: {
      ...queue,
      inflight: { key, ids: entries.map((entry) => entry.event.id) },
    },
    key,
    entries,
  };
}

function renumber<E extends LogEvent>(
  events: readonly E[],
  numbers: ServerNumbers,
): PendingEntry<E>[] {
  return events.map((event, index) => ({
    sequence: numbers.nextSequence + index,
    monotonicCounter: numbers.nextMonotonicCounter + index,
    event,
  }));
}

/**
 * The server took a batch: its entries join the log, and whatever was made
 * while it was in the air follows on from the server's numbers.
 */
export function acknowledgeBatch<E extends LogEvent>(
  queue: ScorekeeperQueue<E>,
  sentIds: readonly string[],
  numbers: ServerNumbers,
): ScorekeeperQueue<E> {
  const sent = new Set(sentIds);
  const taken = queue.pending
    .filter((entry) => sent.has(entry.event.id))
    .map((entry) => entry.event);
  const waiting = renumber(
    queue.pending
      .filter((entry) => !sent.has(entry.event.id))
      .map((entry) => entry.event),
    numbers,
  );
  return {
    matchId: queue.matchId,
    log: [...queue.log, ...taken],
    pending: waiting,
    nextSequence: numbers.nextSequence + waiting.length,
    nextMonotonicCounter: numbers.nextMonotonicCounter + waiting.length,
  };
}

/**
 * Lines the queue up with the server's own log (after a refused batch, or
 * when the club set the score): entries it already holds are dropped, the
 * rest keep their order and take the server's numbers.
 */
export function rebaseQueue<E extends LogEvent>(
  queue: ScorekeeperQueue<E>,
  log: readonly E[],
  numbers: ServerNumbers,
): ScorekeeperQueue<E> {
  const held = new Set(log.map((event) => event.id));
  const waiting = renumber(
    queue.pending
      .map((entry) => entry.event)
      .filter((event) => !held.has(event.id)),
    numbers,
  );
  return {
    matchId: queue.matchId,
    log,
    pending: waiting,
    nextSequence: numbers.nextSequence + waiting.length,
    nextMonotonicCounter: numbers.nextMonotonicCounter + waiting.length,
  };
}

/** A person put this phone's unsent entries aside: they are returned, kept. */
export function putEntriesAside<E extends LogEvent>(
  queue: ScorekeeperQueue<E>,
): { readonly queue: ScorekeeperQueue<E>; readonly aside: readonly E[] } {
  const numbers = {
    nextSequence: queue.nextSequence - queue.pending.length,
    nextMonotonicCounter: queue.nextMonotonicCounter - queue.pending.length,
  };
  return {
    queue: queueFromLog(queue.matchId, queue.log, numbers),
    aside: queue.pending.map((entry) => entry.event),
  };
}

/** Reads a stored queue back; anything malformed is no queue. */
export function parseStoredQueue<E extends LogEvent>(
  value: unknown,
  matchId: string,
): ScorekeeperQueue<E> | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<ScorekeeperQueue<E>>;
  if (
    candidate.matchId !== matchId ||
    !Array.isArray(candidate.log) ||
    !Array.isArray(candidate.pending) ||
    typeof candidate.nextSequence !== "number" ||
    typeof candidate.nextMonotonicCounter !== "number"
  )
    return null;
  const sound = candidate.pending.every(
    (entry: unknown) =>
      Boolean(entry) &&
      typeof (entry as PendingEntry<E>).sequence === "number" &&
      typeof (entry as PendingEntry<E>).event?.id === "string",
  );
  if (!sound) return null;
  return {
    matchId,
    log: candidate.log,
    pending: candidate.pending,
    nextSequence: candidate.nextSequence,
    nextMonotonicCounter: candidate.nextMonotonicCounter,
    ...(candidate.inflight ? { inflight: candidate.inflight } : {}),
  };
}

// --- Words ------------------------------------------------------------------

export interface ScorekeeperPerson {
  /** Absent for a person hidden from event search: the capacity alone. */
  readonly displayName?: string;
  readonly capacity: ScorekeeperCapacity;
}

const CAPACITY: Record<ScorekeeperCapacity, string> = {
  staff: "club staff",
  officiating_team: "officiating team",
  entrant: "a player in the match",
  member: "a Duna member",
};

/** "officiating team": the capacity in words. */
export function capacityWords(capacity: ScorekeeperCapacity): string {
  return CAPACITY[capacity];
}

/**
 * One line for who is keeping score, exactly as the server returned it: the
 * name it gave (a junior is already "First L."), or the capacity alone for a
 * person who is not named.
 */
export function scorekeeperLine(person: ScorekeeperPerson): string {
  if (person.displayName)
    return `${person.displayName} is keeping score (${CAPACITY[person.capacity]})`;
  switch (person.capacity) {
    case "staff":
      return "Club staff are keeping score";
    case "officiating_team":
      return "The officiating team is keeping score";
    case "entrant":
      return "A player in the match is keeping score";
    default:
      return "A Duna member is keeping score";
  }
}

export interface ClaimAnswer {
  readonly allowed: boolean;
  readonly refusal?: ScoringRefusal;
  readonly message?: string;
  readonly heldBy?: ScorekeeperPerson;
  readonly replaceableAt?: string;
}

export interface RefusalWords {
  readonly title: string;
  readonly text: string;
}

const REFUSALS: Record<ScoringRefusal, RefusalWords> = {
  taken: {
    title: "Someone else is keeping score",
    text: "Someone else is keeping score of this match.",
  },
  locked_to_staff: {
    title: "Locked to club staff",
    text: "The club has locked this match: only club staff keep its score.",
  },
  staff_only: {
    title: "Club staff keep score here",
    text: "At this event only club staff keep score.",
  },
  entrants_and_officials_only: {
    title: "Players and officials keep score here",
    text: "At this event the score is kept by the players in the match, the officiating team or club staff.",
  },
  adult_required: {
    title: "Juniors need an adult account",
    text: "In a junior division, a scorekeeper who is not playing, officiating or club staff must be an adult.",
  },
  match_not_playable: {
    title: "This match cannot be scored now",
    text: "It needs both teams and must not be decided yet.",
  },
  event_finished: {
    title: "Scoring is closed",
    text: "This event is finished, so scoring is closed.",
  },
};

/**
 * Why this person cannot keep score, in plain words. The server's own
 * sentence is used when it sent one; a held match names its scorekeeper only
 * as far as the server did.
 */
export function refusalWords(
  claim: ClaimAnswer,
  clock?: (iso: string) => string,
): RefusalWords | null {
  if (claim.allowed) return null;
  const known = claim.refusal ? REFUSALS[claim.refusal] : undefined;
  let text =
    claim.message ?? known?.text ?? "You cannot keep score of this match.";
  if (claim.refusal === "taken") {
    if (!claim.message && claim.heldBy)
      text = `${scorekeeperLine(claim.heldBy)}.`;
    if (claim.replaceableAt && clock)
      text = `${text} If they go quiet, you can take over at ${clock(claim.replaceableAt)}.`;
  }
  return { title: known?.title ?? "You cannot keep score", text };
}

const ENDED: Record<ScorekeeperEndReason, RefusalWords> = {
  taken_over: {
    title: "The club has taken over scoring",
    text: "Club staff are keeping the score of this match now.",
  },
  removed: {
    title: "The club ended your turn as scorekeeper",
    text: "Nobody is keeping score until someone starts again.",
  },
  locked_to_staff: {
    title: "The club now keeps this score itself",
    text: "This match is locked to club staff.",
  },
  replaced_stale: {
    title: "Someone else took over the score",
    text: "This phone went quiet for a few minutes, so another person started keeping score.",
  },
  match_ended: {
    title: "The match has a final score",
    text: "No more points are taken for this match.",
  },
  event_finished: {
    title: "The event is finished",
    text: "Scoring is closed for this event.",
  },
  released: {
    title: "You stopped keeping score",
    text: "The match stays in play; anyone allowed can keep its score.",
  },
};

/**
 * A turn that ended: what happened, and what becomes of entries this phone
 * never sent. They are never sent afterwards: they can only be put aside.
 */
export function endedWords(
  reason: ScorekeeperEndReason,
  unsent: number,
  serverMessage?: string,
): RefusalWords & { readonly unsent?: string } {
  const words = ENDED[reason];
  return {
    title: words.title,
    text: serverMessage ?? words.text,
    ...(unsent > 0
      ? {
          unsent:
            unsent === 1
              ? "1 point from this phone was not sent. It can only be put aside."
              : `${unsent} points from this phone were not sent. They can only be put aside.`,
        }
      : {}),
  };
}

/** A tRPC error's code ("CONFLICT"), or undefined for a network failure. */
export function scoringErrorCode(error: unknown): string | undefined {
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
  return typeof code === "string" ? code : undefined;
}

export function scoringErrorMessage(error: unknown): string | undefined {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && message.length > 0
    ? message
    : undefined;
}

export type ScoringFailure =
  /** No answer: keep the entries and try again. */
  | "network"
  /** The server refused: read its state again and say what it says. */
  | "refused"
  | "signed-out"
  | "error";

/** How a failed scoring call is handled. */
export function classifyScoringFailure(error: unknown): ScoringFailure {
  const code = scoringErrorCode(error);
  if (!code) return "network";
  if (code === "UNAUTHORIZED") return "signed-out";
  if (
    code === "CONFLICT" ||
    code === "FORBIDDEN" ||
    code === "PRECONDITION_FAILED"
  )
    return "refused";
  if (code === "TIMEOUT" || code === "CLIENT_CLOSED_REQUEST") return "network";
  return "error";
}

// --- The sheet ----------------------------------------------------------------

export interface SheetScore {
  /** The set in play, 1-based. */
  readonly setNumber: number;
  readonly points: readonly [number, number];
  readonly setsWon: readonly [number, number];
  /** Sets already closed, oldest first. */
  readonly earlier: readonly (readonly [number, number])[];
  readonly complete: boolean;
  readonly winner?: ScoreSide;
  readonly serving: ScoreSide;
}

export function sheetScore(score: FoldedScore): SheetScore {
  const complete = score.status === "complete" || score.status === "forfeit";
  const index = Math.min(score.setIndex, Math.max(score.sets.length - 1, 0));
  const current = score.sets[index];
  const closed = score.sets
    .filter((set, at) => (complete ? true : at < index) && set.a + set.b > 0)
    .map((set) => [set.a, set.b] as const);
  return {
    setNumber: index + 1,
    points: [current?.a ?? 0, current?.b ?? 0],
    setsWon: [score.setsWon.A, score.setsWon.B],
    earlier: closed,
    complete,
    ...(score.winner ? { winner: score.winner } : {}),
    serving: score.serving,
  };
}

/** "21-18, 21-19": every set with a point in it. */
export function scoreText(score: FoldedScore): string {
  const played = score.sets.filter((set) => set.a + set.b > 0);
  return played.length
    ? played.map((set) => `${set.a}-${set.b}`).join(", ")
    : "0-0";
}

/** What one more point for a side would do: nothing, close the set, or end the match. */
export function pointOutcome<E extends LogEvent, F>(
  engine: ScoreEngine<E, F>,
  events: readonly E[],
  format: F,
  side: ScoreSide,
): "point" | "set" | "match" {
  const before = engine.fold(events, format);
  const after = engine.fold(
    [...events, engine.point(side, "00000000-0000-4000-8000-000000000000", "")],
    format,
  );
  if (after.status === "complete") return "match";
  return after.setIndex > before.setIndex ? "set" : "point";
}

export interface SheetTimeouts {
  /** Timeouts a team has in one set. */
  readonly allowed: number;
  /** Taken in the set in play, team A then team B. */
  readonly taken: readonly [number, number];
  readonly left: readonly [number, number];
}

/**
 * Timeouts in the set in play, or null when the format has none or the
 * engine does not count them (the sheet then shows no Timeout control).
 */
export function sheetTimeouts(
  score: FoldedScore,
  allowed: number | undefined,
): SheetTimeouts | null {
  if (!allowed || allowed < 1 || !score.timeouts) return null;
  const taken = [
    Math.min(score.timeouts.A, allowed),
    Math.min(score.timeouts.B, allowed),
  ] as const;
  return {
    allowed,
    taken,
    left: [allowed - taken[0], allowed - taken[1]],
  };
}

/** "1 of 1 taken": under a team's Timeout control. */
export function timeoutCount(taken: number, allowed: number): string {
  return `${taken} of ${allowed} taken`;
}

/**
 * VoiceOver's label for a team's Timeout control, in whole words:
 * "Timeout for Ortega / Lim. None taken this set, 1 left."
 */
export function timeoutLabel(
  team: string,
  taken: number,
  allowed: number,
): string {
  const left = Math.max(allowed - taken, 0);
  const took =
    taken === 0
      ? "None taken this set"
      : `${taken} of ${allowed} taken this set`;
  return `Timeout for ${team}. ${took}, ${left === 0 ? "none left" : `${left} left`}.`;
}

/** Said once when a timeout is entered: "Timeout, Ortega / Lim. 1 of 1 this set." */
export function timeoutAnnouncement(
  team: string,
  taken: number,
  allowed: number,
): string {
  return `Timeout, ${team}. ${taken} of ${allowed} this set.`;
}

/** VoiceOver's label for a team's target: "Point to Ortega / Lim, now 18". */
export function targetLabel(team: string, points: number): string {
  return `Point to ${team}, now ${points}`;
}

export type SendState =
  | { readonly kind: "sent" }
  | { readonly kind: "sending"; readonly waiting: number }
  /** No signal: entries wait on the phone and go in order. */
  | { readonly kind: "offline"; readonly waiting: number }
  | {
      readonly kind: "failed";
      readonly waiting: number;
      readonly reference?: string;
      readonly message?: string;
    };

/**
 * The words under the score for how its entries stand with the server.
 * Offline, they say honestly that the turn can be taken after
 * `staleAfterMinutes` without signal (the server's
 * `LIVE_POLICY.scorekeeperStaleMinutes`, sent as the sheet's
 * `staleAfterMinutes`), after which unsent points stay on this phone only
 * (FINDINGS F5).
 */
export function sendWords(
  send: SendState,
  staleAfterMinutes = 3,
): {
  readonly tone: "ok" | "neutral" | "warn";
  readonly chip: string;
  readonly note?: string;
} {
  switch (send.kind) {
    case "sent":
      return { tone: "ok", chip: "Sent" };
    case "sending":
      return { tone: "neutral", chip: "Sending" };
    case "offline":
      return {
        tone: "warn",
        chip: `Waiting to send: ${send.waiting}`,
        note: `No signal. Points are kept on this phone and sent in order when it returns. After ${staleAfterMinutes} minutes without signal someone else can take over the score, and points not sent by then stay on this phone only.`,
      };
    default:
      return {
        tone: "warn",
        chip: `Not sent: ${send.waiting}`,
        note: `${send.message ?? "The last points could not be sent."}${
          send.reference ? ` Reference ${send.reference}.` : ""
        }`,
      };
  }
}

// --- The API ------------------------------------------------------------------

export interface ScoringSide {
  readonly team?: { readonly id: string; readonly name: string };
  readonly awaiting?: string;
}

/** The match card, as far as the sheet reads it. */
export interface ScoringMatch {
  readonly id: string;
  readonly label: string;
  readonly divisionName: string;
  readonly state: string;
  readonly sideA: ScoringSide;
  readonly sideB: ScoringSide;
  readonly court?: { readonly name: string };
  readonly scorekeeper?: ScorekeeperPerson;
}

export interface ScoringStateChanged<E extends LogEvent, F> {
  readonly changed: true;
  readonly version: string;
  readonly match: ScoringMatch;
  readonly format: F;
  readonly events: readonly E[];
  readonly score: FoldedScore;
  readonly nextSequence: number;
  readonly nextMonotonicCounter: number;
  readonly lockedToStaff: boolean;
  readonly you: {
    readonly capacity: ScorekeeperCapacity;
    readonly scorekeeper: boolean;
    readonly thisDevice?: boolean;
    readonly ended?: {
      readonly reason: ScorekeeperEndReason;
      readonly at: string;
    };
  };
  readonly claim: ClaimAnswer;
  readonly staleAfterMinutes: number;
  readonly heartbeatSeconds: number;
}

export type ScoringStateAnswer<E extends LogEvent, F> =
  | { readonly changed: false; readonly version: string }
  | ScoringStateChanged<E, F>;

export interface ScoringWrite {
  readonly accepted: number;
  readonly version: string;
  readonly score: FoldedScore;
  readonly nextSequence: number;
  readonly nextMonotonicCounter: number;
  readonly ended: boolean;
  readonly matchStatus: string;
}

export type EndMatchHow =
  | { readonly kind: "point"; readonly winner: ScoreSide }
  | { readonly kind: "set" }
  | { readonly kind: "retirement"; readonly side: ScoreSide };

export interface PreviewTeams {
  readonly teamA?: { readonly name: string };
  readonly teamB?: { readonly name: string };
}

export interface EndMatchPreview {
  readonly endsMatch: boolean;
  readonly score: FoldedScore;
  readonly winnerTeamId?: string;
  readonly standsAtOnce: boolean;
  readonly downstream?: readonly {
    readonly match: ScoringMatch;
    readonly change: string;
    readonly after: PreviewTeams;
  }[];
  readonly blocked?: readonly {
    readonly match: ScoringMatch;
    readonly reason: string;
  }[];
}

export interface ScorekeeperServerEntry {
  readonly matchId: string;
  readonly deviceId: string;
  readonly surface: ScorekeeperSurface;
  readonly eventId: string;
  readonly occurredAt: string;
  readonly idempotencyKey: string;
}

/** `player.live.scoring`, as the score sheet calls it. */
export interface ScorekeeperApi<E extends LogEvent, F> {
  readonly state: (input: {
    readonly matchId: string;
    readonly deviceId?: string;
    readonly version?: string;
  }) => Promise<ScoringStateAnswer<E, F>>;
  readonly claim: (input: {
    readonly matchId: string;
    readonly deviceId: string;
    readonly surface: ScorekeeperSurface;
    readonly idempotencyKey: string;
  }) => Promise<{ readonly started: boolean; readonly replaced: boolean }>;
  readonly release: (input: {
    readonly matchId: string;
    readonly idempotencyKey: string;
  }) => Promise<{ readonly released: boolean }>;
  readonly heartbeat: (input: {
    readonly matchId: string;
    readonly deviceId: string;
  }) => Promise<{
    readonly scorekeeper: boolean;
    readonly ended?: { readonly reason: ScorekeeperEndReason };
  }>;
  readonly recordPoint: (input: {
    readonly matchId: string;
    readonly deviceId: string;
    readonly surface: ScorekeeperSurface;
    readonly entries: readonly PendingEntry<E>[];
    readonly idempotencyKey: string;
  }) => Promise<ScoringWrite>;
  readonly endSet: (input: ScorekeeperServerEntry) => Promise<ScoringWrite>;
  readonly endMatchPreview: (input: {
    readonly matchId: string;
    readonly how: EndMatchHow;
  }) => Promise<EndMatchPreview>;
  readonly endMatch: (
    input: ScorekeeperServerEntry & {
      readonly how:
        | { readonly kind: "set" }
        | { readonly kind: "retirement"; readonly side: ScoreSide };
      readonly confirmed: true;
    },
  ) => Promise<ScoringWrite>;
}

/** Where the queue is kept on the phone. */
export interface ScorekeeperStorage {
  readonly get: (key: string) => Promise<string | null>;
  readonly set: (key: string, value: string) => Promise<void>;
  readonly remove: (key: string) => Promise<void>;
}

export const scorekeeperQueueKey = (matchId: string) =>
  `duna.scorekeeper.v1:${matchId}`;
export const scorekeeperAsideKey = (matchId: string) =>
  `duna.scorekeeper.aside.v1:${matchId}`;
