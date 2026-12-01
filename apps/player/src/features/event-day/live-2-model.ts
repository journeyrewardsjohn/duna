/**
 * What the Player says about the second Duna Live package (M-LIVE-2): who
 * keeps score, points as they are called, a corrected result, a score
 * waiting to be confirmed, members-only entry, final placings and prize
 * money. Pure: the screens and the tests read the same words, and every
 * word comes from a server answer (docs/product/duna-live.md, "For the
 * surfaces: Player").
 */
import {
  capacityWords,
  scorekeeperLine,
  type ScoreSide,
} from "@duna/tideline-core/scorekeeper";
import { clockText, ordinal } from "./day-model";
import type {
  DivisionPrize,
  EntryRules,
  EventPhase,
  EventPrizes,
  FinalResults,
  LiveMatchCard,
  MyEntryAccess,
  PlayerEventDay,
} from "./types";

/* ---------- Watching ---------- */

/** One line for who is keeping score, exactly as returned; null for nobody. */
export function keeperLine(match: LiveMatchCard): string | null {
  return match.scorekeeper ? scorekeeperLine(match.scorekeeper) : null;
}

/** The match's public activity line: the latest change, never a name. */
export function activityLine(
  match: LiveMatchCard,
  timezone: string,
): string | null {
  const activity = match.activity;
  if (!activity) return null;
  const who = activity.capacity ? ` (${capacityWords(activity.capacity)})` : "";
  const words = {
    "scorekeeper-started": `A scorekeeper started${who}`,
    "scorekeeper-changed": `The scorekeeper changed${who}`,
    "scoring-taken-over": "The club took over scoring",
    "scorekeeper-removed": "The club ended the scorekeeper's turn",
    "score-overridden": "The club set the score",
    "result-corrected": "The club corrected the result",
  }[activity.kind];
  return `${words} · ${clockText(activity.at, timezone)}`;
}

export interface CorrectedMark {
  /** "Corrected 2:14 PM": the mark on a row and on the match. */
  readonly chip: string;
  /** "Result corrected after play", for a match that kept its result. */
  readonly line?: string;
}

/** The "corrected" mark with its time. The reason is never public. */
export function correctedMark(
  match: LiveMatchCard,
  timezone: string,
): CorrectedMark | null {
  if (!match.corrected) return null;
  return {
    chip: `Corrected ${clockText(match.corrected.at, timezone)}`,
    ...(match.corrected.afterPlay
      ? { line: "Result corrected after play" }
      : {}),
  };
}

export interface PointTrail {
  /** The last points won, oldest first. */
  readonly marks: readonly ScoreSide[];
  /** One sentence for VoiceOver. */
  readonly sentence: string;
}

/** The last points as they were called (never who sent them). */
export function pointTrail(
  points: readonly { readonly winner: ScoreSide }[],
  names: { readonly a: string; readonly b: string },
  shown = 12,
): PointTrail | null {
  const marks = points.slice(-shown).map((point) => point.winner);
  if (!marks.length) return null;
  const a = marks.filter((mark) => mark === "A").length;
  const last = marks.at(-1) === "A" ? names.a : names.b;
  return {
    marks,
    sentence: `Last ${marks.length === 1 ? "point" : `${marks.length} points`}: ${names.a} ${a}, ${names.b} ${marks.length - a}. The latest went to ${last}.`,
  };
}

/* ---------- A score waiting to be confirmed ---------- */

export const WAITING_TO_CONFIRM =
  "Waiting for the other team or the desk to confirm";

interface ConfirmFacts {
  readonly teamA: { readonly people: readonly { readonly id: string }[] };
  readonly teamB: { readonly people: readonly { readonly id: string }[] };
  readonly confirmation: { readonly confirmedPersonIds: readonly string[] };
}

/**
 * Whether this person is the one the score waits on: a player of the match
 * on a side that has not confirmed it (the rule `confirmMatch` applies).
 */
export function confirmStanding(
  facts: ConfirmFacts | undefined,
  myId: string | undefined,
): "you" | "them" | null {
  if (!facts) return null;
  const confirmed = new Set(facts.confirmation.confirmedPersonIds);
  const sides = [facts.teamA.people, facts.teamB.people];
  const mine = myId
    ? sides.find((people) => people.some((person) => person.id === myId))
    : undefined;
  if (mine && !mine.some((person) => confirmed.has(person.id))) return "you";
  return "them";
}

/* ---------- Members only ---------- */

export interface MembersOnlyView {
  readonly title: "Members only";
  /** "A Founders or Club membership qualifies." */
  readonly memberships: string;
  /** "Every player on a team needs one." / "The team's captain needs one." */
  readonly rule: string;
  readonly club: string;
  /** The club's page, where a person joins. */
  readonly joinPath: string;
}

function list(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

function membershipWords(names: readonly string[], club: string): string {
  if (!names.length) return `Any ${club} membership qualifies.`;
  return `${/^[aeiou]/i.test(names[0]!) ? "An" : "A"} ${list(names)} membership qualifies.`;
}

/** "Members only" for a division (or the event): who qualifies, where to join. */
export function membersOnlyView(
  rules: EntryRules | undefined,
  divisionId?: string,
): MembersOnlyView | null {
  if (!rules) return null;
  const rule =
    rules.divisions.find((division) => division.divisionId === divisionId) ??
    rules.event;
  if (rule.access !== "members_only") return null;
  return {
    title: "Members only",
    memberships: membershipWords(rule.memberships, rules.club.name),
    rule:
      rule.teamRule === "captain_only"
        ? "The team's captain needs a membership."
        : "Every player on a team needs a membership.",
    club: rules.club.name,
    joinPath: rules.club.joinPath,
  };
}

/** The divisions of an event that are for members, by name. */
export function membersOnlyDivisions(rules: EntryRules | undefined): string[] {
  return (rules?.divisions ?? [])
    .filter((division) => division.access === "members_only")
    .map((division) => division.name);
}

export interface TeamMemberCheck {
  readonly name: string;
  readonly answer: MyEntryAccess | undefined;
}

/** Who on a team still needs a membership, by name, as the server answered. */
export function stillNeedMembership(
  team: readonly TeamMemberCheck[],
): string | null {
  const missing = team
    .filter((member) => member.answer && !member.answer.allowed)
    .map((member) => member.name);
  if (!missing.length) return null;
  if (missing.length === 1 && missing[0] === "You")
    return "You still need a membership.";
  return missing.length === 1
    ? `${missing[0]} still needs a membership.`
    : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)} still need a membership.`;
}

/** This person's own refusal, in the server's words (never a price). */
export function myEntryRefusal(answer: MyEntryAccess | undefined): {
  readonly text: string;
  readonly joinPath?: string;
} | null {
  if (!answer || answer.allowed) return null;
  return {
    text:
      answer.message ??
      (answer.memberships?.length
        ? `This is for members. ${membershipWords(answer.memberships, "club")}`
        : "This is for members of the club."),
    ...(answer.joinPath ? { joinPath: answer.joinPath } : {}),
  };
}

/* ---------- Finished and confirmed ---------- */

/** "3rd (shared)". */
export function placeText(place: number, tied: boolean): string {
  return `${ordinal(place)}${tied ? " (shared)" : ""}`;
}

export function phaseWords(phase: EventPhase | undefined): string | null {
  if (phase === "confirmed") return "Results confirmed";
  if (phase === "finished") return "Finished";
  return null;
}

export interface MyPlacing {
  readonly divisionId: string;
  readonly division: string;
  readonly place: number;
  readonly tied: boolean;
  /** "You finished 3rd (shared) in Open". */
  readonly sentence: string;
  /** The prize beside the placing, once results are confirmed. */
  readonly prize?: string;
}

/** Money as the club published it: "$500.00". */
export function prizeMoney(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

/** What one team finishing in a place gets, when the table has that place. */
export function prizeForPlace(
  prize: DivisionPrize | undefined,
  place: number,
): string | null {
  if (!prize || prize.mode === "none") return null;
  const row = prize.table.find(
    (entry) => place >= entry.from && place <= entry.to,
  );
  return row && row.amountMinor > 0
    ? prizeMoney(row.amountMinor, prize.currency)
    : null;
}

/**
 * The person's placings, from the stored final results. A prize sits beside
 * a placing only after confirmation and only where the server publishes one
 * for that division (never a junior division: the server sends none).
 */
export function myPlacings(
  results: FinalResults | undefined,
  day: Pick<PlayerEventDay, "entries" | "person"> | undefined,
  prizes: EventPrizes | undefined,
  self: boolean,
): MyPlacing[] {
  if (!results || !day || results.phase !== "confirmed") return [];
  const out: MyPlacing[] = [];
  for (const entry of day.entries) {
    if (!entry.team) continue;
    const division = results.divisions.find(
      (candidate) => candidate.id === entry.division.id,
    );
    const placing = division?.placings.find(
      (candidate) => candidate.team.id === entry.team!.id,
    );
    if (!division || !placing) continue;
    const prize = prizeForPlace(
      prizes?.divisions.find((item) => item.divisionId === division.id),
      placing.place,
    );
    const who = self ? "You" : day.person.name;
    out.push({
      divisionId: division.id,
      division: division.name,
      place: placing.place,
      tied: placing.tied,
      sentence: `${who} finished ${placeText(placing.place, placing.tied)} in ${division.name}`,
      ...(prize ? { prize } : {}),
    });
  }
  return out;
}

export interface PrizeRowView {
  readonly place: string;
  readonly amount: string;
  readonly share?: string;
}

export interface PrizeTableView {
  readonly divisionId: string;
  readonly division: string;
  /** "$3,000.00". */
  readonly pool: string;
  /** "Projected at 12 entries", exactly as returned; absent once fixed. */
  readonly basis?: string;
  readonly rows: readonly PrizeRowView[];
}

function placeRange(from: number, to: number): string {
  return from === to ? ordinal(from) : `${ordinal(from)} to ${ordinal(to)}`;
}

/** "Projected at 12 entries": the server's basis and count, in words. */
export function projectedWords(prize: {
  readonly basis?: "projected" | "fixed";
  readonly entries?: number;
}): string | undefined {
  if (prize.basis !== "projected") return undefined;
  if (prize.entries === undefined) return "Projected";
  return `Projected at ${prize.entries} ${prize.entries === 1 ? "entry" : "entries"}`;
}

export function prizeTableView(prize: DivisionPrize): PrizeTableView | null {
  if (prize.mode === "none" || !prize.table.length) return null;
  const basis = projectedWords(prize);
  return {
    divisionId: prize.divisionId,
    division: prize.name,
    pool: prizeMoney(prize.poolMinor, prize.currency),
    ...(basis ? { basis } : {}),
    rows: prize.table.map((row) => ({
      place: placeRange(row.from, row.to),
      amount: prizeMoney(row.amountMinor, prize.currency),
      ...(row.shareBps !== undefined
        ? { share: `${Math.round(row.shareBps / 100)}% of the pool` }
        : {}),
    })),
  };
}

export interface PrizesView {
  /** "Total prize pool": only when the server sends one. */
  readonly total?: { readonly amount: string; readonly projected: boolean };
  readonly tables: readonly PrizeTableView[];
}

/** The prize money the server publishes: nothing is worked out here. */
export function prizesView(prizes: EventPrizes | undefined): PrizesView | null {
  if (!prizes) return null;
  const tables = prizes.divisions
    .map(prizeTableView)
    .filter((table): table is PrizeTableView => table !== null);
  if (!tables.length) return null;
  return {
    ...(prizes.total
      ? {
          total: {
            amount: prizeMoney(prizes.total.poolMinor, prizes.total.currency),
            projected: prizes.total.projected,
          },
        }
      : {}),
    tables,
  };
}
