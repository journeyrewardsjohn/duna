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
} as const;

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
  readonly courts: readonly { readonly id: string; readonly name: string }[];
  readonly divisions: readonly LiveDivision[];
  readonly people: Readonly<Record<string, LivePerson>>;
  /** Newest first. */
  readonly changes: readonly LiveScheduleChange[];
  /** The latest call of each match. */
  readonly calls: readonly LiveCourtCall[];
}
