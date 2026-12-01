/**
 * The words and numbers of "Performance in depth" (M-TOUR). Pure: the same
 * arithmetic the old screen did inline (record, form, upsets, sets, partners,
 * rating movement, the chart's geometry), moved here so it can be tested and
 * so a missing figure is `undefined` and never a placeholder.
 */
import type {
  MobilePerformanceMatch,
  MobilePerformanceParticipantProfile,
} from "../../matches/performance-types";

export type RatedMatch = MobilePerformanceMatch;

/** Which recent matches the list shows. */
export type ResultRange = 12 | 30 | "all";
export const RESULT_RANGES: readonly ResultRange[] = [12, 30, "all"];

export function isWin(match: Pick<RatedMatch, "actualResult">): boolean {
  return match.actualResult >= 0.5;
}

/** The two sides of a match by name, from one player's point of view. */
export function matchSides(
  match: Pick<RatedMatch, "participants" | "matchTitle">,
  personId: string,
): { readonly own: string; readonly opponent: string } {
  const ownSide = match.participants.find(
    (participant) => participant.personId === personId,
  )?.side;
  const names = (side: "A" | "B") =>
    match.participants
      .filter((participant) => participant.side === side)
      .map((participant) => participant.name)
      .join(" / ");
  return {
    own: ownSide ? names(ownSide) : "Duna player",
    opponent: ownSide ? names(ownSide === "A" ? "B" : "A") : match.matchTitle,
  };
}

export interface PartnerRecord {
  readonly name: string;
  readonly wins: number;
  readonly matches: number;
}

export interface PerformanceSummary {
  readonly matches: number;
  readonly wins: number;
  readonly losses: number;
  /** Whole percent; only meaningful when `matches` is above zero. */
  readonly winRate: number;
  readonly recentCount: number;
  readonly recentWins: number;
  readonly startRating: number | undefined;
  readonly currentRating: number;
  readonly netMovement: number;
  readonly biggestUpset: RatedMatch | undefined;
  readonly toughestLoss: RatedMatch | undefined;
  /** The last twelve, oldest first. */
  readonly pulse: readonly RatedMatch[];
  readonly averageGain: number;
  readonly averageLoss: number;
  readonly upsetWins: number;
  readonly favoriteWins: number;
  readonly favoriteLosses: number;
  readonly setsWon: number;
  readonly setsLost: number;
  readonly decidingSetWins: number;
  readonly decidingSetMatches: number;
  readonly averagePointShare: number;
  readonly averageOpponentRating: number | undefined;
  readonly partners: readonly PartnerRecord[];
}

function mean(values: readonly number[]): number {
  return values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : 0;
}

/** Everything the screen derives from the rated history (newest first). */
export function performanceSummary(input: {
  readonly history: readonly RatedMatch[];
  readonly playerId: string;
  readonly participantProfiles: readonly MobilePerformanceParticipantProfile[];
  readonly playerRating: number;
  readonly playerDelta: number | undefined;
}): PerformanceSummary {
  const { history, playerId } = input;
  const chronological = [...history].reverse();
  const recent = history.slice(0, 10);
  const wins = history.filter(isWin).length;
  const startRating = chronological[0]?.beforeDisplay;
  const currentRating =
    chronological.at(-1)?.afterDisplay ?? input.playerRating;
  const profileById = new Map(
    input.participantProfiles.map((profile) => [profile.id, profile]),
  );
  let setsWon = 0;
  let setsLost = 0;
  let decidingSetWins = 0;
  let decidingSetMatches = 0;
  const opponentRatings: number[] = [];
  const partnerRecords = new Map<
    string,
    { name: string; wins: number; matches: number }
  >();
  for (const match of history) {
    const ownSide = match.participants.find(
      (participant) => participant.personId === playerId,
    )?.side;
    if (!ownSide) continue;
    for (const set of match.sets) {
      const ownScore = ownSide === "A" ? set.a : set.b;
      const opponentScore = ownSide === "A" ? set.b : set.a;
      if (ownScore > opponentScore) setsWon += 1;
      if (ownScore < opponentScore) setsLost += 1;
    }
    if (match.sets.length >= 3) {
      decidingSetMatches += 1;
      if (isWin(match)) decidingSetWins += 1;
    }
    for (const participant of match.participants) {
      if (!participant.personId || participant.personId === playerId) continue;
      if (participant.side === ownSide) {
        const record = partnerRecords.get(participant.personId) ?? {
          name: participant.name,
          wins: 0,
          matches: 0,
        };
        record.matches += 1;
        if (isWin(match)) record.wins += 1;
        partnerRecords.set(participant.personId, record);
      } else {
        const rating = profileById.get(participant.personId)?.sandRating;
        if (rating !== undefined) opponentRatings.push(rating);
      }
    }
  }
  return {
    matches: history.length,
    wins,
    losses: Math.max(0, history.length - wins),
    winRate: history.length ? Math.round((wins / history.length) * 100) : 0,
    recentCount: recent.length,
    recentWins: recent.filter(isWin).length,
    startRating,
    currentRating,
    netMovement:
      startRating === undefined
        ? (input.playerDelta ?? 0)
        : currentRating - startRating,
    biggestUpset: history
      .filter(isWin)
      .sort(
        (left, right) =>
          left.expectedWinProbability - right.expectedWinProbability,
      )[0],
    toughestLoss: history
      .filter((match) => !isWin(match))
      .sort(
        (left, right) =>
          right.expectedWinProbability - left.expectedWinProbability,
      )[0],
    pulse: history.slice(0, 12).reverse(),
    averageGain: mean(
      history.filter((match) => match.delta > 0).map((match) => match.delta),
    ),
    averageLoss: mean(
      history
        .filter((match) => match.delta < 0)
        .map((match) => Math.abs(match.delta)),
    ),
    upsetWins: history.filter(
      (match) => isWin(match) && match.expectedWinProbability < 0.5,
    ).length,
    favoriteWins: history.filter(
      (match) => isWin(match) && match.expectedWinProbability >= 0.5,
    ).length,
    favoriteLosses: history.filter(
      (match) => !isWin(match) && match.expectedWinProbability >= 0.5,
    ).length,
    setsWon,
    setsLost,
    decidingSetWins,
    decidingSetMatches,
    averagePointShare: mean(history.map((match) => match.pointShare)),
    averageOpponentRating: opponentRatings.length
      ? mean(opponentRatings)
      : undefined,
    partners: [...partnerRecords.values()]
      .sort(
        (left, right) =>
          right.matches - left.matches ||
          right.wins / right.matches - left.wins / left.matches,
      )
      .slice(0, 3),
  };
}

export interface RatingChart {
  /** The last eighteen rated matches, oldest first. */
  readonly matches: readonly RatedMatch[];
  readonly minimum: number;
  readonly maximum: number;
  readonly points: readonly {
    readonly match: RatedMatch;
    readonly x: number;
    readonly y: number;
  }[];
  readonly path: string;
}

/** The rating line's geometry for a drawing of `width` by `height`. */
export function ratingChart(
  history: readonly RatedMatch[],
  currentRating: number,
  width: number,
  height: number,
): RatingChart {
  const matches = [...history].reverse().slice(-18);
  const values = matches.flatMap((match) => [
    match.beforeDisplay,
    match.afterDisplay,
  ]);
  const minimum = values.length ? Math.min(...values) : currentRating - 0.12;
  const maximum = values.length ? Math.max(...values) : currentRating + 0.12;
  const range = Math.max(0.01, maximum - minimum);
  const points = matches.map((match, index) => ({
    match,
    x: matches.length <= 1 ? width / 2 : (index / (matches.length - 1)) * width,
    y: height - 10 - ((match.afterDisplay - minimum) / range) * (height - 20),
  }));
  return {
    matches,
    minimum,
    maximum,
    points,
    path: points
      .map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`)
      .join(" "),
  };
}

/** "4.62": a Sand Rating as it is always written. */
export function ratingText(value: number): string {
  return value.toFixed(2);
}

/** "+0.08" or "−0.04": a rating change with its sign. */
export function signedRating(value: number): string {
  return `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;
}

/** "7–3": wins then losses. */
export function recordText(wins: number, losses: number): string {
  return `${wins}–${losses}`;
}

/** "Up 0.08 since your first connected match", in words for the band. */
export function movementText(summary: PerformanceSummary): string | undefined {
  if (!summary.matches && summary.netMovement === 0) return undefined;
  const amount = Math.abs(summary.netMovement).toFixed(2);
  const since = summary.matches
    ? " since your first connected match"
    : " on your last result";
  if (summary.netMovement === 0) return `Level${since}`;
  return `${summary.netMovement > 0 ? "Up" : "Down"} ${amount}${since}`;
}

export interface Fact {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
}

/** The headline figures. A figure that does not exist is left out. */
export function headlineFacts(
  summary: PerformanceSummary,
  world:
    | { readonly rank: number; readonly previousRank?: number | null }
    | undefined,
): readonly Fact[] {
  const facts: Fact[] = [];
  if (summary.matches) {
    facts.push(
      {
        label: "Record",
        value: recordText(summary.wins, summary.losses),
        note: `${summary.matches} rated ${summary.matches === 1 ? "match" : "matches"}`,
      },
      {
        label: "Win rate",
        value: `${summary.winRate}%`,
        note: "Verified results",
      },
      {
        label: `Last ${summary.recentCount}`,
        value: recordText(
          summary.recentWins,
          summary.recentCount - summary.recentWins,
        ),
        note: "Current form",
      },
    );
  }
  if (world) {
    const moved = world.previousRank
      ? world.previousRank - world.rank
      : undefined;
    facts.push({
      label: "World rank",
      value: `#${world.rank}`,
      note:
        moved === undefined
          ? "Official ranking"
          : moved === 0
            ? "No change"
            : `${moved > 0 ? "Up" : "Down"} ${Math.abs(moved)} ${Math.abs(moved) === 1 ? "place" : "places"}`,
    });
  }
  return facts;
}

/** The figures beyond wins and losses; unknown ones are left out. */
export function depthFacts(summary: PerformanceSummary): readonly Fact[] {
  const facts: Fact[] = [];
  if (summary.setsWon + summary.setsLost > 0)
    facts.push({
      label: "Set record",
      value: recordText(summary.setsWon, summary.setsLost),
    });
  facts.push({
    label: "Point share",
    value: `${Math.round(summary.averagePointShare * 100)}%`,
  });
  if (summary.averageOpponentRating !== undefined)
    facts.push({
      label: "Opponent rating",
      value: ratingText(summary.averageOpponentRating),
    });
  if (summary.decidingSetMatches)
    facts.push({
      label: "Deciding sets",
      value: recordText(
        summary.decidingSetWins,
        summary.decidingSetMatches - summary.decidingSetWins,
      ),
    });
  return facts;
}

/** The paragraph under "Form report" when the player has no written bio. */
export function formReport(name: string, summary: PerformanceSummary): string {
  if (!summary.matches)
    return `${name}'s performance story fills in as verified results arrive.`;
  return `${name} is ${recordText(summary.wins, summary.losses)} across ${summary.matches} verified ${summary.matches === 1 ? "match" : "matches"}, with a ${ratingText(summary.currentRating)} Sand Rating and ${summary.recentWins} ${summary.recentWins === 1 ? "win" : "wins"} in the last ${summary.recentCount}.`;
}

/** "2 upset wins · 5 wins as favorite · 1 favored loss". */
export function pulseText(summary: PerformanceSummary): string {
  return [
    `${summary.upsetWins} upset ${summary.upsetWins === 1 ? "win" : "wins"}`,
    `${summary.favoriteWins} ${summary.favoriteWins === 1 ? "win" : "wins"} as favorite`,
    `${summary.favoriteLosses} favored ${summary.favoriteLosses === 1 ? "loss" : "losses"}`,
  ].join(" · ");
}

/** The width of an impact bar, as the old screen drew it (8 to 100). */
export function impactWidth(delta: number): number {
  return Math.max(8, Math.min(100, delta * 1_000));
}

/** "1,240 free-play credits", or nothing while the balance is not loaded. */
export function picksSummary(
  wallet: { readonly availableCredits?: number } | undefined,
): string | undefined {
  if (wallet?.availableCredits === undefined) return undefined;
  const credits = Math.floor(wallet.availableCredits);
  return `${credits.toLocaleString("en-US")} free-play ${credits === 1 ? "credit" : "credits"}`;
}

/** "Jun 14", or undefined when the event has no date yet. */
export function eventDateText(startsOn: string | undefined | null) {
  if (!startsOn) return undefined;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(`${startsOn}T12:00:00`));
}

/** "Jun 14, 2026". */
export function matchDateText(occurredAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(occurredAt));
}

/** One sentence for a rated match, for VoiceOver. */
export function matchSentence(match: RatedMatch, personId: string): string {
  const sets = match.sets.map((set) => `${set.a} to ${set.b}`).join(", ");
  return [
    `${isWin(match) ? "Won" : "Lost"} versus ${matchSides(match, personId).opponent}`,
    sets || null,
    `Sand Rating ${signedRating(match.delta)}`,
  ]
    .filter(Boolean)
    .join(". ");
}

/** The account pages that live on the web, as the old menu listed them. */
export const SETTINGS_LINKS = [
  { title: "Notifications", anchor: "#notifications", icon: "phone-bubble" },
  { title: "Privacy and safety", anchor: "#privacy", icon: "policy" },
  { title: "Language and units", anchor: "#profile", icon: "sort" },
  { title: "Duna Premium", anchor: "#membership", icon: "member-card" },
  { title: "Delete my account", anchor: "#privacy", icon: "delete" },
] as const;
