/**
 * `player.live.scoring` held in memory: the same rules as the server for
 * who may send, in what order, and what a repeated key answers. The apps'
 * preview builds run their score sheets on it (nothing is sent), and the
 * tests replay lost replies, lost signal and a club takeover against it.
 */
import {
  enqueueEntry,
  queueFromLog,
  type ClaimAnswer,
  type FoldedScore,
  type LogEvent,
  type ScoreEngine,
  type ScoreSide,
  type ScorekeeperCapacity,
  type ScorekeeperEndReason,
  type EndMatchPreview,
  type ScorekeeperApi,
  type ScoringMatch,
  type ScoringStateChanged,
  type ScoringWrite,
  scorekeeperQueueKey,
} from "./scorekeeper";

export interface MemoryScoringOptions<E extends LogEvent, F> {
  readonly match: ScoringMatch;
  readonly format: F;
  readonly engine: ScoreEngine<E, F>;
  /** The log so far, `match-started` first. */
  readonly events: readonly E[];
  readonly capacity: ScorekeeperCapacity;
  /** This person already keeps score on this device. */
  readonly keeping?: boolean;
  /** What `state.claim` answers while this person is not the scorekeeper. */
  readonly claim?: ClaimAnswer;
  /** The entries the server writes itself. */
  readonly make: {
    readonly endSet: (score: FoldedScore, id: string, at: string) => E;
    readonly retire: (side: ScoreSide, id: string, at: string) => E;
  };
  /** What a final score moves, for the preview. */
  readonly downstream?: EndMatchPreview["downstream"];
}

export interface MemoryScoring<E extends LogEvent, F> extends ScorekeeperApi<
  E,
  F
> {
  readonly control: {
    /** No signal: every call fails like a dropped connection. */
    readonly offline: (value: boolean) => void;
    /** The next write is stored, but its reply is lost. */
    readonly loseNextReply: () => void;
    /** The club ends this person's turn. */
    readonly end: (reason: ScorekeeperEndReason, claim?: ClaimAnswer) => void;
    /** The club sets the log (a score override). */
    readonly setLog: (events: readonly E[]) => void;
    readonly log: () => readonly E[];
    /** How many `recordPoint` calls stored something new. */
    readonly writes: () => number;
  };
}

const OFFICIAL: readonly ScorekeeperCapacity[] = ["staff", "officiating_team"];

/** A failure with no code: what a dropped connection looks like. */
export function networkFailure(): Error {
  return new TypeError("Network request failed");
}

function refused(code: string, message: string): Error {
  return Object.assign(new Error(message), { data: { code } });
}

export function createMemoryScoring<E extends LogEvent, F>(
  options: MemoryScoringOptions<E, F>,
): MemoryScoring<E, F> {
  const { engine, format } = options;
  let log: E[] = [...options.events];
  let keeping = options.keeping === true;
  let claim: ClaimAnswer = options.claim ?? { allowed: true };
  let ended: { reason: ScorekeeperEndReason; at: string } | undefined;
  let offline = false;
  let loseReply = false;
  let revision = 1;
  let stored = 0;
  let status = options.match.state;
  const answers = new Map<string, ScoringWrite>();

  const fold = () => engine.fold(log, format);
  const over = () => {
    const score = fold();
    return score.status === "complete" || score.status === "forfeit";
  };
  const reach = () => {
    if (offline) throw networkFailure();
  };
  const write = (accepted: number): ScoringWrite => {
    revision += 1;
    if (over()) {
      status = OFFICIAL.includes(options.capacity)
        ? "decided"
        : "result-pending";
      keeping = false;
    }
    return {
      accepted,
      version: `memory.${revision}`,
      score: fold(),
      nextSequence: log.length + 1,
      nextMonotonicCounter: log.length + 1,
      ended: over(),
      matchStatus: status,
    };
  };
  const mustKeep = () => {
    if (keeping) return;
    throw refused(
      "CONFLICT",
      ended?.reason === "taken_over"
        ? "The club took over scoring of this match. Entries not sent from this device can only be put aside."
        : "You are not keeping score of this match. Entries not sent from this device can only be put aside.",
    );
  };
  const reply = <T>(answer: T): T => {
    if (loseReply) {
      loseReply = false;
      throw networkFailure();
    }
    return answer;
  };
  const state = (): ScoringStateChanged<E, F> => ({
    changed: true,
    version: `memory.${revision}`,
    match: { ...options.match, state: status },
    format,
    events: log,
    score: fold(),
    nextSequence: log.length + 1,
    nextMonotonicCounter: log.length + 1,
    lockedToStaff: claim.refusal === "locked_to_staff",
    you: {
      capacity: options.capacity,
      scorekeeper: keeping,
      thisDevice: keeping,
      ...(ended ? { ended } : {}),
    },
    claim: keeping ? { allowed: true } : claim,
    staleAfterMinutes: 3,
    heartbeatSeconds: 30,
  });

  return {
    state: async (input) => {
      reach();
      return input.version === `memory.${revision}`
        ? { changed: false, version: input.version }
        : state();
    },
    claim: async () => {
      reach();
      if (!keeping && !claim.allowed)
        throw refused(
          claim.refusal === "taken" ? "CONFLICT" : "FORBIDDEN",
          claim.message ?? "You cannot keep score of this match.",
        );
      const replaced = !keeping && Boolean(claim.heldBy);
      keeping = true;
      ended = undefined;
      revision += 1;
      return { started: log.length <= 1, replaced };
    },
    release: async () => {
      reach();
      const released = keeping;
      keeping = false;
      revision += 1;
      return { released };
    },
    heartbeat: async () => {
      reach();
      return { scorekeeper: keeping, ...(ended ? { ended } : {}) };
    },
    recordPoint: async (input) => {
      reach();
      const before = answers.get(input.idempotencyKey);
      if (before) return reply(before);
      mustKeep();
      const fresh = input.entries.filter(
        (entry) => !log.some((held) => held.id === entry.event.id),
      );
      if (fresh[0] && fresh[0].sequence !== log.length + 1)
        throw refused(
          "CONFLICT",
          "These entries do not continue this match's log. Reload the score.",
        );
      log = [...log, ...fresh.map((entry) => entry.event)];
      if (fresh.length) stored += 1;
      const answer = write(fresh.length);
      answers.set(input.idempotencyKey, answer);
      return reply(answer);
    },
    endSet: async (input) => {
      reach();
      mustKeep();
      if (!log.some((held) => held.id === input.eventId))
        log = [
          ...log,
          options.make.endSet(fold(), input.eventId, input.occurredAt),
        ];
      return reply(write(1));
    },
    endMatchPreview: async (input) => {
      reach();
      const how = input.how;
      const at = new Date(0).toISOString();
      const probe = "00000000-0000-4000-8000-00000000000f";
      const next =
        how.kind === "point"
          ? engine.point(how.winner, probe, at)
          : how.kind === "set"
            ? options.make.endSet(fold(), probe, at)
            : options.make.retire(how.side, probe, at);
      const score = engine.fold([...log, next], format);
      const endsMatch =
        score.status === "complete" || score.status === "forfeit";
      const winner =
        score.winner === "B" ? options.match.sideB : options.match.sideA;
      return {
        endsMatch,
        score,
        ...(endsMatch && winner.team ? { winnerTeamId: winner.team.id } : {}),
        standsAtOnce: OFFICIAL.includes(options.capacity),
        ...(endsMatch && options.downstream
          ? { downstream: options.downstream }
          : {}),
      };
    },
    endMatch: async (input) => {
      reach();
      mustKeep();
      if (!log.some((held) => held.id === input.eventId))
        log = [
          ...log,
          input.how.kind === "set"
            ? options.make.endSet(fold(), input.eventId, input.occurredAt)
            : options.make.retire(
                input.how.side,
                input.eventId,
                input.occurredAt,
              ),
        ];
      return reply(write(1));
    },
    control: {
      offline: (value) => {
        offline = value;
      },
      loseNextReply: () => {
        loseReply = true;
      },
      end: (reason, next) => {
        keeping = false;
        ended = { reason, at: new Date().toISOString() };
        if (next) claim = next;
        revision += 1;
      },
      setLog: (events) => {
        log = [...events];
        revision += 1;
      },
      log: () => log,
      writes: () => stored,
    },
  };
}

// --- Preview builds -----------------------------------------------------------

/** A log that folds to the given sets (the last one in play). */
export function seedScoringLog<E extends LogEvent, F>(
  engine: ScoreEngine<E, F>,
  start: E,
  sets: readonly (readonly [number, number])[],
): E[] {
  const events: E[] = [start];
  let count = 0;
  const rally = (side: ScoreSide) => {
    count += 1;
    events.push(
      engine.point(
        side,
        `00000000-0000-4000-8000-${String(count).padStart(12, "0")}`,
        new Date(count * 1_000).toISOString(),
      ),
    );
  };
  for (const [a, b] of sets) {
    // The loser's points first, so a finished set ends on its winner's point.
    const [first, firstCount, second, secondCount] =
      a >= b ? (["B", b, "A", a] as const) : (["A", a, "B", b] as const);
    for (let index = 0; index < firstCount; index += 1) rally(first);
    for (let index = 0; index < secondCount; index += 1) rally(second);
  }
  return events;
}

/** The states a preview build can open the score sheet in. */
export const SCORING_PREVIEWS = [
  "claim",
  "keeping",
  "offline",
  "taken",
  "taken-hidden",
  "locked",
  "junior",
  "staff-only",
  "displaced",
  "final",
  "end-set",
  "end-match",
  "release",
  "waiting",
  "stands",
  "failed",
  "loading",
] as const;
export type ScoringPreview = (typeof SCORING_PREVIEWS)[number];

export function isScoringPreview(value: unknown): value is ScoringPreview {
  return SCORING_PREVIEWS.includes(value as ScoringPreview);
}

/**
 * The in-memory server and the phone's storage for one preview state, so a
 * preview build shows every state of the real sheet with nothing sent.
 */
export function createPreviewScoring<E extends LogEvent, F>(
  scenario: ScoringPreview,
  input: Omit<MemoryScoringOptions<E, F>, "events" | "keeping" | "claim"> & {
    readonly start: E;
    /** The score in play: sets so far, the last one open. */
    readonly sets: readonly (readonly [number, number])[];
    /** Sets one point from the end of the match for team A. */
    readonly matchPoint: readonly (readonly [number, number])[];
    /** A finished match. */
    readonly finished: readonly (readonly [number, number])[];
  },
): {
  readonly api: ScorekeeperApi<E, F>;
  readonly storage: {
    readonly get: (key: string) => Promise<string | null>;
    readonly set: (key: string, value: string) => Promise<void>;
    readonly remove: (key: string) => Promise<void>;
  };
} {
  const { start, sets, matchPoint, finished, ...options } = input;
  const done = scenario === "waiting" || scenario === "stands";
  const log = seedScoringLog(
    options.engine,
    start,
    done ? finished : scenario === "final" ? matchPoint : sets,
  );
  const watching: Partial<Record<ScoringPreview, ClaimAnswer>> = {
    claim: { allowed: true },
    taken: {
      allowed: false,
      refusal: "taken",
      message: "Mara Lewis is keeping score of this match.",
      heldBy: { displayName: "Mara Lewis", capacity: "officiating_team" },
    },
    "taken-hidden": {
      allowed: false,
      refusal: "taken",
      message:
        "Someone else is keeping score of this match (a player in the match).",
      heldBy: { capacity: "entrant" },
    },
    locked: {
      allowed: false,
      refusal: "locked_to_staff",
      message:
        "The club has locked this match: only club staff keep its score.",
    },
    junior: {
      allowed: false,
      refusal: "adult_required",
      message:
        "In a junior division, a scorekeeper who is not playing, officiating or club staff must be an adult.",
    },
    "staff-only": {
      allowed: false,
      refusal: "staff_only",
      message: "At this event only club staff keep score.",
    },
    displaced: {
      allowed: false,
      refusal: "taken",
      message: "Dana Cole is keeping score of this match.",
      heldBy: { displayName: "Dana Cole", capacity: "staff" },
    },
  };
  const claim = watching[scenario];
  const memory = createMemoryScoring<E, F>({
    ...options,
    capacity: scenario === "stands" ? "officiating_team" : options.capacity,
    events: log,
    keeping: !claim,
    ...(claim ? { claim } : {}),
  });
  const data = new Map<string, string>();
  const waiting = (count: number) => {
    let queue = queueFromLog<E>(options.match.id, log, {
      nextSequence: log.length + 1,
      nextMonotonicCounter: log.length + 1,
    });
    for (let index = 0; index < count; index += 1)
      queue = enqueueEntry(
        queue,
        options.engine.point(
          index % 2 === 0 ? "A" : "B",
          `00000000-0000-4000-9000-${String(index + 1).padStart(12, "0")}`,
          new Date().toISOString(),
        ),
      );
    data.set(scorekeeperQueueKey(options.match.id), JSON.stringify(queue));
  };
  if (scenario === "offline") {
    waiting(3);
    memory.control.offline(true);
  }
  if (scenario === "displaced") {
    waiting(2);
    memory.control.end("taken_over");
  }
  const api: ScorekeeperApi<E, F> =
    scenario === "failed"
      ? {
          ...memory,
          state: async () => {
            throw Object.assign(new Error("The match could not be read."), {
              data: { code: "INTERNAL_SERVER_ERROR" },
            });
          },
        }
      : scenario === "loading"
        ? { ...memory, state: () => new Promise(() => undefined) }
        : memory;
  return {
    api,
    storage: {
      get: async (key) => data.get(key) ?? null,
      set: async (key, value) => void data.set(key, value),
      remove: async (key) => void data.delete(key),
    },
  };
}
