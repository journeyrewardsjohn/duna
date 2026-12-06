/**
 * Duna Live (LIVE-API): shared types, the decisions that live in one place,
 * and the service error. docs/product/duna-live.md.
 */
import type { BracketMatch, CompetitionSource } from "@duna/league-engine";
import { TRPCError } from "@trpc/server";
import {
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "../../idempotency";

/**
 * The owner's open decisions, with the design's recommendation as the
 * default. Each is one edit here.
 */
export const LIVE_POLICY = {
  /** Spectators see court numbers on the public event pages. */
  spectatorsSeeCourts: true,
  /**
   * Following a team: a signed-out visitor pins teams on their own device
   * (no server record); a signed-in person's follow is stored and brings
   * that team's notices.
   */
  followNeedsAccountForNotices: true,
  /** "You're up soon" goes out when this many matches are ahead on the court. */
  upSoonMatchesAhead: 2,
  searchMinimumLetters: 2,
  searchLimit: 20,
  /** A director's delay, in minutes. */
  maximumDelayMinutes: 240,
  /**
   * LIVE-API-2. Who may keep score when the club has not chosen: any
   * signed-in Duna person (the owner's words, 30 November 2026).
   */
  defaultScoreAccess: "anyone_signed_in",
  /**
   * A scorekeeper who has sent nothing (no point, no heartbeat) for this
   * many minutes can be replaced by another eligible person. The apps send
   * a heartbeat every 30 seconds while the score sheet is open.
   */
  scorekeeperStaleMinutes: 3,
  /**
   * A final score from club staff or the officiating team stands at once.
   * One from an entrant or another member waits for the other team to
   * confirm it, or for the desk.
   */
  officialCapacities: ["staff", "officiating_team"],
  /**
   * A score a player or member reported, that nobody disputed, stands by
   * itself this many minutes after it was reported (`auto-accepted`), so
   * the bracket moves when the other team has left without confirming.
   * It moves no Sand Rating. Default chosen for FINDINGS F4; no product
   * document states a time: the owner to confirm.
   */
  reportedResultAcceptMinutes: 30,
  /** A reason a person types is plain text, at most this long. */
  reasonMaximumLength: 280,
} as const;

export type LiveScoreAccess =
  "staff_only" | "entrants_and_officials" | "anyone_signed_in";
export type LiveScorekeeperCapacity =
  "staff" | "officiating_team" | "entrant" | "member";
export type LiveScorekeeperSurface = "player" | "pro" | "hq" | "web";
export type LiveMatchActivityKind =
  | "scorekeeper-started"
  | "scorekeeper-changed"
  | "scoring-taken-over"
  | "scorekeeper-removed"
  | "score-overridden"
  | "result-corrected";

export interface LiveScorekeeper {
  readonly personId: string;
  readonly capacity: LiveScorekeeperCapacity;
  readonly surface: LiveScorekeeperSurface;
  readonly deviceId: string;
  readonly claimedAt: string;
  readonly lastSeenAt: string;
}

export type LiveErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "CONFLICT"
  | "BAD_REQUEST"
  | "PRECONDITION_FAILED";

export class LiveError extends Error {
  constructor(
    readonly code: LiveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "LiveError";
  }
}

export async function guardedLive<T>(execute: () => Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof LiveError) {
      throw new TRPCError({ code: error.code, message: error.message });
    }
    if (error instanceof IdempotencyConflictError) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This request was already used for something else.",
      });
    }
    if (error instanceof IdempotencyInProgressError) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This change is already in progress.",
      });
    }
    throw error;
  }
}

export interface LivePerson {
  readonly id: string;
  readonly givenName?: string;
  readonly familyName?: string;
  readonly displayName: string;
  readonly avatarUrl?: string;
  readonly isMinor: boolean;
  /** "Hide me from event search". */
  readonly hidden: boolean;
  readonly checkedInAt?: string;
}

export interface LiveTeam {
  readonly id: string;
  readonly seed: number;
  readonly name: string;
  readonly memberIds: readonly string[];
}

export interface LiveOfficialResult {
  readonly revision: number;
  readonly kind: "score" | "forfeit" | "scorer";
  readonly winnerTeamId: string;
  readonly forfeitTeamId?: string;
  readonly sets: readonly (readonly [number, number])[];
  readonly recordedAt: string;
}

export interface LiveMatch {
  readonly id: string;
  readonly logicalId: string;
  readonly bracket: BracketMatch["bracket"];
  readonly round: number;
  readonly position: number;
  readonly sideA: CompetitionSource;
  readonly sideB: CompetitionSource;
  readonly ifNecessary?: boolean;
  readonly label?: string;
  /** The stored `match_status`. */
  readonly status: string;
  readonly teamAId?: string;
  readonly teamBId?: string;
  readonly winnerTeamId?: string;
  readonly courtId?: string;
  readonly scheduledAt?: string;
  readonly startedAt?: string;
  readonly completedAt?: string;
  readonly assignedScorekeeperPersonId?: string;
  /** Sand Rating already moved on this result. */
  readonly ratingApplied?: boolean;
  /** Sets folded from the scoring events, when there are any. */
  readonly scoredSets?: readonly (readonly [number, number])[];
  /** The point-by-point state while the match is in play. */
  readonly points?: {
    readonly setIndex: number;
    readonly serving: "A" | "B";
    readonly setsWon: readonly [number, number];
    /** How many entries the log holds: moves with every point and undo. */
    readonly entries: number;
  };
  /** The person keeping score now, if anyone. */
  readonly scorekeeper?: LiveScorekeeper;
  readonly scoringLockedToStaff?: boolean;
  /** The team the schedule assigns to officiate this match. */
  readonly officiatingTeamId?: string;
  readonly activity?: {
    readonly kind: LiveMatchActivityKind;
    readonly capacity?: LiveScorekeeperCapacity;
    readonly at: string;
  };
  /** The result was corrected at this time. */
  readonly correctedAt?: string;
  /** Kept as played after an earlier result was corrected. */
  readonly correctedAfterPlay?: boolean;
  readonly replayOfMatchId?: string;
  /** STREAMS: streams this match is showing now. */
  readonly streamCount?: number;
  readonly official?: LiveOfficialResult;
  readonly heat?: {
    readonly participantTeamIds: readonly string[];
    readonly advanceCount: number;
    readonly ranking?: readonly string[];
  };
}

export interface LiveDivision {
  readonly id: string;
  readonly name: string;
  readonly bracketId: string;
  readonly version: number;
  readonly format: string;
  readonly advancePerPool: number;
  readonly teams: readonly LiveTeam[];
  readonly pools: Readonly<Record<string, readonly string[]>>;
  readonly matches: readonly LiveMatch[];
  /**
   * A junior division: it has an age cap or a junior flag, or a junior is
   * entered in it. No prize money, no predictions, adult scorekeepers.
   */
  readonly junior: boolean;
}

export interface LiveScheduleChange {
  readonly id: string;
  readonly matchId: string;
  readonly kind: "court" | "time" | "delay";
  readonly fromCourtId?: string;
  readonly toCourtId?: string;
  readonly fromScheduledAt?: string;
  readonly toScheduledAt?: string;
  readonly delayMinutes?: number;
  readonly reason: string;
  readonly at: string;
}

export interface LiveCourtCall {
  readonly id: string;
  readonly matchId: string;
  readonly courtId: string;
  readonly calledAt: string;
  readonly recipients: readonly {
    readonly personId: string;
    readonly teamId: string;
    readonly guardianOfPersonId?: string;
    readonly openedAt?: string;
  }[];
}

/** Everything the reads need about one event, loaded once. */
export interface LiveEvent {
  readonly session: {
    readonly id: string;
    readonly slug: string;
    readonly title: string;
    readonly status: string;
    readonly timezone: string;
    readonly startsAt: string;
    readonly organizationId?: string;
    readonly venueId?: string;
  };
  readonly autoAssignCourts: boolean;
  readonly scoreAccess: LiveScoreAccess;
  /** `finishEvent` ran: no scoring claims, no court calls. */
  readonly finishedAt?: string;
  readonly resultsConfirmedAt?: string;
  readonly resultsVersion: number;
  /**
   * LIVE-FINISH. The club's choice for signed-out visitors; absent means
   * the product default (`LIVE_POLICY.spectatorsSeeCourts`).
   */
  readonly spectatorsSeeCourts?: boolean;
  /** LIVE-FINISH. The schedule was published to players before going live. */
  readonly schedulePublishedAt?: string;
  readonly courts: readonly { readonly id: string; readonly name: string }[];
  readonly divisions: readonly LiveDivision[];
  readonly people: Readonly<Record<string, LivePerson>>;
  /** Newest first. */
  readonly changes: readonly LiveScheduleChange[];
  /** The latest call of each match. */
  readonly calls: readonly LiveCourtCall[];
}

/** One thing a corrected result changed for a team. */
export type LiveCorrectionChange =
  /** The team now plays in this match (it did not, or had another opponent). */
  | { readonly kind: "next-match"; readonly matchId: string }
  /** The team is no longer in this match. */
  | { readonly kind: "removed-from"; readonly matchId: string }
  /** This match's result was set aside: it is played again. */
  | { readonly kind: "replay"; readonly matchId: string }
  /** The match keeps its result although the teams would have differed. */
  | { readonly kind: "stands"; readonly matchId: string }
  | {
      readonly kind: "standing";
      readonly pool: string;
      readonly from: number;
      readonly to: number;
    };

export interface LiveCorrectionEffect {
  readonly teamId: string;
  /** `corrected`: one of the two teams of the corrected match. */
  readonly role: "corrected" | "affected";
  readonly changes: readonly LiveCorrectionChange[];
}
