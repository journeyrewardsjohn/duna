/**
 * Duna Live, the pure part: one loaded event in, every read out. No database
 * and no clock here, so demo mode, the tests and production build the same
 * answer from the same data.
 *
 * Privacy is decided here, by audience:
 * - `public` and `player`: a junior is "First L.", has no photo, and their
 *   team is named from those short names; a hidden person is not found by
 *   name. A player always sees courts; the public does by policy.
 * - `staff`: full names (the people running the day).
 * Money never enters this module.
 */
import {
  defaultPoolTiebreakers,
  deriveOnDeckQueue,
  matchWinAwards,
  proposeCourtAssignments,
  resolveCompetition,
  type CompetitionSource,
  type CompetitionInput,
  type CompetitionMatch,
  type CompetitionResult,
  type DeskMatch,
  type PathOutcome,
  type ResolvedCompetition,
  type ResolvedMatch,
} from "@duna/league-engine";
import type {
  LiveBaseOutcome,
  LiveDesk,
  LiveMatchCard,
  LiveOutcome,
  LivePath,
  LiveTeamRef,
} from "../../contracts/live";
import {
  LIVE_POLICY,
  type LiveCourtCall,
  type LiveDivision,
  type LiveEvent,
  type LiveMatch,
  type LivePerson,
  type LiveScheduleChange,
  type LiveScorekeeper,
  type LiveTeam,
} from "./types";

/** `player`: a signed-in entrant or guardian. Named like the public; always sees courts. */
export type LiveAudience = "public" | "player" | "staff";

const DECIDED = new Set(["verified", "complete", "forfeit"]);

/** The result that stands, or undefined while the match is not decided. */
export function standingResult(
  match: LiveMatch,
): CompetitionResult | undefined {
  if (match.official) {
    return {
      winnerTeamId: match.official.winnerTeamId,
      sets: match.official.sets.map(([a, b]) => ({ a, b })),
      ...(match.official.forfeitTeamId
        ? { forfeitBy: match.official.forfeitTeamId }
        : {}),
    };
  }
  if (!DECIDED.has(match.status) || !match.winnerTeamId) return undefined;
  const loser =
    match.winnerTeamId === match.teamAId ? match.teamBId : match.teamAId;
  return {
    winnerTeamId: match.winnerTeamId,
    sets: (match.scoredSets ?? []).map(([a, b]) => ({ a, b })),
    ...(match.status === "forfeit" && loser ? { forfeitBy: loser } : {}),
  };
}

function engineState(match: LiveMatch): CompetitionMatch["state"] {
  if (match.heat) {
    if (match.status === "cancelled") return "cancelled";
    if (match.heat.ranking || DECIDED.has(match.status)) return "decided";
    return match.status === "scheduled" ? "scheduled" : "live";
  }
  if (standingResult(match)) return "decided";
  if (match.status === "cancelled") return "cancelled";
  return match.status === "scheduled" ? "scheduled" : "live";
}

export function competitionInput(division: LiveDivision): CompetitionInput {
  const individualKob = division.format === "kob-individual-rotation";
  return {
    teams: division.teams.map((team) => ({ id: team.id, seed: team.seed })),
    // An individual rotation's pools hold players, not teams.
    pools: individualKob ? {} : division.pools,
    singleTable: division.format === "round-robin",
    rule: {
      advancePerPool: division.advancePerPool,
      awards: matchWinAwards,
      tiebreakers: defaultPoolTiebreakers,
      coinFlipSeed: division.bracketId,
    },
    matches: division.matches.map((match): CompetitionMatch => {
      const result = standingResult(match);
      return {
        id: match.logicalId,
        bracket: match.bracket,
        round: match.round,
        position: match.position,
        sideA: match.sideA,
        sideB: match.sideB,
        ...(match.ifNecessary ? { ifNecessary: true } : {}),
        ...(match.label ? { label: match.label } : {}),
        ...(match.teamAId ? { teamAId: match.teamAId } : {}),
        ...(match.teamBId ? { teamBId: match.teamBId } : {}),
        state: engineState(match),
        ...(result && !match.heat ? { result } : {}),
        ...(match.courtId ? { courtId: match.courtId } : {}),
        ...(match.scheduledAt ? { scheduledAt: match.scheduledAt } : {}),
        ...(match.heat ? { heat: match.heat } : {}),
        ...(match.correctedAfterPlay ? { standsAsPlayed: true } : {}),
      };
    }),
  };
}

export interface ResolvedDivision {
  readonly division: LiveDivision;
  readonly resolved: ResolvedCompetition;
  readonly byLogical: ReadonlyMap<string, LiveMatch>;
  readonly resolvedOf: ReadonlyMap<string, ResolvedMatch>;
  readonly teams: ReadonlyMap<string, LiveTeam>;
}

export function resolveDivision(division: LiveDivision): ResolvedDivision {
  const resolved = resolveCompetition(competitionInput(division));
  const byLogical = new Map(
    division.matches.map((match) => [match.logicalId, match]),
  );
  const resolvedByLogical = new Map(
    resolved.matches.map((match) => [match.id, match]),
  );
  return {
    division,
    resolved,
    byLogical,
    resolvedOf: new Map(
      division.matches.flatMap((match) => {
        const state = resolvedByLogical.get(match.logicalId);
        return state ? [[match.id, state] as const] : [];
      }),
    ),
    teams: new Map(division.teams.map((team) => [team.id, team])),
  };
}

// --- Names ----------------------------------------------------------------

function firstName(person: LivePerson): string {
  return (person.givenName ?? person.displayName.split(/\s+/)[0] ?? "").trim();
}
function lastName(person: LivePerson): string {
  if (person.familyName) return person.familyName.trim();
  const words = person.displayName.trim().split(/\s+/);
  return words.length > 1 ? (words.at(-1) ?? "") : "";
}

/** A junior is first name and last initial outside the club's own staff. */
export function personName(person: LivePerson, audience: LiveAudience): string {
  if (audience === "staff" || !person.isMinor) return person.displayName;
  const last = lastName(person);
  return `${firstName(person)}${last ? ` ${last[0]!.toUpperCase()}.` : ""}`.trim();
}

function teamRef(
  event: LiveEvent,
  team: LiveTeam,
  audience: LiveAudience,
): LiveTeamRef {
  const members = team.memberIds
    .map((personId) => event.people[personId])
    .filter((person): person is LivePerson => Boolean(person));
  // A team with a junior on it is named from the short names.
  const name =
    audience !== "staff" &&
    members.length === team.memberIds.length &&
    members.some((person) => person.isMinor)
      ? members.map((person) => personName(person, "public")).join(" / ")
      : team.name;
  return { id: team.id, name, seed: team.seed };
}

/** A team as this audience may read it (a junior team by its short names). */
export const teamRefOf = teamRef;

/** Where the event stands: used by every reader that names the event. */
export function eventPhase(
  event: LiveEvent,
): "upcoming" | "live" | "finished" | "confirmed" {
  if (event.resultsConfirmedAt) return "confirmed";
  if (event.finishedAt || event.session.status === "completed")
    return "finished";
  return event.session.status === "live" ||
    event.session.status === "weather-hold"
    ? "live"
    : "upcoming";
}

/**
 * The scorekeeper as this audience may see them. A junior is "First L.";
 * a person hidden from event search is never named: capacity only.
 */
export function scorekeeperRef(
  event: LiveEvent,
  scorekeeper: LiveScorekeeper,
  audience: LiveAudience,
): LiveMatchCard["scorekeeper"] & object {
  const person = event.people[scorekeeper.personId];
  const named = person && (audience === "staff" || !person.hidden);
  return {
    ...(named ? { displayName: personName(person, audience) } : {}),
    capacity: scorekeeper.capacity,
    ...(audience === "staff"
      ? {
          surface: scorekeeper.surface,
          claimedAt: scorekeeper.claimedAt,
          lastSeenAt: scorekeeper.lastSeenAt,
        }
      : {}),
  };
}

const ORDINALS = ["1st", "2nd", "3rd"];
export function ordinal(value: number): string {
  return ORDINALS[value - 1] ?? `${value}th`;
}

/** "Final", "Semi-final 2", "Pool A · round 2", "Contenders round 3 · match 1". */
export function matchLabel(rd: ResolvedDivision, match: LiveMatch): string {
  const hasFinalStage = rd.division.matches.some(
    (candidate) => candidate.bracket === "final",
  );
  // In double elimination the winners' side also ends in a "Championship"
  // by the draw's own label: only the last match of all keeps that name.
  if (match.label && !(match.bracket === "winners" && hasFinalStage))
    return match.label;
  const state = rd.resolvedOf.get(match.id);
  if (match.bracket === "pool") {
    return state?.pool && state.pool !== "all"
      ? `Pool ${state.pool} · round ${match.round}`
      : `Round ${match.round} · match ${match.position}`;
  }
  if (match.bracket === "winners") {
    const rounds = Math.max(
      ...rd.division.matches
        .filter((candidate) => candidate.bracket === "winners")
        .map((candidate) => candidate.round),
    );
    const fromEnd = rounds - match.round;
    if (fromEnd === 0) return hasFinalStage ? "Winners' final" : "Final";
    if (fromEnd === 1) return `Semi-final ${match.position}`;
    if (fromEnd === 2) return `Quarter-final ${match.position}`;
    return `Round ${match.round} · match ${match.position}`;
  }
  if (match.bracket === "losers") {
    return `Contenders round ${match.round} · match ${match.position}`;
  }
  if (match.bracket === "consolation") return "Consolation";
  return "Final";
}

function awaitingWords(
  rd: ResolvedDivision,
  source: CompetitionSource,
): string {
  switch (source.kind) {
    case "winner":
    case "loser": {
      const from = rd.byLogical.get(source.matchId);
      const label = from ? matchLabel(rd, from) : "an earlier match";
      return `${source.kind === "winner" ? "Winner" : "Loser"} of ${label}`;
    }
    case "pool-rank":
      return `${ordinal(source.rank)} in Pool ${source.pool}`;
    default:
      return "To be decided";
  }
}

// --- Match cards ----------------------------------------------------------

interface CardContext {
  readonly event: LiveEvent;
  readonly audience: LiveAudience;
  readonly courtById: ReadonlyMap<string, { id: string; name: string }>;
  readonly callOf: ReadonlyMap<string, LiveCourtCall>;
  readonly changesOf: ReadonlyMap<string, readonly LiveScheduleChange[]>;
  readonly showCourts: boolean;
}

export function cardContext(
  event: LiveEvent,
  audience: LiveAudience,
): CardContext {
  const changesOf = new Map<string, LiveScheduleChange[]>();
  for (const change of event.changes) {
    const list = changesOf.get(change.matchId) ?? [];
    list.push(change);
    changesOf.set(change.matchId, list);
  }
  return {
    event,
    audience,
    courtById: new Map(event.courts.map((court) => [court.id, court])),
    callOf: new Map(event.calls.map((call) => [call.matchId, call])),
    changesOf,
    showCourts: audience !== "public" || spectatorsSeeCourts(event),
  };
}

/** Whether signed-out visitors see courts: the club's choice, else the default. */
export function spectatorsSeeCourts(event: LiveEvent): boolean {
  return event.spectatorsSeeCourts ?? LIVE_POLICY.spectatorsSeeCourts;
}

function cardState(
  match: LiveMatch,
  state: ResolvedMatch | undefined,
  called: boolean,
): LiveMatchCard["state"] {
  const status = state?.status ?? "waiting";
  if (status === "decided") return "decided";
  if (status === "cancelled") return "cancelled";
  if (status === "not-needed") return "not-needed";
  if (status === "walkover" || status === "empty") return "walkover";
  if (status === "live") {
    if (match.status === "pending-verification") return "result-pending";
    if (match.status === "disputed") return "disputed";
    if (match.status === "not-finished") return "stopped";
    return "live";
  }
  if (status === "ready") return called ? "called" : "ready";
  return "waiting";
}

export function matchCard(
  context: CardContext,
  rd: ResolvedDivision,
  match: LiveMatch,
): LiveMatchCard {
  const { event, audience } = context;
  const state = rd.resolvedOf.get(match.id);
  const call = context.callOf.get(match.id);
  const called = Boolean(
    call && match.courtId && call.courtId === match.courtId,
  );
  const side = (
    slot: ResolvedMatch["slotA"] | undefined,
    written: string | undefined,
  ) => {
    const teamId = slot?.kind === "team" ? slot.teamId : written;
    const team = teamId ? rd.teams.get(teamId) : undefined;
    if (team) return { team: teamRef(event, team, audience) };
    if (slot?.kind === "pending")
      return { awaiting: awaitingWords(rd, slot.source) };
    return {};
  };
  const result = standingResult(match);
  const sets = match.official ? match.official.sets : (match.scoredSets ?? []);
  const kind = cardState(match, state, called);
  const showScore = sets.length > 0 || Boolean(result);
  const court =
    context.showCourts && match.courtId
      ? context.courtById.get(match.courtId)
      : undefined;
  const changes = context.changesOf.get(match.id) ?? [];
  const delayed = changes
    .filter((change) => change.kind === "delay")
    .reduce((total, change) => total + (change.delayMinutes ?? 0), 0);
  const courtChange = changes.find((change) => change.kind === "court");
  // The officiating team may come from another division of the event.
  const officiating = match.officiatingTeamId
    ? event.divisions
        .flatMap((division) => division.teams)
        .find((team) => team.id === match.officiatingTeamId)
    : undefined;
  return {
    id: match.id,
    divisionId: rd.division.id,
    divisionName: rd.division.name,
    label: matchLabel(rd, match),
    bracket: match.bracket,
    round: match.round,
    position: match.position,
    ...(state?.pool && state.pool !== "all" ? { pool: state.pool } : {}),
    state: kind,
    sideA: match.heat ? {} : side(state?.slotA, match.teamAId),
    sideB: match.heat ? {} : side(state?.slotB, match.teamBId),
    ...(match.heat
      ? {
          heat: {
            teams: match.heat.participantTeamIds.flatMap((teamId) => {
              const team = rd.teams.get(teamId);
              return team ? [teamRef(event, team, audience)] : [];
            }),
            advanceCount: Math.max(1, match.heat.advanceCount),
          },
        }
      : {}),
    ...(court ? { court: { id: court.id, name: court.name } } : {}),
    ...(match.scheduledAt ? { scheduledAt: match.scheduledAt } : {}),
    ...(match.startedAt ? { startedAt: match.startedAt } : {}),
    ...(match.completedAt ? { completedAt: match.completedAt } : {}),
    ...(showScore
      ? {
          score: {
            sets: sets.map(([a, b]) => [a, b] as [number, number]),
            ...(result ? { winnerTeamId: result.winnerTeamId } : {}),
            ...(result?.forfeitBy ? { forfeit: true } : {}),
            ...(result && match.status === "pending-verification"
              ? { provisional: true }
              : {}),
          },
        }
      : {}),
    ...(match.points && kind === "live"
      ? {
          points: {
            ...match.points,
            setsWon: [match.points.setsWon[0], match.points.setsWon[1]] as [
              number,
              number,
            ],
          },
        }
      : {}),
    ...(match.scorekeeper && (kind === "live" || kind === "stopped")
      ? { scorekeeper: scorekeeperRef(event, match.scorekeeper, audience) }
      : {}),
    ...(audience === "staff" && match.scoringLockedToStaff
      ? { scoringLockedToStaff: true }
      : {}),
    ...(audience === "staff" && officiating
      ? { officiatingTeam: teamRef(event, officiating, audience) }
      : {}),
    ...(match.activity ? { activity: match.activity } : {}),
    ...(match.correctedAt
      ? {
          corrected: {
            at: match.correctedAt,
            afterPlay: match.correctedAfterPlay === true,
          },
        }
      : {}),
    ...(match.streamCount ? { streams: match.streamCount } : {}),
    ...(called && kind === "called" && call ? { calledAt: call.calledAt } : {}),
    ...(delayed > 0 ? { delayedMinutes: delayed } : {}),
    ...(courtChange && context.showCourts
      ? {
          courtChange: {
            ...(courtChange.fromCourtId &&
            context.courtById.get(courtChange.fromCourtId)
              ? { from: context.courtById.get(courtChange.fromCourtId)! }
              : {}),
            ...(courtChange.toCourtId &&
            context.courtById.get(courtChange.toCourtId)
              ? { to: context.courtById.get(courtChange.toCourtId)! }
              : {}),
            at: courtChange.at,
          },
        }
      : {}),
  };
}

// --- Paths ----------------------------------------------------------------

function feeds(
  rd: ResolvedDivision,
  source: CompetitionSource,
  fromLogicalId: string,
  depth = 0,
): boolean {
  if (source.kind !== "winner" && source.kind !== "loser") return false;
  if (source.matchId === fromLogicalId) return true;
  if (depth > 8 || source.kind === "loser") return false;
  const through = rd.byLogical.get(source.matchId);
  return through
    ? feeds(rd, through.sideA, fromLogicalId, depth + 1) ||
        feeds(rd, through.sideB, fromLogicalId, depth + 1)
    : false;
}

function baseOutcome(
  context: CardContext,
  rd: ResolvedDivision,
  outcome: PathOutcome,
  from: { readonly logicalId?: string; readonly teamId: string },
  poolRank?: { readonly pool: string; readonly rank: number },
): LiveBaseOutcome {
  if (outcome.kind !== "match") return outcome;
  const target = rd.byLogical.get(outcome.matchId);
  if (!target) return { kind: "advances" };
  const state = rd.resolvedOf.get(target.id);
  const court =
    context.showCourts && target.courtId
      ? context.courtById.get(target.courtId)
      : undefined;
  // The side across the net: not the one this team would arrive on.
  const mine = (
    source: CompetitionSource,
    slot: ResolvedMatch["slotA"] | undefined,
  ) =>
    (slot?.kind === "team" && slot.teamId === from.teamId) ||
    (from.logicalId !== undefined && feeds(rd, source, from.logicalId)) ||
    (poolRank !== undefined &&
      source.kind === "pool-rank" &&
      source.pool === poolRank.pool &&
      source.rank === poolRank.rank);
  const other = target.heat
    ? undefined
    : mine(target.sideA, state?.slotA)
      ? state?.slotB
      : mine(target.sideB, state?.slotB)
        ? state?.slotA
        : undefined;
  const opponentTeam =
    other?.kind === "team" ? rd.teams.get(other.teamId) : undefined;
  const opponent = opponentTeam
    ? { team: teamRef(context.event, opponentTeam, context.audience) }
    : other?.kind === "pending"
      ? { awaiting: awaitingWords(rd, other.source) }
      : undefined;
  return {
    kind: "match",
    byes: outcome.byes,
    match: {
      id: target.id,
      label: matchLabel(rd, target),
      ...(court ? { court: { id: court.id, name: court.name } } : {}),
      ...(target.scheduledAt ? { scheduledAt: target.scheduledAt } : {}),
      ...(opponent ? { opponent } : {}),
    },
  };
}

function outcome(
  context: CardContext,
  rd: ResolvedDivision,
  value: PathOutcome,
  from: { readonly logicalId?: string; readonly teamId: string },
  poolRank?: { readonly pool: string; readonly rank: number },
): LiveOutcome {
  const base = baseOutcome(context, rd, value, from, poolRank);
  const next =
    value.kind === "match" ? rd.resolved.branches[value.matchId] : undefined;
  return {
    outcome: base,
    ...(next
      ? {
          then: {
            ifWin: baseOutcome(context, rd, next.ifWin, {
              logicalId: next.matchId,
              teamId: from.teamId,
            }),
            ifLose: baseOutcome(context, rd, next.ifLose, {
              logicalId: next.matchId,
              teamId: from.teamId,
            }),
          },
        }
      : {}),
  };
}

export function teamPath(
  context: CardContext,
  rd: ResolvedDivision,
  teamId: string,
): LivePath | undefined {
  const path = rd.resolved.paths[teamId];
  if (!path) return undefined;
  const idOf = (logicalId: string) => rd.byLogical.get(logicalId)?.id;
  const nextId = path.next ? idOf(path.next.matchId) : undefined;
  const heatId = path.heat ? idOf(path.heat.matchId) : undefined;
  return {
    teamId,
    status: path.status,
    ...(path.place !== undefined ? { place: path.place } : {}),
    ...(path.placeTied !== undefined ? { placeTied: path.placeTied } : {}),
    ...(path.next && nextId
      ? {
          next: {
            matchId: nextId,
            ifWin: outcome(context, rd, path.next.ifWin, {
              logicalId: path.next.matchId,
              teamId,
            }),
            ifLose: outcome(context, rd, path.next.ifLose, {
              logicalId: path.next.matchId,
              teamId,
            }),
          },
        }
      : {}),
    ...(path.heat && heatId
      ? {
          heat: {
            matchId: heatId,
            advanceCount: Math.max(1, path.heat.advanceCount),
            field: Math.max(1, path.heat.field),
            ifAdvance: outcome(context, rd, path.heat.ifAdvance, { teamId }),
            ifNot: outcome(context, rd, path.heat.ifNot, { teamId }),
          },
        }
      : {}),
    ...(path.pool
      ? {
          pool: {
            key: path.pool.key,
            rank: path.pool.rank,
            bestRank: path.pool.bestRank,
            worstRank: path.pool.worstRank,
            standing: path.pool.standing,
            complete: path.pool.complete,
            advanceCount: rd.division.advancePerPool,
            remainingMatches: path.pool.remainingMatchIds.length,
            byRank: path.pool.byRank.map((entry) => ({
              rank: entry.rank,
              outcome: outcome(
                context,
                rd,
                entry.outcome,
                { teamId },
                { pool: path.pool!.key, rank: entry.rank },
              ),
            })),
          },
        }
      : {}),
  };
}

// --- A team's and a person's day -------------------------------------------

function teamsOfMatch(match: LiveMatch, state?: ResolvedMatch): string[] {
  if (match.heat) return [...match.heat.participantTeamIds];
  return [
    state?.slotA.kind === "team" ? state.slotA.teamId : match.teamAId,
    state?.slotB.kind === "team" ? state.slotB.teamId : match.teamBId,
  ].filter((teamId): teamId is string => Boolean(teamId));
}

const NEXT_RANK: Readonly<Record<LiveMatchCard["state"], number>> = {
  live: 0,
  called: 1,
  ready: 2,
  waiting: 3,
  stopped: 4,
  "result-pending": 5,
  disputed: 5,
  decided: 9,
  walkover: 9,
  "not-needed": 9,
  cancelled: 9,
};

function playingOrder(left: LiveMatchCard, right: LiveMatchCard): number {
  const time = (card: LiveMatchCard) =>
    Date.parse(card.completedAt ?? card.startedAt ?? card.scheduledAt ?? "") ||
    Number.MAX_SAFE_INTEGER;
  return (
    Number(NEXT_RANK[left.state] < 9) - Number(NEXT_RANK[right.state] < 9) ||
    time(left) - time(right) ||
    Number(left.bracket !== "pool") - Number(right.bracket !== "pool") ||
    left.round - right.round ||
    left.position - right.position
  );
}

/** The match a team should be looking at now. */
function nextOf(cards: readonly LiveMatchCard[]): LiveMatchCard | undefined {
  return [...cards]
    .filter((card) => NEXT_RANK[card.state] < 4)
    .sort(
      (left, right) =>
        NEXT_RANK[left.state] - NEXT_RANK[right.state] ||
        playingOrder(left, right),
    )[0];
}

export function teamMatches(
  context: CardContext,
  rd: ResolvedDivision,
  teamIds: ReadonlySet<string>,
): LiveMatchCard[] {
  return rd.division.matches
    .filter((match) => {
      const state = rd.resolvedOf.get(match.id);
      if (state?.status === "empty" || state?.status === "walkover")
        return false;
      return teamsOfMatch(match, state).some((teamId) => teamIds.has(teamId));
    })
    .map((match) => matchCard(context, rd, match))
    .sort(playingOrder);
}

export interface DayEntry {
  readonly division: { id: string; name: string; format: string };
  readonly team?: LiveTeamRef;
  readonly matches: LiveMatchCard[];
  readonly next?: LiveMatchCard;
  readonly path?: LivePath;
}

function entryFor(
  context: CardContext,
  rd: ResolvedDivision,
  teamIds: readonly string[],
): DayEntry {
  const matches = teamMatches(context, rd, new Set(teamIds));
  const next = nextOf(matches);
  const only = teamIds.length === 1 ? rd.teams.get(teamIds[0]!) : undefined;
  const path = only ? teamPath(context, rd, only.id) : undefined;
  return {
    division: {
      id: rd.division.id,
      name: rd.division.name,
      format: rd.division.format,
    },
    ...(only ? { team: teamRef(context.event, only, context.audience) } : {}),
    matches,
    ...(next ? { next } : {}),
    ...(path ? { path } : {}),
  };
}

export function resolveEvent(event: LiveEvent): readonly ResolvedDivision[] {
  return event.divisions.map(resolveDivision);
}

/** A person's day: every division they are entered in. */
export function personDay(
  event: LiveEvent,
  resolved: readonly ResolvedDivision[],
  personId: string,
  audience: LiveAudience,
): { entries: DayEntry[]; next?: LiveMatchCard } {
  const context = cardContext(event, audience);
  const entries = resolved.flatMap((rd) => {
    const teamIds = rd.division.teams
      .filter((team) => team.memberIds.includes(personId))
      .map((team) => team.id);
    return teamIds.length ? [entryFor(context, rd, teamIds)] : [];
  });
  const next = nextOf(
    entries.flatMap((entry) => (entry.next ? [entry.next] : [])),
  );
  return { entries, ...(next ? { next } : {}) };
}

export function teamDay(
  event: LiveEvent,
  resolved: readonly ResolvedDivision[],
  teamId: string,
  audience: LiveAudience,
): { entries: DayEntry[]; next?: LiveMatchCard; name?: string } {
  const context = cardContext(event, audience);
  const rd = resolved.find((candidate) => candidate.teams.has(teamId));
  if (!rd) return { entries: [] };
  const entry = entryFor(context, rd, [teamId]);
  return {
    entries: [entry],
    ...(entry.next ? { next: entry.next } : {}),
    ...(entry.team ? { name: entry.team.name } : {}),
  };
}

// --- Search ---------------------------------------------------------------

/** Opaque inside one event: a team and a position on it, never a person id. */
export function playerKeyOf(team: LiveTeam, personId: string): string {
  return `${team.id}.${[...team.memberIds].sort().indexOf(personId)}`;
}

export function personOfPlayerKey(
  event: LiveEvent,
  playerKey: string,
): { team: LiveTeam; division: LiveDivision; person: LivePerson } | undefined {
  const [teamId, index] = playerKey.split(".");
  const position = Number(index);
  if (!teamId || !Number.isInteger(position) || position < 0) return undefined;
  for (const division of event.divisions) {
    const team = division.teams.find((candidate) => candidate.id === teamId);
    if (!team) continue;
    const personId = [...team.memberIds].sort()[position];
    const person = personId ? event.people[personId] : undefined;
    return person ? { team, division, person } : undefined;
  }
  return undefined;
}

export interface PlayerStatus {
  readonly kind: "live" | "called" | "next" | "waiting" | "done" | "none";
  readonly court?: { id: string; name: string };
  readonly scheduledAt?: string;
  readonly matchLabel?: string;
  readonly place?: number;
}

function statusOf(entry: DayEntry): { status: PlayerStatus; matchId?: string } {
  const next = entry.next;
  if (next) {
    const kind =
      next.state === "live"
        ? "live"
        : next.state === "called"
          ? "called"
          : next.state === "ready"
            ? "next"
            : "waiting";
    return {
      matchId: next.id,
      status: {
        kind,
        ...(next.court ? { court: next.court } : {}),
        ...(next.scheduledAt ? { scheduledAt: next.scheduledAt } : {}),
        matchLabel: next.label,
      },
    };
  }
  const path = entry.path;
  if (
    path &&
    (path.status === "eliminated" ||
      path.status === "finished" ||
      path.status === "champion")
  ) {
    return {
      status: {
        kind: "done",
        ...(path.place !== undefined ? { place: path.place } : {}),
      },
    };
  }
  return { status: { kind: entry.matches.length ? "waiting" : "none" } };
}

export interface PlayerHit {
  readonly kind: "player" | "team";
  readonly personId?: string;
  readonly playerKey?: string;
  readonly name: string;
  readonly junior: boolean;
  readonly avatarUrl?: string;
  readonly team: LiveTeamRef;
  readonly division: { id: string; name: string };
  readonly status: PlayerStatus;
  readonly matchId?: string;
}

const STATUS_ORDER: Readonly<Record<PlayerStatus["kind"], number>> = {
  live: 0,
  called: 1,
  next: 2,
  waiting: 3,
  none: 4,
  done: 5,
};

/**
 * Prefix search on a first name, a last name or a team name.
 * Public: a junior is found by first name or team only (a last-name prefix
 * would confirm a surname letter by letter), and a hidden person only
 * through their team. Staff find everyone, by any of the three.
 */
export function searchPlayers(
  event: LiveEvent,
  resolved: readonly ResolvedDivision[],
  query: string,
  audience: LiveAudience,
): PlayerHit[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < LIVE_POLICY.searchMinimumLetters) return [];
  const context = cardContext(event, audience);
  const starts = (value: string | undefined) =>
    Boolean(value && value.toLowerCase().startsWith(needle));
  const hits: PlayerHit[] = [];
  for (const rd of resolved) {
    // In a partner rotation a player is on several pairs: listed once.
    const seenPeople = new Set<string>();
    for (const team of rd.division.teams) {
      const ref = teamRef(event, team, audience);
      const entry = entryFor(context, rd, [team.id]);
      const { status, matchId } = statusOf(entry);
      const division = { id: rd.division.id, name: rd.division.name };
      const teamMatch =
        starts(ref.name) ||
        ref.name
          .split(/[\s/&+,-]+/)
          .some((word) => word.length > 1 && starts(word));
      let playerHit = false;
      for (const personId of team.memberIds) {
        const person = event.people[personId];
        if (!person || seenPeople.has(personId)) continue;
        const publicView = audience !== "staff";
        if (publicView && person.hidden) continue;
        const byName =
          starts(firstName(person)) ||
          ((!publicView || !person.isMinor) &&
            (starts(lastName(person)) || starts(person.displayName)));
        if (!byName) continue;
        seenPeople.add(personId);
        playerHit = true;
        hits.push({
          kind: "player",
          personId,
          playerKey: playerKeyOf(team, personId),
          name: personName(person, audience),
          junior: person.isMinor,
          ...(person.avatarUrl && !(publicView && person.isMinor)
            ? { avatarUrl: person.avatarUrl }
            : {}),
          team: ref,
          division,
          status,
          ...(matchId ? { matchId } : {}),
        });
      }
      if (teamMatch && !playerHit) {
        hits.push({
          kind: "team",
          name: ref.name,
          junior: false,
          team: ref,
          division,
          status,
          ...(matchId ? { matchId } : {}),
        });
      }
    }
  }
  return hits
    .sort(
      (left, right) =>
        STATUS_ORDER[left.status.kind] - STATUS_ORDER[right.status.kind] ||
        left.name.localeCompare(right.name),
    )
    .slice(0, LIVE_POLICY.searchLimit);
}

// --- Courts, queue, desk ---------------------------------------------------

export interface DeskIndex {
  readonly matches: DeskMatch[];
  readonly cardOf: ReadonlyMap<string, LiveMatchCard>;
  readonly divisionOf: ReadonlyMap<string, ResolvedDivision>;
}

/** Every match of the event in the shape the queue and proposals read. */
export function deskIndex(
  event: LiveEvent,
  resolved: readonly ResolvedDivision[],
  audience: LiveAudience,
): DeskIndex {
  const context = cardContext(event, audience);
  const matches: DeskMatch[] = [];
  const cardOf = new Map<string, LiveMatchCard>();
  const divisionOf = new Map<string, ResolvedDivision>();
  let order = 0;
  for (const rd of resolved) {
    const sorted = [...rd.division.matches].sort(
      (left, right) =>
        Number(left.bracket === "final") - Number(right.bracket === "final") ||
        Number(left.bracket !== "pool") - Number(right.bracket !== "pool") ||
        left.round - right.round ||
        left.position - right.position,
    );
    for (const match of sorted) {
      const state = rd.resolvedOf.get(match.id);
      if (state?.status === "empty") continue;
      const card = matchCard(context, rd, match);
      cardOf.set(match.id, card);
      divisionOf.set(match.id, rd);
      order += 1;
      const delay = (context.changesOf.get(match.id) ?? []).find(
        (change) => change.kind === "delay",
      );
      const deskState: DeskMatch["state"] =
        card.state === "live" || card.state === "called"
          ? "on-court"
          : card.state === "ready"
            ? "ready"
            : card.state === "waiting"
              ? "waiting"
              : card.state === "cancelled"
                ? "cancelled"
                : "decided";
      matches.push({
        id: match.id,
        teamIds: teamsOfMatch(match, state),
        state: deskState,
        ...(match.courtId ? { courtId: match.courtId } : {}),
        ...(match.scheduledAt ? { scheduledAt: match.scheduledAt } : {}),
        order,
        ...(delay?.toScheduledAt ? { heldUntil: delay.toScheduledAt } : {}),
      });
    }
  }
  return { matches, cardOf, divisionOf };
}

export function courtsNow(
  event: LiveEvent,
  index: DeskIndex,
): {
  court: { id: string; name: string };
  now?: LiveMatchCard;
  next?: LiveMatchCard;
  later: number;
}[] {
  return event.courts.map((court) => {
    const here = index.matches
      .filter((match) => match.courtId === court.id)
      .sort(
        (left, right) =>
          (Date.parse(left.scheduledAt ?? "") || Number.MAX_SAFE_INTEGER) -
            (Date.parse(right.scheduledAt ?? "") || Number.MAX_SAFE_INTEGER) ||
          left.order - right.order,
      );
    const now = here.find((match) => match.state === "on-court");
    const upcoming = here.filter(
      (match) => match.state === "ready" || match.state === "waiting",
    );
    const next = upcoming[0];
    return {
      court: { id: court.id, name: court.name },
      ...(now ? { now: index.cardOf.get(now.id)! } : {}),
      ...(next ? { next: index.cardOf.get(next.id)! } : {}),
      later: Math.max(0, upcoming.length - 1),
    };
  });
}

export interface DeskViewer {
  readonly personId: string;
  readonly scope: "all" | "assigned";
  readonly can: LiveDesk["can"];
}

export function buildDesk(
  event: LiveEvent,
  resolved: readonly ResolvedDivision[],
  viewer: DeskViewer,
  version: string,
  now: string,
): LiveDesk {
  const index = deskIndex(event, resolved, "staff");
  const allCourts = courtsNow(event, index);
  const eventRef = {
    id: event.session.id,
    slug: event.session.slug,
    title: event.session.title,
    status: event.session.status,
    timezone: event.session.timezone,
    phase: eventPhase(event),
    courtsShown: spectatorsSeeCourts(event),
    ...(event.schedulePublishedAt
      ? { schedulePublishedAt: event.schedulePublishedAt }
      : {}),
  };
  const countable = index.matches.filter(
    (match) => index.cardOf.get(match.id)!.state !== "walkover",
  );
  const counts = (matches: readonly DeskMatch[], courts: typeof allCourts) => ({
    matches: matches.length,
    decided: matches.filter((match) => match.state === "decided").length,
    live: matches.filter((match) => match.state === "on-court").length,
    ready: matches.filter((match) => match.state === "ready").length,
    waiting: matches.filter((match) => match.state === "waiting").length,
    courtsInUse: courts.filter((court) => court.now).length,
    courtsFree: courts.filter((court) => !court.now).length,
  });
  if (viewer.scope === "assigned") {
    // A scorer: only the courts of the matches assigned to them.
    const mine = new Set(
      event.divisions.flatMap((division) =>
        division.matches
          .filter(
            (match) => match.assignedScorekeeperPersonId === viewer.personId,
          )
          .map((match) => match.id),
      ),
    );
    const myCourts = new Set(
      index.matches
        .filter((match) => mine.has(match.id) && match.courtId)
        .map((match) => match.courtId as string),
    );
    const only = (card: LiveMatchCard | undefined) =>
      card && mine.has(card.id) ? card : undefined;
    const courts = allCourts
      .filter((entry) => myCourts.has(entry.court.id))
      .map((entry) => {
        const nowCard = only(entry.now);
        const nextCard = only(entry.next);
        return {
          court: entry.court,
          ...(nowCard ? { now: nowCard } : {}),
          ...(nextCard ? { next: nextCard } : {}),
          later: 0,
        };
      });
    return {
      event: eventRef,
      version,
      scope: "assigned",
      can: viewer.can,
      autoAssignCourts: false,
      courts,
      queue: [],
      proposals: [],
      delays: [],
      needsDecision: [],
      calls: [],
      counts: counts(
        countable.filter((match) => mine.has(match.id)),
        courts,
      ),
    };
  }
  const queue = deriveOnDeckQueue({ matches: index.matches, now });
  const proposals = proposeCourtAssignments({
    matches: index.matches,
    courtIds: event.courts.map((court) => court.id),
    now,
  });
  const delays = event.changes
    .filter((change) => change.kind === "delay" && change.delayMinutes)
    .flatMap((change) => {
      const card = index.cardOf.get(change.matchId);
      return card && (card.state === "ready" || card.state === "waiting")
        ? [
            {
              match: card,
              minutes: change.delayMinutes!,
              reason: change.reason,
              at: change.at,
            },
          ]
        : [];
    });
  return {
    event: eventRef,
    version,
    scope: "all",
    can: viewer.can,
    autoAssignCourts: event.autoAssignCourts,
    courts: allCourts,
    queue: queue.map((entry) => ({
      position: entry.position,
      match: index.cardOf.get(entry.matchId)!,
      free: entry.free,
      ...(entry.waitingOn ? { waitingOn: entry.waitingOn } : {}),
    })),
    proposals: proposals.map((proposal) => ({ ...proposal })),
    delays,
    needsDecision: [...index.cardOf.values()].filter(
      (card) =>
        card.state === "result-pending" ||
        card.state === "disputed" ||
        card.state === "stopped",
    ),
    calls: event.calls.flatMap((call) => {
      const card = index.cardOf.get(call.matchId);
      return card && (card.state === "called" || card.state === "live")
        ? [
            {
              id: call.id,
              matchId: call.matchId,
              calledAt: call.calledAt,
              called: call.recipients.length,
              opened: call.recipients.filter((entry) => entry.openedAt).length,
            },
          ]
        : [];
    }),
    counts: counts(countable, allCourts),
  };
}

// --- The public snapshot ---------------------------------------------------

export function buildSnapshot(
  event: LiveEvent,
  resolved: readonly ResolvedDivision[],
  audience: LiveAudience,
) {
  const context = cardContext(event, audience);
  const index = deskIndex(event, resolved, audience);
  return {
    event: {
      id: event.session.id,
      slug: event.session.slug,
      title: event.session.title,
      status: event.session.status,
      timezone: event.session.timezone,
      phase: eventPhase(event),
      // False only for a signed-out visitor at an event whose club shows
      // courts to players alone: the page says so instead of an empty map.
      courtsShown: context.showCourts,
      ...(event.schedulePublishedAt
        ? { schedulePublishedAt: event.schedulePublishedAt }
        : {}),
      // The venue's public layout orders the court map; only when
      // spectators see courts at all.
      ...(context.showCourts && event.session.venueId
        ? { venueId: event.session.venueId }
        : {}),
    },
    courts: context.showCourts
      ? courtsNow(event, index).map((entry) => ({
          court: entry.court,
          ...(entry.now ? { now: entry.now } : {}),
          ...(entry.next ? { next: entry.next } : {}),
        }))
      : [],
    divisions: resolved.map((rd) => ({
      id: rd.division.id,
      name: rd.division.name,
      format: rd.division.format,
      pools: rd.resolved.pools
        .filter(
          (pool) => pool.key !== "all" || rd.division.format === "round-robin",
        )
        .map((pool) => ({
          key: pool.key,
          complete: pool.complete,
          played: pool.played,
          total: pool.total,
          advanceCount: pool.advanceCount,
          rows: pool.standings.flatMap((row) => {
            const team = rd.teams.get(row.teamId);
            return team
              ? [
                  {
                    team: teamRef(event, team, audience),
                    rank: row.rank,
                    played: row.played,
                    wins: row.wins,
                    losses: row.losses,
                    setsFor: row.setsFor,
                    setsAgainst: row.setsAgainst,
                    pointsFor: row.pointsFor,
                    pointsAgainst: row.pointsAgainst,
                    standing: pool.outlook[row.teamId]?.standing ?? "open",
                  },
                ]
              : [];
          }),
        })),
      matches: rd.division.matches
        .filter((match) => rd.resolvedOf.get(match.id)?.status !== "empty")
        .map((match) => matchCard(context, rd, match)),
      ...(rd.resolved.championTeamId
        ? { championTeamId: rd.resolved.championTeamId }
        : {}),
    })),
  };
}

/** The people a notice about a match goes to: both teams' players. */
export function playersOfMatch(
  rd: ResolvedDivision,
  match: LiveMatch,
): { personId: string; teamId: string }[] {
  const state = rd.resolvedOf.get(match.id);
  return teamsOfMatch(match, state).flatMap((teamId) =>
    (rd.teams.get(teamId)?.memberIds ?? []).map((personId) => ({
      personId,
      teamId,
    })),
  );
}
