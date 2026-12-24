"use server";

import {
  codeOf,
  eventKey,
  isDemoClub,
  plainError,
  runEventAction,
  type EventActionResult,
} from "@/components/events/events-action-run";
import type {
  DeskMatch,
  DeskResultInput,
} from "@/components/events/desk-model";
import { loadEvent } from "@/components/events/events-data";
import {
  demoDecidedStates,
  demoLiveEvent,
  demoStreamStates,
  liveDemoDay,
} from "@/components/events/live-demo-map";
import {
  refusalWords,
  type ConfirmPreview,
  type CorrectionChoice,
  type CorrectionEntry,
  type CorrectionPreview,
  type CorrectionResult,
  type EndMatchHow,
  type EndMatchPreview,
  type EntryAccess,
  type FinishPreview,
  type LiveAction,
  type MatchPoints,
  type PrizeInput,
  type Prizes,
  type PublishSchedulePreview,
  type EventStreams,
  type ScoreAccess,
  type StreamAdd,
  type StreamSetting,
} from "@/components/events/live-words";
import {
  eventMoreItems,
  type EventMoreItem,
} from "@/components/events/stage-model";
import { isNotConfiguredAnswer } from "@/components/money/money-data";
import { getServerCaller } from "@/lib/api";

/**
 * Scorekeepers, corrections, who can enter, finishing an event and prize
 * money (H-LIVE-2): each one procedure of `operator.live.*` or
 * `player.live.scoring.*` (docs/product/duna-live.md, the LIVE-API-2
 * sections). The server decides who may do what and what a role is shown:
 * the club's fee totals and the prize awards are simply absent from the
 * answer for a role without `payments:read`. Nothing here moves money.
 *
 * A refusal reaches the screen as a plain sentence (`refusalWords`), with
 * the request's reference.
 */

type Result<T> = EventActionResult<T>;
type Caller = Awaited<ReturnType<typeof getServerCaller>>;

/** The demo club's events open their Duna Live demo day. */
async function liveId(sessionId: string): Promise<string> {
  return (
    ((await isDemoClub()) && demoLiveEvent(sessionId)?.sessionId) || sessionId
  );
}
/** The demo club's live day (not its finished event, and never a real one). */
async function onDemoDay(sessionId: string): Promise<boolean> {
  return (
    (await isDemoClub()) &&
    demoLiveEvent(sessionId)?.sessionId === liveDemoDay.sessionId
  );
}
async function liveSlug(sessionId: string, slug: string): Promise<string> {
  return ((await isDemoClub()) && demoLiveEvent(sessionId)?.slug) || slug;
}

/**
 * Runs one procedure and turns a refusal into plain words. An answer the
 * environment cannot give ("not configured") and a fault on our side pass
 * through to the shared runner as they are; so does a read a role may not
 * make, which the screens treat as "not part of your role".
 */
function live<T>(
  action: LiveAction,
  name: string,
  sessionId: string | undefined,
  perform: (caller: Caller) => Promise<T>,
  options: { readonly read?: boolean } = {},
): Promise<Result<T>> {
  return runEventAction(
    name,
    sessionId,
    async () => {
      const caller = await getServerCaller();
      try {
        return await perform(caller);
      } catch (error) {
        const code = codeOf(error);
        if (
          !code ||
          code === "INTERNAL_SERVER_ERROR" ||
          isNotConfiguredAnswer(error) ||
          (options.read && code === "FORBIDDEN")
        )
          throw error;
        throw plainError(
          code === "FORBIDDEN" ? "CONFLICT" : code,
          refusalWords(
            action,
            code,
            error instanceof Error ? error.message : undefined,
          ),
        );
      }
    },
    options,
  );
}

const reasonOf = (value: string) => {
  const text = value.trim();
  if (text.length < 3)
    throw plainError("BAD_REQUEST", "Say why, in a few words.");
  return text.slice(0, 280);
};

const deviceOf = (value: string) => {
  const text = value.trim().slice(0, 128);
  if (text.length < 3)
    throw plainError("BAD_REQUEST", "This browser has no scoring device id.");
  return text;
};

/* ───────────────────────────── Scorekeepers ───────────────────────────── */

export async function takeOverScoringAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly deviceId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ replaced: boolean; started: boolean }>> {
  return live(
    "scoring",
    "take_over_scoring",
    input.sessionId,
    async (caller) => {
      const reason = input.reason.trim();
      const result = await caller.operator.live.takeOverScoring({
        matchId: input.matchId,
        deviceId: deviceOf(input.deviceId),
        surface: "hq",
        ...(reason.length >= 3 ? { reason: reason.slice(0, 280) } : {}),
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      });
      return { replaced: result.replaced, started: result.started };
    },
  );
}

export async function removeScorekeeperAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ removed: boolean }>> {
  return live("scoring", "remove_scorekeeper", input.sessionId, (caller) =>
    caller.operator.live.removeScorekeeper({
      matchId: input.matchId,
      reason: reasonOf(input.reason),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    }),
  );
}

export async function lockScoringAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly locked: boolean;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ lockedToStaff: boolean; scorekeeperRemoved: boolean }>> {
  return live("scoring", "lock_scoring", input.sessionId, (caller) =>
    caller.operator.live.lockScoringToStaff({
      matchId: input.matchId,
      locked: input.locked,
      reason: reasonOf(input.reason),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    }),
  );
}

/** Sets the points of the set in play, with a reason. */
export async function overrideScoreAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly a: number;
  readonly b: number;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ ended: boolean }>> {
  return live("scoring", "override_score", input.sessionId, async (caller) => {
    const point = (value: number) =>
      Number.isInteger(value) && value >= 0 && value <= 99;
    if (!point(input.a) || !point(input.b))
      throw plainError("BAD_REQUEST", "A set score is 0 to 99 for each team.");
    const result = await caller.operator.live.overrideScore({
      matchId: input.matchId,
      target: { kind: "current-set", a: input.a, b: input.b },
      reason: reasonOf(input.reason),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { ended: result.kind === "current-set" ? result.ended : true };
  });
}

export async function assignOfficiatingAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly teamId?: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ officiatingTeamId?: string }>> {
  return live("officiating", "assign_officiating", input.sessionId, (caller) =>
    caller.operator.live.assignOfficiatingTeam({
      matchId: input.matchId,
      ...(input.teamId ? { teamId: input.teamId } : {}),
      idempotencyKey: eventKey(input.idempotencyKey),
    }),
  );
}

export async function scoreAccessAction(input: {
  readonly sessionId: string;
}): Promise<Result<{ scoreAccess: ScoreAccess }>> {
  return live(
    "read",
    "score_access",
    undefined,
    async (caller) =>
      caller.operator.live.scoreAccess({
        sessionId: await liveId(input.sessionId),
      }),
    { read: true },
  );
}

export async function setScoreAccessAction(input: {
  readonly sessionId: string;
  readonly access: ScoreAccess;
  readonly idempotencyKey: string;
}): Promise<Result<{ scoreAccess: ScoreAccess }>> {
  return live(
    "score-access",
    "set_score_access",
    input.sessionId,
    async (caller) =>
      caller.operator.live.setScoreAccess({
        sessionId: await liveId(input.sessionId),
        access: input.access,
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      }),
  );
}

/** The last points of one match, for the court's point-by-point log. */
export async function matchPointsAction(input: {
  readonly matchId: string;
}): Promise<Result<MatchPoints>> {
  return live(
    "read",
    "match_points",
    undefined,
    async (caller) => {
      const answer = await caller.public.live.matchScoring({
        matchId: input.matchId,
      });
      return answer.changed ? answer.points : [];
    },
    { read: true },
  );
}

/* ─────────────────── Keeping score from HQ (after a takeover) ─────────────────── */

export interface HqScoreSheet {
  readonly scorekeeper: boolean;
  /** Why this turn ended, in the server's words, when it has. */
  readonly ended?: string;
  readonly sets: readonly (readonly [number, number])[];
  readonly nextSequence: number;
  readonly nextMonotonicCounter: number;
  readonly matchEnded: boolean;
  /** Timeouts each team has taken in the set in play, team A then team B. */
  readonly timeoutsTaken: readonly [number, number];
  /** Timeouts a team has in one set; 0 when the format has none. */
  readonly timeoutsAllowed: number;
}

/** What a scoring entry answers: the score after it, and the next numbers. */
export type HqScoreWrite = Pick<
  HqScoreSheet,
  | "sets"
  | "nextSequence"
  | "nextMonotonicCounter"
  | "matchEnded"
  | "timeoutsTaken"
>;

const scoreOf = (score: {
  readonly sets: readonly { readonly a: number; readonly b: number }[];
  readonly timeouts: { readonly A: number; readonly B: number };
}) => ({
  sets: score.sets.map((set) => [set.a, set.b] as const),
  timeoutsTaken: [score.timeouts.A, score.timeouts.B] as const,
});

const ENDED: Readonly<Record<string, string>> = {
  released: "You stopped keeping score of this match.",
  taken_over: "Another member of staff took over scoring of this match.",
  removed: "You were removed as scorekeeper of this match.",
  replaced_stale:
    "Someone else took over the score after this browser sent nothing for a while.",
  locked_to_staff: "The match was locked to staff.",
  match_ended: "This match has ended.",
  event_finished: "This event is finished, so scoring is closed.",
};

/** Whether this browser is the scoring device, and the numbers its next entry carries. */
export async function scoreSheetAction(input: {
  readonly matchId: string;
  readonly deviceId: string;
}): Promise<Result<HqScoreSheet>> {
  return live(
    "read",
    "score_sheet",
    undefined,
    async (caller) => {
      const state = await caller.player.live.scoring.state({
        matchId: input.matchId,
        deviceId: deviceOf(input.deviceId),
      });
      if (!state.changed)
        throw plainError("CONFLICT", "The score sheet didn't load. Try again.");
      return {
        scorekeeper: state.you.scorekeeper && state.you.thisDevice !== false,
        ...(state.you.ended
          ? { ended: ENDED[state.you.ended.reason] ?? "Your turn ended." }
          : {}),
        ...scoreOf(state.score),
        nextSequence: state.nextSequence,
        nextMonotonicCounter: state.nextMonotonicCounter,
        matchEnded:
          state.score.status === "complete" || state.score.status === "forfeit",
        timeoutsAllowed: state.format.timeoutsPerTeamPerSet,
      };
    },
    { read: true },
  );
}

/**
 * Become the match's scorekeeper from this browser, as club staff, when
 * nobody keeps its score (LIVE-FINISH). While another person does, the
 * server refuses with their name and the desk's Take over path applies.
 */
export async function claimScoringAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly deviceId: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ started: boolean }>> {
  return live("scoring", "claim_scoring", input.sessionId, async (caller) => {
    const claim = await caller.player.live.scoring.claim({
      matchId: input.matchId,
      deviceId: deviceOf(input.deviceId),
      surface: "hq",
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { started: claim.started };
  });
}

export type HqScoreEntry =
  | {
      readonly kind: "point";
      readonly winner: "A" | "B";
      readonly sequence: number;
      readonly monotonicCounter: number;
      /** The person reviewed that this point ends the match. */
      readonly endsMatchReviewed?: boolean;
    }
  | {
      readonly kind: "timeout";
      readonly team: "A" | "B";
      readonly sequence: number;
      readonly monotonicCounter: number;
    }
  | { readonly kind: "undo" }
  | { readonly kind: "end-set" };

/**
 * One entry of the point log: a point, a timeout, taking the last entry
 * back, or closing the set in play at its score. The person's tap is the
 * confirmation, except for a point that would end the match: that one is
 * not recorded until the person has seen what advances (`ends-match`).
 */
export async function scorePointAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly deviceId: string;
  readonly entry: HqScoreEntry;
  readonly idempotencyKey: string;
}): Promise<
  Result<
    | ({ readonly kind: "recorded" } & HqScoreWrite)
    | { readonly kind: "ends-match"; readonly preview: EndMatchPreview }
  >
> {
  return live("scoring", "score_point", undefined, async (caller) => {
    const entry = input.entry;
    const shared = {
      matchId: input.matchId,
      deviceId: deviceOf(input.deviceId),
      surface: "hq" as const,
      idempotencyKey: eventKey(input.idempotencyKey),
    };
    const occurredAt = new Date().toISOString();
    if (entry.kind === "point" && !entry.endsMatchReviewed) {
      const preview = await caller.player.live.scoring.endMatchPreview({
        matchId: input.matchId,
        how: { kind: "point", winner: entry.winner },
      });
      if (preview.endsMatch) return { kind: "ends-match" as const, preview };
    }
    const result =
      entry.kind === "undo"
        ? await caller.player.live.scoring.undo({
            ...shared,
            eventId: crypto.randomUUID(),
            occurredAt,
          })
        : entry.kind === "end-set"
          ? await caller.player.live.scoring.endSet({
              ...shared,
              eventId: crypto.randomUUID(),
              occurredAt,
            })
          : await caller.player.live.scoring.recordPoint({
              ...shared,
              entries: [
                {
                  sequence: entry.sequence,
                  monotonicCounter: entry.monotonicCounter,
                  event:
                    entry.kind === "timeout"
                      ? {
                          id: crypto.randomUUID(),
                          type: "timeout",
                          team: entry.team,
                          occurredAt,
                        }
                      : {
                          id: crypto.randomUUID(),
                          type: "rally-won",
                          winner: entry.winner,
                          occurredAt,
                        },
                },
              ],
            });
    return {
      kind: "recorded" as const,
      ...scoreOf(result.score),
      nextSequence: result.nextSequence,
      nextMonotonicCounter: result.nextMonotonicCounter,
      matchEnded: result.ended,
    };
  });
}

/** Before ending a match from the score sheet: the final score and who advances. */
export async function endMatchPreviewAction(input: {
  readonly matchId: string;
  readonly how: EndMatchHow;
}): Promise<Result<EndMatchPreview>> {
  return live(
    "scoring",
    "end_match_preview",
    undefined,
    (caller) =>
      caller.player.live.scoring.endMatchPreview({
        matchId: input.matchId,
        how: input.how,
      }),
    { read: true },
  );
}

/** Ends the match: the set in play closed at its score, or a team stopping. */
export async function endMatchAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly deviceId: string;
  readonly how: Exclude<EndMatchHow, { kind: "point" }>;
  readonly idempotencyKey: string;
}): Promise<Result<HqScoreWrite>> {
  return live("scoring", "end_match", input.sessionId, async (caller) => {
    const result = await caller.player.live.scoring.endMatch({
      matchId: input.matchId,
      deviceId: deviceOf(input.deviceId),
      surface: "hq",
      eventId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
      how: input.how,
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return {
      ...scoreOf(result.score),
      nextSequence: result.nextSequence,
      nextMonotonicCounter: result.nextMonotonicCounter,
      matchEnded: result.ended,
    };
  });
}

export async function scoreHeartbeatAction(input: {
  readonly matchId: string;
  readonly deviceId: string;
}): Promise<Result<{ scorekeeper: boolean; ended?: string }>> {
  return live(
    "read",
    "score_heartbeat",
    undefined,
    async (caller) => {
      const beat = await caller.player.live.scoring.heartbeat({
        matchId: input.matchId,
        deviceId: deviceOf(input.deviceId),
      });
      return {
        scorekeeper: beat.scorekeeper,
        ...(beat.ended
          ? { ended: ENDED[beat.ended.reason] ?? "Your turn ended." }
          : {}),
      };
    },
    { read: true },
  );
}

export async function releaseScoringAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ released: boolean }>> {
  return live("scoring", "release_scoring", input.sessionId, (caller) =>
    caller.player.live.scoring.release({
      matchId: input.matchId,
      idempotencyKey: eventKey(input.idempotencyKey),
    }),
  );
}

/* ───────────────────────────── Corrections ───────────────────────────── */

/** Every decided match of the event, newest first, for "Correct result". */
export async function decidedMatchesAction(input: {
  readonly sessionId: string;
  readonly slug: string;
}): Promise<Result<readonly DeskMatch[]>> {
  return live(
    "read",
    "decided_matches",
    undefined,
    async (caller) => {
      const snapshot = await caller.public.live.snapshot({
        slug: await liveSlug(input.sessionId, input.slug),
      });
      if (!snapshot.changed) return [];
      const decided = snapshot.divisions
        .flatMap((division) => division.matches)
        .filter(
          (match) =>
            match.state === "decided" &&
            Boolean(match.sideA.team && match.sideB.team) &&
            !match.heat,
        )
        .sort((a, b) =>
          (b.completedAt ?? "").localeCompare(a.completedAt ?? ""),
        );
      // The demo day has no forfeit of its own: its desk shows one.
      return (await onDemoDay(input.sessionId))
        ? demoDecidedStates(decided)
        : decided;
    },
    { read: true },
  );
}

export async function correctionPreviewAction(input: {
  readonly matchId: string;
  readonly result: DeskResultInput;
  readonly choices: readonly CorrectionChoice[];
}): Promise<Result<CorrectionPreview>> {
  return live(
    "correction",
    "correction_preview",
    undefined,
    (caller) =>
      caller.operator.live.correctMatchResultPreview({
        matchId: input.matchId,
        result: input.result,
        choices: [...input.choices],
      }),
    { read: true },
  );
}

/** Applies exactly the reviewed correction; refused if the division moved. */
export async function correctResultAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly result: DeskResultInput;
  readonly choices: readonly CorrectionChoice[];
  readonly previewHash: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<
  Result<
    Pick<
      CorrectionResult,
      "correctionId" | "replays" | "ratingRecomputed" | "notices"
    >
  >
> {
  return live(
    "correction",
    "correct_result",
    input.sessionId,
    async (caller) => {
      const result = await caller.operator.live.correctMatchResult({
        matchId: input.matchId,
        result: input.result,
        choices: [...input.choices],
        previewHash: input.previewHash,
        reason: reasonOf(input.reason),
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      });
      return {
        correctionId: result.correctionId,
        replays: result.replays,
        ratingRecomputed: result.ratingRecomputed,
        notices: result.notices,
      };
    },
  );
}

export async function correctionsAction(input: {
  readonly sessionId: string;
}): Promise<Result<readonly CorrectionEntry[]>> {
  return live(
    "read",
    "corrections",
    undefined,
    async (caller) =>
      (
        await caller.operator.live.corrections({
          sessionId: await liveId(input.sessionId),
        })
      ).corrections,
    { read: true },
  );
}

/* ───────────────────────────── Who can enter ───────────────────────────── */

export async function entryAccessAction(input: {
  readonly sessionId: string;
}): Promise<Result<EntryAccess>> {
  return live(
    "read",
    "entry_access",
    undefined,
    async (caller) =>
      caller.operator.live.entryAccess({
        sessionId: await liveId(input.sessionId),
      }),
    { read: true },
  );
}

export async function setEntryAccessAction(input: {
  readonly sessionId: string;
  readonly divisionId?: string;
  readonly rule:
    | { readonly inherit: true }
    | {
        readonly access: "everyone" | "members_only";
        readonly tierIds: readonly string[];
        readonly teamRule: "every_player" | "captain_only";
      };
  readonly idempotencyKey: string;
}): Promise<Result<EntryAccess>> {
  return live(
    "entry-access",
    "set_entry_access",
    input.sessionId,
    async (caller) =>
      caller.operator.live.setEntryAccess({
        sessionId: await liveId(input.sessionId),
        ...(input.divisionId ? { divisionId: input.divisionId } : {}),
        rule:
          "inherit" in input.rule
            ? { inherit: true }
            : {
                access: input.rule.access,
                tierIds: [...input.rule.tierIds].slice(0, 50),
                teamRule: input.rule.teamRule,
              },
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      }),
  );
}

/** From the desk: let a named non-member enter (or take that back). */
export async function allowNonMemberAction(input: {
  readonly sessionId: string;
  readonly personId: string;
  readonly allowed: boolean;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ personId: string; allowed: boolean }>> {
  return live(
    "non-member",
    "allow_non_member",
    input.sessionId,
    async (caller) =>
      caller.operator.live.allowNonMemberEntry({
        sessionId: await liveId(input.sessionId),
        personId: input.personId,
        allowed: input.allowed,
        reason: reasonOf(input.reason),
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      }),
  );
}

export interface StudioLiveLoad {
  /** The club's membership plans a rule can be narrowed to. Names only. */
  readonly memberships: readonly { id: string; name: string }[];
  readonly entry?: EntryAccess;
  readonly scoreAccess?: ScoreAccess;
  readonly prizes?: Prizes;
  /** STREAMS: on, club only or off. */
  readonly streams?: StreamSetting;
  /** LIVE-FINISH: whether signed-out visitors see court numbers. */
  readonly spectatorCourts?: boolean;
}

/**
 * What the event setup shows from Duna Live: the club's memberships, and
 * for a saved event its entry rules, who may keep score and prize tables.
 * An event not saved yet has none of these; the demo club's memberships
 * come from its demo day.
 */
export async function studioLiveAction(input: {
  readonly sessionId?: string;
}): Promise<Result<StudioLiveLoad>> {
  return live(
    "read",
    "studio_live",
    undefined,
    async (caller) => {
      if (!input.sessionId) {
        if (!(await isDemoClub())) return { memberships: [] };
        const demo = await caller.operator.live.entryAccess({
          sessionId: liveDemoDay.sessionId,
        });
        return { memberships: demo.memberships };
      }
      const sessionId = await liveId(input.sessionId);
      const [entry, access, prizes, streams, desk] = await Promise.all([
        caller.operator.live.entryAccess({ sessionId }),
        caller.operator.live.scoreAccess({ sessionId }),
        caller.operator.live.prizes({ sessionId }),
        caller.operator.live.streams({ sessionId }),
        // The club's setting for spectators is on the desk's answer. A desk
        // that cannot be read leaves the setup on the server's default.
        caller.operator.live.eventDesk({ sessionId }).catch(() => undefined),
      ]);
      return {
        memberships: entry.memberships,
        entry,
        scoreAccess: access.scoreAccess,
        prizes,
        streams: streams.setting,
        ...(typeof desk?.event.courtsShown === "boolean"
          ? { spectatorCourts: desk.event.courtsShown }
          : {}),
      };
    },
    { read: true },
  );
}

/* ─────────────────── Finishing and confirming results ─────────────────── */

export async function finishPreviewAction(input: {
  readonly sessionId: string;
}): Promise<Result<FinishPreview>> {
  return live(
    "finish",
    "finish_preview",
    undefined,
    async (caller) =>
      caller.operator.live.finishEventPreview({
        sessionId: await liveId(input.sessionId),
      }),
    { read: true },
  );
}

export async function finishEventAction(input: {
  readonly sessionId: string;
  readonly previewHash: string;
  readonly leaveUndecided: boolean;
  readonly idempotencyKey: string;
}): Promise<Result<{ leftUndecided: number; scorekeepersEnded: number }>> {
  return live("finish", "finish_event", input.sessionId, async (caller) => {
    const result = await caller.operator.live.finishEvent({
      sessionId: await liveId(input.sessionId),
      previewHash: input.previewHash,
      leaveUndecided: input.leaveUndecided,
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return {
      leftUndecided: result.leftUndecided,
      scorekeepersEnded: result.scorekeepersEnded,
    };
  });
}

export async function confirmPreviewAction(input: {
  readonly sessionId: string;
}): Promise<Result<ConfirmPreview>> {
  return live(
    "confirm",
    "confirm_preview",
    undefined,
    async (caller) =>
      caller.operator.live.confirmResultsPreview({
        sessionId: await liveId(input.sessionId),
      }),
    { read: true },
  );
}

export async function confirmResultsAction(input: {
  readonly sessionId: string;
  readonly previewHash: string;
  readonly idempotencyKey: string;
}): Promise<
  Result<{
    teamsPlaced: number;
    prizeAwards: number;
    prizeAwardsToReview: number;
    notices: { sent: number; notConfigured: number; skipped: number };
  }>
> {
  return live("confirm", "confirm_results", input.sessionId, async (caller) => {
    const result = await caller.operator.live.confirmResults({
      sessionId: await liveId(input.sessionId),
      previewHash: input.previewHash,
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return {
      teamsPlaced: result.teamsPlaced,
      prizeAwards: result.prizeAwards,
      prizeAwardsToReview: result.prizeAwardsToReview,
      notices: result.notices,
    };
  });
}

export async function reopenResultsAction(input: {
  readonly sessionId: string;
  readonly reason: string;
  readonly resumePlay: boolean;
  readonly idempotencyKey: string;
}): Promise<Result<{ phase: "live" | "finished" }>> {
  return live("reopen", "reopen_results", input.sessionId, async (caller) => {
    const result = await caller.operator.live.reopenResults({
      sessionId: await liveId(input.sessionId),
      reason: reasonOf(input.reason),
      resumePlay: input.resumePlay,
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { phase: result.phase };
  });
}

export async function unpublishEventAction(input: {
  readonly sessionId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ status: "draft" }>> {
  return live(
    "unpublish",
    "unpublish_event",
    input.sessionId,
    async (caller) => {
      const result = await caller.operator.live.unpublishEvent({
        sessionId: input.sessionId,
        reason: reasonOf(input.reason),
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      });
      return { status: result.status };
    },
  );
}

/**
 * What a row of the Events list may do with its event now (LIVE-FINISH):
 * the same stages the event's own header shows, read when the row's menu
 * opens. A role that may not change or finish the event gets no items.
 */
export async function eventMoreAction(input: {
  readonly sessionId: string;
}): Promise<Result<{ items: readonly EventMoreItem[]; timeZone: string }>> {
  return runEventAction(
    "event_more",
    undefined,
    async () => {
      const load = await loadEvent(input.sessionId);
      if (load.state === "denied")
        throw plainError("NOT_FOUND", "Your role can't open this event.");
      if (load.state !== "ok")
        throw plainError("NOT_FOUND", "This event didn't load. Try again.");
      return {
        items: eventMoreItems(load.view.stages),
        timeZone: load.view.timeZone,
      };
    },
    { read: true },
  );
}

/* ──────────── Publishing the schedule, and what spectators see ──────────── */

/** What publishing the schedule would show, who is told and what blocks it. */
export async function publishSchedulePreviewAction(input: {
  readonly sessionId: string;
}): Promise<Result<PublishSchedulePreview>> {
  return live(
    "publish-schedule",
    "publish_schedule_preview",
    undefined,
    async (caller) =>
      caller.operator.live.publishSchedulePreview({
        sessionId: await liveId(input.sessionId),
      }),
    { read: true },
  );
}

/**
 * Shows courts and times to players and the public before the event goes
 * live and tells each entered player once. Saves exactly the reviewed
 * schedule: the server refuses when a draw or a time moved since.
 */
export async function publishScheduleAction(input: {
  readonly sessionId: string;
  readonly previewHash: string;
  readonly idempotencyKey: string;
}): Promise<
  Result<{
    publishedAt: string;
    alreadyPublished: boolean;
    notices: { sent: number; notConfigured: number; skipped: number };
  }>
> {
  return live(
    "publish-schedule",
    "publish_schedule",
    input.sessionId,
    async (caller) =>
      caller.operator.live.publishSchedule({
        sessionId: await liveId(input.sessionId),
        previewHash: input.previewHash,
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      }),
  );
}

/** Whether signed-out visitors see court numbers at this event. */
export async function setSpectatorCourtsAction(input: {
  readonly sessionId: string;
  readonly visible: boolean;
  readonly idempotencyKey: string;
}): Promise<Result<{ visible: boolean }>> {
  return live(
    "spectator-courts",
    "spectator_courts",
    input.sessionId,
    async (caller) => {
      const result = await caller.operator.live.setSpectatorCourts({
        sessionId: await liveId(input.sessionId),
        visible: input.visible,
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      });
      return { visible: result.spectatorsSeeCourts };
    },
  );
}

/* ───────────────────────────── Prize money ───────────────────────────── */

/**
 * Every division's prize table and pool and the event's total. The fee
 * totals behind a percentage pool and the awards are in the answer only
 * for a role with `payments:read`: the server leaves them out otherwise.
 */
export async function prizesAction(input: {
  readonly sessionId: string;
}): Promise<Result<Prizes>> {
  return live(
    "read",
    "prizes",
    undefined,
    async (caller) =>
      caller.operator.live.prizes({ sessionId: await liveId(input.sessionId) }),
    { read: true },
  );
}

export async function setDivisionPrizesAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly prize: PrizeInput;
  readonly idempotencyKey: string;
}): Promise<Result<{ divisionId: string }>> {
  return live(
    "prizes",
    "set_division_prizes",
    input.sessionId,
    async (caller) => {
      const result = await caller.operator.live.setDivisionPrizes({
        divisionId: input.divisionId,
        prize: input.prize,
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      });
      return { divisionId: result.divisionId };
    },
  );
}

/** Records that the club paid an award (or takes the mark back). No money moves. */
export async function markPrizeAwardAction(input: {
  readonly sessionId: string;
  readonly awardId: string;
  readonly paid: boolean;
  readonly how: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ status: "owed" | "marked_paid" }>> {
  return live("award", "mark_prize_award", input.sessionId, async (caller) => {
    const how = input.how.trim().slice(0, 280);
    if (input.paid && how.length < 1)
      throw plainError("BAD_REQUEST", "Say how it was paid.");
    const result = await caller.operator.live.markPrizeAward({
      awardId: input.awardId,
      paid: input.paid,
      ...(input.paid ? { how } : {}),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { status: result.status };
  });
}

export async function editPrizeSplitAction(input: {
  readonly sessionId: string;
  readonly awardId: string;
  readonly split: readonly { personId: string; amountMinor: number }[];
  readonly idempotencyKey: string;
}): Promise<Result<{ awardId: string }>> {
  return live("award", "edit_prize_split", input.sessionId, async (caller) => {
    const result = await caller.operator.live.editPrizeSplit({
      awardId: input.awardId,
      split: input.split.map((share) => ({
        personId: share.personId,
        amountMinor: share.amountMinor,
      })),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { awardId: result.awardId };
  });
}

/* ─────────────────────────────── Streams ─────────────────────────────── */

/**
 * Streams on the event's matches (STREAMS, docs/design/duna-live-streams.md):
 * every stream with who added it, the community-streams setting and the
 * reports queue. The server decides who may change any of it.
 */
export async function eventStreamsAction(input: {
  readonly sessionId: string;
}): Promise<Result<EventStreams>> {
  return live(
    "read",
    "event_streams",
    undefined,
    async (caller) => {
      const streams = await caller.operator.live.streams({
        sessionId: await liveId(input.sessionId),
      });
      // The demo day has no camera that lost signal: its desk shows one.
      return (await onDemoDay(input.sessionId))
        ? demoStreamStates(streams)
        : streams;
    },
    { read: true },
  );
}

/**
 * What the desk plays when staff press Watch on a camera in the Duna app.
 * The server applies the same rule as the public match page: a camera its
 * owner kept private is refused for the club too.
 */
export type CameraPlayback =
  | {
      readonly state: "ready";
      readonly kind: "frame" | "video";
      readonly src: string;
      readonly poster?: string;
    }
  | { readonly state: "not-ready" | "refused" | "demo" };

export async function streamPlaybackAction(input: {
  readonly videoId: string;
}): Promise<Result<CameraPlayback>> {
  return live(
    "read",
    "stream_playback",
    undefined,
    async (caller): Promise<CameraPlayback> => {
      if (await isDemoClub()) return { state: "demo" };
      try {
        const playback = await caller.public.videoPlayback({
          videoId: input.videoId,
          platform: "web",
        });
        const poster = playback.posterUrl
          ? { poster: playback.posterUrl }
          : undefined;
        if (playback.embedUrl)
          return {
            state: "ready",
            kind: "frame",
            src: playback.embedUrl,
            ...poster,
          };
        if (playback.sourceUrl)
          return {
            state: "ready",
            kind: "video",
            src: playback.sourceUrl,
            ...poster,
          };
        return { state: "not-ready" };
      } catch (error) {
        const code = codeOf(error);
        if (code === "PRECONDITION_FAILED") return { state: "not-ready" };
        if (code === "FORBIDDEN" || code === "NOT_FOUND")
          return { state: "refused" };
        throw error;
      }
    },
    { read: true },
  );
}

export async function addClubStreamAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly url: string;
  readonly label?: string;
  readonly idempotencyKey: string;
}): Promise<Result<StreamAdd>> {
  return live("streams", "add_club_stream", input.sessionId, (caller) =>
    caller.operator.live.addClubStream({
      matchId: input.matchId,
      url: input.url.trim(),
      ...(input.label?.trim() ? { label: input.label.trim() } : {}),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    }),
  );
}

export async function removeStreamAction(input: {
  readonly sessionId: string;
  readonly streamId: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ removed: boolean }>> {
  return live("streams", "remove_stream", input.sessionId, (caller) =>
    caller.operator.live.removeStream({
      streamId: input.streamId,
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    }),
  );
}

export async function setCommunityStreamsAction(input: {
  readonly sessionId: string;
  readonly setting: StreamSetting;
  readonly idempotencyKey: string;
}): Promise<Result<{ setting: StreamSetting }>> {
  return live(
    "streams",
    "set_community_streams",
    input.sessionId,
    async (caller) =>
      caller.operator.live.setCommunityStreams({
        sessionId: await liveId(input.sessionId),
        setting: input.setting,
        confirmed: true,
        idempotencyKey: eventKey(input.idempotencyKey),
      }),
  );
}

export async function resolveStreamReportsAction(input: {
  readonly sessionId: string;
  readonly streamId: string;
  readonly decision: "keep" | "remove";
  readonly idempotencyKey: string;
}): Promise<Result<{ status: string; hidden: boolean; resolved: number }>> {
  return live("streams", "resolve_stream_reports", input.sessionId, (caller) =>
    caller.operator.live.resolveStreamReports({
      streamId: input.streamId,
      decision: input.decision,
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    }),
  );
}
