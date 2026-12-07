/**
 * Moments: the rules, as pure functions (docs/product/moments.md). Which
 * outcome becomes which moment, how big the powder is, whether sharing leads,
 * and what never becomes a moment at all. No database, no clock: callers pass
 * the facts and `now`.
 */
import type {
  MomentsKind,
  MomentsMark,
  MomentsMedal,
  MomentsMetal,
  MomentsMoment,
  MomentsOrganization,
  MomentsReason,
  MomentsShare,
  MomentsSize,
} from "../../contracts/moments";

/** Pending shows outcomes from the last 14 days only. */
export const MOMENTS_WINDOW_DAYS = 14;
/** Pending never returns more than five. */
export const MOMENTS_PENDING_LIMIT = 5;
/** One personal-best rating moment per seven days. */
export const MOMENTS_BEST_THROTTLE_DAYS = 7;
/**
 * A personal best means little while a rating is still settling: it counts
 * from the sixth rated match.
 */
export const MOMENTS_BEST_MIN_RATED = 5;
/** Opponents rated this far above (on average) make a win an upset. */
export const MOMENTS_UPSET_GAP = 0.25;
/** Weeks in a row that earn a streak moment. */
export const MOMENTS_STREAK_WEEKS = [4, 8, 12] as const;

const DAY = 86_400_000;

// --- The table: size and share per kind --------------------------------------

const BASE: Record<
  MomentsKind,
  { readonly size: MomentsSize; readonly share: MomentsShare }
> = {
  "match-won": { size: "burst", share: "lead" },
  "match-lost": { size: "none", share: "quiet" },
  advanced: { size: "burst", share: "quiet" },
  placed: { size: "burst", share: "lead" },
  "division-won": { size: "bloom", share: "lead" },
  "league-won": { size: "bloom", share: "lead" },
  "season-over": { size: "none", share: "quiet" },
  "rating-milestone": { size: "bloom", share: "lead" },
  "first-match": { size: "burst", share: "quiet" },
  streak: { size: "burst", share: "quiet" },
  "program-finished": { size: "burst", share: "quiet" },
  "membership-joined": { size: "burst", share: "quiet" },
  "team-made": { size: "burst", share: "quiet" },
  "checked-in": { size: "puff", share: "none" },
  "booking-confirmed": { size: "puff", share: "none" },
  "credits-added": { size: "puff", share: "none" },
  "team-complete": { size: "puff", share: "none" },
  "pick-won": { size: "puff", share: "none" },
  "first-film": { size: "puff", share: "none" },
  "session-filled": { size: "puff", share: "none" },
  "first-paid-booking": { size: "puff", share: "none" },
  "event-published": { size: "puff", share: "none" },
  "tournament-finished": { size: "puff", share: "none" },
  "player-rating-milestone": { size: "none", share: "none" },
};

/** Moments that wear the club's colour. */
const CLUB_KINDS: ReadonlySet<MomentsKind> = new Set([
  "membership-joined",
  "program-finished",
  "team-made",
  "checked-in",
  "booking-confirmed",
  "credits-added",
  "session-filled",
  "first-paid-booking",
  "event-published",
  "tournament-finished",
]);

/** The default size and share for a kind, before an outcome adjusts them. */
export function momentsBase(kind: MomentsKind) {
  return BASE[kind];
}

interface Draft {
  readonly key: string;
  readonly kind: MomentsKind;
  readonly title: string;
  readonly detail: string;
  readonly accessibilityLabel?: string;
  readonly subject: MomentsMoment["subject"];
  readonly occurredAt: string;
  readonly size?: MomentsSize;
  readonly share?: MomentsShare;
  readonly lift?: boolean;
  readonly reasons?: readonly MomentsReason[];
  readonly organization?: MomentsOrganization;
  readonly medal?: MomentsMedal;
  readonly prize?: { readonly label: string };
  readonly next?: { readonly label: string; readonly href?: string };
}

function moment(draft: Draft): MomentsMoment {
  const base = BASE[draft.kind];
  const tone = CLUB_KINDS.has(draft.kind)
    ? draft.organization?.colour
    : undefined;
  return {
    key: draft.key,
    kind: draft.kind,
    size: draft.size ?? base.size,
    lift: draft.lift ?? false,
    reasons: [...(draft.reasons ?? [])],
    share: draft.share ?? base.share,
    ...(tone ? { tone } : {}),
    title: draft.title,
    detail: draft.detail,
    accessibilityLabel:
      draft.accessibilityLabel ??
      [draft.title, draft.detail].filter(Boolean).join(". "),
    subject: draft.subject,
    occurredAt: draft.occurredAt,
    ...(draft.organization ? { organization: draft.organization } : {}),
    ...(draft.medal ? { medal: draft.medal } : {}),
    ...(draft.prize ? { prize: draft.prize } : {}),
    ...(draft.next ? { next: draft.next } : {}),
  };
}

// --- Small helpers -------------------------------------------------------------

export function momentsOrdinal(place: number): string {
  const tens = place % 100;
  if (tens >= 11 && tens <= 13) return `${place}th`;
  const suffix = ["th", "st", "nd", "rd"][place % 10] ?? "th";
  return `${place}${suffix}`;
}

/** "1st", "3rd, shared". */
export function momentsPlaceLabel(place: number, shared: boolean): string {
  return `${momentsOrdinal(place)}${shared ? ", shared" : ""}`;
}

/** The ISO week a moment falls in, `2026-W49`. */
export function momentsIsoWeek(date: Date): string {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  // Thursday of this week decides the ISO year.
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / DAY + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** A club's two-letter mark when it has no logo to hand: "South Bay Volleyball" is "SB". */
export function momentsMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word));
  const letters =
    words.length > 1
      ? `${words[0]![0]}${words[1]![0]}`
      : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase();
}

function rating(value: number): string {
  return value.toFixed(2);
}

// --- Matches ---------------------------------------------------------------------

export interface MomentsMatchSide {
  /** Set for team formats (4v4, 6v6) and named event teams. */
  readonly teamName?: string;
  readonly names: readonly string[];
  /** The side's average rating before the match, when every player has one. */
  readonly rating?: number;
}

export interface MomentsMatchInput {
  readonly matchId: string;
  /** False while a result waits for the other side, is disputed, or is not final. */
  readonly confirmed: boolean;
  readonly won: boolean;
  readonly occurredAt: string;
  /** Players a side: 2 for doubles, 4 or 6 for team formats. */
  readonly teamSize: number;
  readonly own: MomentsMatchSide;
  readonly opponents: MomentsMatchSide;
  /** Points per set as [own, opponents], in order. Empty for a forfeit. */
  readonly sets: readonly (readonly [number, number])[];
  /** The rating system's own chance (0 to 1) that the person's side wins. */
  readonly expectedWinProbability?: number;
  readonly event?: string;
  readonly division?: string;
  readonly organization?: MomentsOrganization;
  /** The one useful next thing, when known. */
  readonly next?: { readonly label: string; readonly href?: string };
}

/**
 * The chance the repo's match pages already show ("Duna Rating" prediction
 * in database-repository.ts): a logistic curve on the rating gap.
 */
export function momentsWinChance(own: number, opponents: number): number {
  return 1 / (1 + 10 ** ((opponents - own) / 1.5));
}

/**
 * An upset by rating. The rating system's own expectation decides when there
 * is one; otherwise the two sides' average ratings. Either way the bar is the
 * same: opponents at least 0.25 above.
 */
export function momentsIsUpset(input: {
  readonly teamSize: number;
  readonly expectedWinProbability?: number;
  readonly ownRating?: number;
  readonly opponentRating?: number;
}): boolean {
  // Team formats carry no rating.
  if (input.teamSize > 2) return false;
  const bar = momentsWinChance(0, MOMENTS_UPSET_GAP);
  if (input.expectedWinProbability !== undefined) {
    return input.expectedWinProbability <= bar + 1e-9;
  }
  if (input.ownRating === undefined || input.opponentRating === undefined) {
    return false;
  }
  return input.opponentRating - input.ownRating >= MOMENTS_UPSET_GAP - 1e-9;
}

/** Why a win gets the larger burst. Empty: an ordinary (still good) win. */
export function momentsWinReasons(
  input: Pick<
    MomentsMatchInput,
    "teamSize" | "sets" | "expectedWinProbability" | "own" | "opponents"
  >,
): MomentsReason[] {
  const reasons: MomentsReason[] = [];
  if (
    momentsIsUpset({
      teamSize: input.teamSize,
      expectedWinProbability: input.expectedWinProbability,
      ownRating: input.own.rating,
      opponentRating: input.opponents.rating,
    })
  ) {
    reasons.push("upset");
  }
  const sets = input.sets;
  const first = sets[0];
  if (sets.length > 1 && first && first[0] < first[1]) reasons.push("comeback");
  if (sets.length >= 3) {
    const before = sets.slice(0, -1);
    const own = before.filter(([a, b]) => a > b).length;
    const theirs = before.filter(([a, b]) => b > a).length;
    if (own === theirs) reasons.push("deciding-set");
  }
  return reasons;
}

function sideName(side: MomentsMatchSide, fallback: string): string {
  return (
    side.teamName ?? (side.names.length ? side.names.join(" / ") : fallback)
  );
}

function scoreLine(sets: MomentsMatchInput["sets"]): string {
  return sets.map(([a, b]) => `${a}-${b}`).join(", ");
}

function where(input: { event?: string; division?: string }): string {
  return [input.event, input.division].filter(Boolean).join(", ");
}

const REASON_COPY: Record<MomentsReason, string> = {
  upset: "An upset by rating",
  comeback: "A comeback after losing the first set",
  "deciding-set": "Won in the deciding set",
};

/**
 * A match. An unconfirmed result is no moment at all. A loss is recorded
 * quietly (no powder). A win bursts, and lifts for an upset, a comeback or a
 * deciding set.
 */
export function momentsForMatch(input: MomentsMatchInput): MomentsMoment[] {
  if (!input.confirmed) return [];
  const teamFormat = input.teamSize > 2;
  const opponents = sideName(input.opponents, "your opponents");
  const score = scoreLine(input.sets);
  const place = where(input);
  const subject = { type: "match" as const, id: input.matchId };
  if (!input.won) {
    const detail = `Lost to ${opponents}${score ? ` ${score}` : ""}.`;
    return [
      moment({
        key: `match-lost:${input.matchId}`,
        kind: "match-lost",
        title: "Result saved",
        detail,
        accessibilityLabel: [
          teamFormat && input.own.teamName
            ? `${input.own.teamName} lost`
            : "You lost",
          place,
          score,
        ]
          .filter(Boolean)
          .join(". "),
        subject,
        occurredAt: input.occurredAt,
        organization: input.organization,
        next: input.next,
      }),
    ];
  }
  const reasons = momentsWinReasons(input);
  const title =
    teamFormat && input.own.teamName ? `${input.own.teamName} won` : "You won";
  const detail = [
    `Beat ${opponents}${score ? ` ${score}` : ""}.`,
    ...reasons.map((reason) => `${REASON_COPY[reason]}.`),
  ].join(" ");
  return [
    moment({
      key: `match-won:${input.matchId}`,
      kind: "match-won",
      title,
      detail,
      accessibilityLabel: [title, place, score].filter(Boolean).join(". "),
      subject,
      occurredAt: input.occurredAt,
      lift: reasons.length > 0,
      reasons,
      organization: input.organization,
      next: input.next,
    }),
  ];
}

/** Out of pool play, or through to the next round. */
export function momentsForAdvance(input: {
  readonly divisionId: string;
  /** What was reached: "the bracket", "the semi-finals". */
  readonly to: string;
  /** A short stable name for the step, part of the key: `bracket`, `semi-final`. */
  readonly stage: string;
  readonly occurredAt: string;
  readonly event?: string;
  readonly division?: string;
  readonly organization?: MomentsOrganization;
  readonly next?: { readonly label: string; readonly href?: string };
}): MomentsMoment[] {
  const place = where(input);
  return [
    moment({
      key: `advanced:${input.divisionId}:${input.stage}`,
      kind: "advanced",
      title: `Through to ${input.to}`,
      detail: place,
      accessibilityLabel: [`You are through to ${input.to}`, place]
        .filter(Boolean)
        .join(". "),
      subject: { type: "division", id: input.divisionId },
      occurredAt: input.occurredAt,
      organization: input.organization,
      next: input.next,
    }),
  ];
}

// --- Placings and medals -----------------------------------------------------------

export function momentsMetalFor(place: number): MomentsMetal | null {
  return place === 1
    ? "gold"
    : place === 2
      ? "silver"
      : place === 3
        ? "bronze"
        : null;
}

export interface MomentsPlacingInput {
  readonly divisionId: string;
  readonly place: number;
  /** Shared with another team. */
  readonly shared: boolean;
  /** Results are confirmed and final. Anything else: no moment, no medal. */
  readonly final: boolean;
  readonly occurredAt: string;
  readonly event?: string;
  readonly division?: string;
  readonly team?: string;
  readonly fieldSize?: number;
  /** The furthest bracket round reached, when the draw had one. */
  readonly reached?: "final" | "semi-final" | "quarter-final";
  readonly poolWinner?: boolean;
  /** Better than every earlier final place. */
  readonly personalBest?: boolean;
  /** Only a prize the club already publishes beside the place. */
  readonly prizeLabel?: string;
  readonly organization?: MomentsOrganization;
  readonly next?: { readonly label: string; readonly href?: string };
}

/** Earned marks beside a place. The winner needs none for the bracket. */
export function momentsMarksFor(
  input: Pick<
    MomentsPlacingInput,
    "place" | "reached" | "poolWinner" | "personalBest"
  >,
): MomentsMark[] {
  const marks: MomentsMark[] = [];
  if (input.place > 1) {
    if (input.reached === "final") marks.push("Finalist");
    if (input.reached === "semi-final") marks.push("Semi-finalist");
    if (input.reached === "quarter-final") marks.push("Quarter-finalist");
  }
  if (input.poolWinner) marks.push("Pool winner");
  if (input.personalBest && input.place > 1) marks.push("Personal best finish");
  return marks;
}

export function momentsMedalFor(
  input: Pick<
    MomentsPlacingInput,
    "place" | "shared" | "fieldSize" | "reached" | "poolWinner" | "personalBest"
  >,
): MomentsMedal {
  return {
    metal: momentsMetalFor(input.place),
    place: input.place,
    shared: input.shared,
    label: momentsPlaceLabel(input.place, input.shared),
    ...(input.fieldSize ? { fieldSize: input.fieldSize } : {}),
    marks: momentsMarksFor(input),
  };
}

/**
 * A final place. Never before results are final. 1st blooms in gold; 2nd and
 * 3rd burst in silver and bronze; 4th and below is a clean place chip with no
 * powder and no medal.
 */
export function momentsForPlacing(input: MomentsPlacingInput): MomentsMoment[] {
  if (!input.final || !Number.isInteger(input.place) || input.place < 1) {
    return [];
  }
  const medal = momentsMedalFor(input);
  const place = where(input);
  const label = `${medal.label} place`;
  const common = {
    subject: { type: "division" as const, id: input.divisionId },
    occurredAt: input.occurredAt,
    organization: input.organization,
    medal,
    next: input.next,
    ...(input.prizeLabel ? { prize: { label: input.prizeLabel } } : {}),
  };
  if (input.place === 1) {
    const title = input.division ? `You won ${input.division}` : "You won";
    return [
      moment({
        ...common,
        key: `division-won:${input.divisionId}`,
        kind: "division-won",
        title,
        detail: [input.event, label].filter(Boolean).join(", "),
        accessibilityLabel: [
          "You won",
          [place, label].filter(Boolean).join(", "),
        ]
          .filter(Boolean)
          .join(". "),
      }),
    ];
  }
  const podium = medal.metal !== null;
  return [
    moment({
      ...common,
      key: `placed:${input.divisionId}`,
      kind: "placed",
      title: `You finished ${medal.label}`,
      detail: place,
      accessibilityLabel: [
        `You finished ${medal.label}`,
        [place, ...medal.marks].filter(Boolean).join(", "),
      ]
        .filter(Boolean)
        .join(". "),
      ...(podium ? {} : { size: "none" as const, share: "quiet" as const }),
    }),
  ];
}

export function momentsForLeague(input: {
  readonly leagueId: string;
  readonly outcome: "won" | "over";
  readonly league: string;
  readonly occurredAt: string;
  /** For a season that ended without the title: "You finished 4th of 10". */
  readonly standing?: string;
  readonly organization?: MomentsOrganization;
  readonly next?: { readonly label: string; readonly href?: string };
}): MomentsMoment[] {
  if (input.outcome === "won") {
    return [
      moment({
        key: `league-won:${input.leagueId}`,
        kind: "league-won",
        title: `You won ${input.league}`,
        detail: "League champions.",
        subject: { type: "league", id: input.leagueId },
        occurredAt: input.occurredAt,
        organization: input.organization,
        next: input.next,
      }),
    ];
  }
  return [
    moment({
      key: `season-over:${input.leagueId}`,
      kind: "season-over",
      title: "Season complete",
      detail: [input.league, input.standing].filter(Boolean).join(". "),
      subject: { type: "season", id: input.leagueId },
      occurredAt: input.occurredAt,
      organization: input.organization,
      next: input.next,
    }),
  ];
}

// --- Rating ---------------------------------------------------------------------

export interface MomentsRatingEvent {
  /** When the rating moved. */
  readonly at: string;
  readonly before: number;
  readonly after: number;
}

/**
 * Rating milestones over a person's whole rating history, oldest first.
 * Crossing a whole number upward (once per number, ever) or a new personal
 * best, at most one personal best per seven days. Never on a drop. A junior's
 * rating moment is never shareable.
 */
export function momentsForRatingHistory(
  events: readonly MomentsRatingEvent[],
  options: { readonly personId: string; readonly isJunior: boolean },
): MomentsMoment[] {
  const ordered = [...events].sort(
    (left, right) => Date.parse(left.at) - Date.parse(right.at),
  );
  const moments: MomentsMoment[] = [];
  const crossed = new Set<number>();
  let best = Number.NEGATIVE_INFINITY;
  let lastShown = Number.NEGATIVE_INFINITY;
  const share = options.isJunior ? ("none" as const) : undefined;
  ordered.forEach((event, index) => {
    if (index === 0) best = event.before;
    const previousBest = best;
    best = Math.max(best, event.after);
    if (!(event.after > event.before)) return;
    const at = Date.parse(event.at);
    const whole = Math.floor(event.after);
    // A level-up: crossing a whole level from 3 to 7 on the way up. Six is
    // professional level.
    const crossing =
      whole >= 3 &&
      whole <= 7 &&
      whole > Math.floor(event.before) &&
      event.after > previousBest;
    const delta = event.after - event.before;
    if (crossing && !crossed.has(whole)) {
      crossed.add(whole);
      lastShown = at;
      const now = `Your Duna Rating is now ${rating(event.after)}, up ${rating(delta)}.`;
      moments.push(
        moment({
          key: `rating-milestone:whole:${whole}`,
          kind: "rating-milestone",
          title: whole === 6 ? "You're a Pro" : `Level ${whole} reached`,
          detail: whole === 6 ? `That's professional level. ${now}` : now,
          subject: { type: "rating", id: options.personId },
          occurredAt: event.at,
          share,
        }),
      );
      return;
    }
    if (
      event.after > previousBest &&
      index >= MOMENTS_BEST_MIN_RATED &&
      at - lastShown >= MOMENTS_BEST_THROTTLE_DAYS * DAY
    ) {
      lastShown = at;
      moments.push(
        moment({
          key: `rating-milestone:best:${momentsIsoWeek(new Date(at))}`,
          kind: "rating-milestone",
          title: `New personal best: ${rating(event.after)}`,
          detail: `Your highest rating yet, up ${rating(delta)}.`,
          subject: { type: "rating", id: options.personId },
          occurredAt: event.at,
          share,
        }),
      );
    }
  });
  return moments;
}

// --- Firsts, streaks, programs, membership, teams ------------------------------------

export function momentsForFirstMatch(input: {
  readonly matchId: string;
  readonly confirmed: boolean;
  readonly won: boolean;
  readonly occurredAt: string;
  readonly organization?: MomentsOrganization;
}): MomentsMoment[] {
  if (!input.confirmed) return [];
  return [
    moment({
      key: `first-match:${input.matchId}`,
      kind: "first-match",
      title: input.won ? "First match, first win" : "Your first match",
      detail: "It is on your record now. Every match after this builds it.",
      subject: { type: "match", id: input.matchId },
      occurredAt: input.occurredAt,
      organization: input.organization,
    }),
  ];
}

/**
 * How many ISO weeks in a row, ending with the week of `now`, hold at least
 * one of the dates.
 */
export function momentsActiveWeeks(dates: readonly Date[], now: Date): number {
  const weeks = new Set(dates.map((date) => momentsIsoWeek(date)));
  let count = 0;
  for (let cursor = now.getTime(); ; cursor -= 7 * DAY) {
    if (!weeks.has(momentsIsoWeek(new Date(cursor)))) break;
    count += 1;
  }
  return count;
}

/** 4, 8 and 12 active weeks in a row. Nothing in between. */
export function momentsForStreak(input: {
  readonly personId: string;
  readonly weeks: number;
  readonly occurredAt: string;
}): MomentsMoment[] {
  if (!(MOMENTS_STREAK_WEEKS as readonly number[]).includes(input.weeks)) {
    return [];
  }
  return [
    moment({
      key: `streak:${input.weeks}:${momentsIsoWeek(new Date(input.occurredAt))}`,
      kind: "streak",
      title: `${input.weeks} weeks in a row`,
      detail: `You have played every week for ${input.weeks} weeks.`,
      subject: { type: "streak", id: input.personId },
      occurredAt: input.occurredAt,
      size: input.weeks === 4 ? "puff" : "burst",
    }),
  ];
}

export function momentsForProgramFinished(input: {
  readonly programId: string;
  readonly program: string;
  readonly occurredAt: string;
  readonly organization?: MomentsOrganization;
  readonly next?: { readonly label: string; readonly href?: string };
}): MomentsMoment[] {
  return [
    moment({
      key: `program-finished:${input.programId}`,
      kind: "program-finished",
      title: "Program complete",
      detail: `You finished ${input.program}.`,
      subject: { type: "program", id: input.programId },
      occurredAt: input.occurredAt,
      organization: input.organization,
      next: input.next,
    }),
  ];
}

export function momentsForMembershipJoined(input: {
  readonly membershipId: string;
  readonly plan?: string;
  /** The club's own member number, when it has one. */
  readonly memberNumber?: string;
  readonly occurredAt: string;
  readonly organization: MomentsOrganization;
}): MomentsMoment[] {
  return [
    moment({
      key: `membership-joined:${input.membershipId}`,
      kind: "membership-joined",
      title: `Welcome to ${input.organization.name}`,
      detail: [
        input.plan ? `You are a ${input.plan} member.` : "You are a member.",
        input.memberNumber ? `Member ${input.memberNumber}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      subject: { type: "membership", id: input.membershipId },
      occurredAt: input.occurredAt,
      organization: input.organization,
    }),
  ];
}

/** The team reveal already exists; this is its kind and its quiet share. */
export function momentsForTeamMade(input: {
  readonly teamId: string;
  readonly team: string;
  readonly program?: string;
  readonly occurredAt: string;
  readonly organization?: MomentsOrganization;
}): MomentsMoment[] {
  return [
    moment({
      key: `team-made:${input.teamId}`,
      kind: "team-made",
      title: `You made ${input.team}`,
      detail: input.program ?? "",
      subject: { type: "team", id: input.teamId },
      occurredAt: input.occurredAt,
      organization: input.organization,
    }),
  ];
}

// --- Everyday and staff -------------------------------------------------------------

const EVERYDAY_SUBJECT = {
  "checked-in": "session",
  "booking-confirmed": "booking",
  "credits-added": "credits",
  "team-complete": "team",
  "pick-won": "pick",
  "first-film": "video",
} as const;

/** Small, in the moment, never a share card (a booking shares its invite). */
export function momentsForEveryday(input: {
  readonly kind: keyof typeof EVERYDAY_SUBJECT;
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  readonly occurredAt: string;
  readonly organization?: MomentsOrganization;
  readonly next?: { readonly label: string; readonly href?: string };
}): MomentsMoment[] {
  return [
    moment({
      key: `${input.kind}:${input.id}`,
      kind: input.kind,
      title: input.title,
      detail: input.detail ?? "",
      subject: { type: EVERYDAY_SUBJECT[input.kind], id: input.id },
      occurredAt: input.occurredAt,
      organization: input.organization,
      next: input.next,
    }),
  ];
}

const STAFF_SUBJECT = {
  "session-filled": "session",
  "first-paid-booking": "booking",
  "event-published": "event",
  "tournament-finished": "event",
  "player-rating-milestone": "person",
} as const;

/** Staff moments: a puff and no share. A player's milestone is a note. */
export function momentsForStaff(input: {
  readonly kind: keyof typeof STAFF_SUBJECT;
  readonly id: string;
  /** Tells apart moments about the same thing: the whole number reached. */
  readonly step?: string;
  readonly title: string;
  readonly detail?: string;
  readonly occurredAt: string;
  readonly organization?: MomentsOrganization;
  readonly next?: { readonly label: string; readonly href?: string };
}): MomentsMoment[] {
  return [
    moment({
      key: `${input.kind}:${input.id}${input.step ? `:${input.step}` : ""}`,
      kind: input.kind,
      title: input.title,
      detail: input.detail ?? "",
      subject: { type: STAFF_SUBJECT[input.kind], id: input.id },
      occurredAt: input.occurredAt,
      organization: input.organization,
      next: input.next,
    }),
  ];
}

/**
 * Money moving is never a moment: a payment, a refund, a cancellation or a
 * failure is told plainly where it happened, without celebration.
 */
export function momentsForTransaction(event: {
  readonly kind: "payment" | "refund" | "cancellation" | "failure";
}): null {
  void event;
  return null;
}

// --- Choosing what to show -------------------------------------------------------------

/** A first match stands in for that match's own win or loss moment. */
export function momentsDedupe(
  moments: readonly MomentsMoment[],
): MomentsMoment[] {
  const firsts = new Set(
    moments
      .filter((item) => item.kind === "first-match")
      .map((item) => item.subject.id),
  );
  const seen = new Set<string>();
  return moments.filter((item) => {
    if (seen.has(item.key)) return false;
    seen.add(item.key);
    return !(
      (item.kind === "match-won" || item.kind === "match-lost") &&
      firsts.has(item.subject.id)
    );
  });
}

/**
 * Pending: unseen, from the last 14 days, newest first, at most five.
 * Something seen once is never shown again.
 */
export function momentsSelectPending(
  moments: readonly MomentsMoment[],
  input: {
    readonly seen: ReadonlySet<string>;
    readonly now: Date;
    readonly subject?: { readonly type: string; readonly id: string };
  },
): MomentsMoment[] {
  const earliest = input.now.getTime() - MOMENTS_WINDOW_DAYS * DAY;
  return momentsDedupe(moments)
    .filter((item) => {
      const at = Date.parse(item.occurredAt);
      return (
        at >= earliest &&
        at <= input.now.getTime() &&
        !input.seen.has(item.key) &&
        (!input.subject ||
          (item.subject.type === input.subject.type &&
            item.subject.id === input.subject.id))
      );
    })
    .sort(
      (left, right) =>
        Date.parse(right.occurredAt) - Date.parse(left.occurredAt) ||
        left.key.localeCompare(right.key),
    )
    .slice(0, MOMENTS_PENDING_LIMIT);
}

/** May this moment have a share link at all? */
export function momentsShareable(item: Pick<MomentsMoment, "share">): boolean {
  return item.share !== "none";
}
