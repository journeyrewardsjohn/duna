import type { PublicPlayerPerformance } from "@duna/api";
import { setLine } from "./format";

export type PerformanceEvent = PublicPlayerPerformance["history"][number];
export type ParticipantProfile =
  PublicPlayerPerformance["participantProfiles"][number];
type Participant = PerformanceEvent["participants"][number];
export type MatchResult = "win" | "loss" | "unknown";

/** Which side the player was on, if they are in the match. */
export function sideOf(
  event: PerformanceEvent,
  personId: string,
): "A" | "B" | undefined {
  return event.participants.find(
    (participant) => participant.personId === personId,
  )?.side;
}

/** Win or loss by sets won; unknown without sets or on a level count. */
export function matchResult(
  event: PerformanceEvent,
  personId: string,
): MatchResult {
  const side = sideOf(event, personId);
  if (!side || event.sets.length === 0) return "unknown";
  const won = setsWon(event);
  if (won.a === won.b) return "unknown";
  return (won.a > won.b ? "A" : "B") === side ? "win" : "loss";
}

export function setsWon(event: PerformanceEvent): {
  readonly a: number;
  readonly b: number;
} {
  return event.sets.reduce(
    (record, set) => ({
      a: record.a + (set.a > set.b ? 1 : 0),
      b: record.b + (set.b > set.a ? 1 : 0),
    }),
    { a: 0, b: 0 },
  );
}

/** The model's pre-match chance of winning (0.5 when it had none). */
export function predictedWinProbability(event: PerformanceEvent): number {
  return (
    event.walkForwardPrediction?.winProbability ??
    event.expectedWinProbability ??
    0.5
  );
}

export function teamName(
  participants: readonly Participant[],
  side: "A" | "B",
): string {
  return participants
    .filter((participant) => participant.side === side)
    .map((participant) => participant.name)
    .join(" / ");
}

/** The player's partners and the other side, as names. */
export function matchup(
  event: PerformanceEvent,
  personId: string,
): { readonly partners: string; readonly opponents: string } {
  const side = sideOf(event, personId) ?? "A";
  return {
    partners: teamName(
      event.participants.filter(
        (participant) => participant.personId !== personId,
      ),
      side,
    ),
    opponents: teamName(event.participants, side === "A" ? "B" : "A"),
  };
}

export function matchScore(event: PerformanceEvent): string {
  return setLine(event.sets);
}

export interface Partnership {
  readonly personId: string;
  readonly publicPath: string;
  readonly name: string;
  readonly avatarUrl?: string;
  readonly homeMarket?: string;
  readonly countryCode?: string;
  readonly dunaRating?: number;
  readonly matches: number;
  readonly wins: number;
  readonly losses: number;
  /** The player's rating change across their matches together. */
  readonly movement: number;
  readonly firstPlayedAt: string;
  readonly lastPlayedAt: string;
}

/**
 * Everyone the player has partnered with a public profile: shared matches,
 * the record together and the rating movement those matches made. Most
 * matches first, then the most recent.
 */
export function partnerships(
  results: readonly {
    readonly event: PerformanceEvent;
    readonly result: MatchResult;
  }[],
  personId: string,
  profiles: ReadonlyMap<string, ParticipantProfile>,
): Partnership[] {
  const byId = new Map<string, Partnership>();
  for (const { event, result } of results) {
    const side = sideOf(event, personId);
    if (!side) continue;
    for (const participant of event.participants) {
      if (
        participant.side !== side ||
        !participant.personId ||
        participant.personId === personId
      ) {
        continue;
      }
      const partner = profiles.get(participant.personId);
      if (!partner?.handle) continue;
      const existing = byId.get(partner.id);
      byId.set(partner.id, {
        personId: partner.id,
        publicPath: partner.publicPath,
        name: partner.displayName,
        avatarUrl: partner.avatarUrl,
        homeMarket: partner.homeMarket,
        countryCode: partner.countryCode,
        dunaRating: partner.dunaRating,
        matches: (existing?.matches ?? 0) + 1,
        wins: (existing?.wins ?? 0) + (result === "win" ? 1 : 0),
        losses: (existing?.losses ?? 0) + (result === "loss" ? 1 : 0),
        movement: (existing?.movement ?? 0) + event.delta,
        firstPlayedAt:
          !existing ||
          Date.parse(event.occurredAt) < Date.parse(existing.firstPlayedAt)
            ? event.occurredAt
            : existing.firstPlayedAt,
        lastPlayedAt:
          !existing ||
          Date.parse(event.occurredAt) > Date.parse(existing.lastPlayedAt)
            ? event.occurredAt
            : existing.lastPlayedAt,
      });
    }
  }
  return [...byId.values()].sort(
    (left, right) =>
      right.matches - left.matches ||
      Date.parse(right.lastPlayedAt) - Date.parse(left.lastPlayedAt),
  );
}

export function tourLabel(tour: string | undefined): string {
  if (tour === "avp") return "AVP";
  if (tour === "elite") return "Beach Pro Tour Elite16";
  if (tour === "challenger") return "Beach Pro Tour Challenge";
  if (tour === "futures") return "Beach Pro Tour Futures";
  return "Professional tour";
}

export function profileStateLabel(state: string | undefined): string {
  if (state === "unclaimed") return "Unclaimed profile";
  if (state === "claim-pending") return "Claim under review";
  return "Verified identity";
}

export function currency(value: number, code = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: code,
    maximumFractionDigits: 0,
  }).format(value / 100);
}

export type Played = {
  readonly event: PerformanceEvent;
  readonly result: MatchResult;
};

/**
 * What a player's verified record says, computed once for the page, its
 * editorial facts and its structured data.
 */
export function playerFacts(input: {
  readonly personId: string;
  readonly ratingDelta?: number;
  readonly performance?: PublicPlayerPerformance;
}) {
  const { personId, performance } = input;
  const history = performance?.history ?? [];
  const results: Played[] = history.map((event) => ({
    event,
    result: matchResult(event, personId),
  }));
  const wins = results.filter(({ result }) => result === "win").length;
  const losses = results.filter(({ result }) => result === "loss").length;
  const decided = wins + losses;
  const chronological = [...results].sort(
    (left, right) =>
      Date.parse(left.event.occurredAt) - Date.parse(right.event.occurredAt),
  );
  const recent = chronological.slice(-10).reverse();
  const earliest = chronological[0]?.event;
  const latest = chronological.at(-1)?.event;
  const upsetWins = results.filter(
    ({ event, result }) =>
      result === "win" && predictedWinProbability(event) < 0.5,
  );
  const profileById = new Map(
    (performance?.participantProfiles ?? []).map((profile) => [
      profile.id,
      profile,
    ]),
  );
  return {
    history,
    results,
    wins,
    losses,
    unknown: results.length - decided,
    winRate: decided > 0 ? (wins / decided) * 100 : 0,
    chronological,
    recent,
    recentWins: recent.filter(({ result }) => result === "win").length,
    earliest,
    latest,
    netRatingChange: latest
      ? latest.afterDisplay - (earliest?.beforeDisplay ?? latest.beforeDisplay)
      : (input.ratingDelta ?? 0),
    upsetWins,
    biggestWin: [...upsetWins].sort(
      (left, right) =>
        predictedWinProbability(left.event) -
        predictedWinProbability(right.event),
    )[0],
    toughestLoss: results
      .filter(({ result }) => result === "loss")
      .sort(
        (left, right) =>
          predictedWinProbability(right.event) -
          predictedWinProbability(left.event),
      )[0],
    profileById,
    partners: partnerships(results, personId, profileById),
  };
}

export type PlayerFacts = ReturnType<typeof playerFacts>;
