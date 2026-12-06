/**
 * The event setup's Duna Live settings (H-LIVE-2): who can enter (the
 * event's rule and each division's override), who may keep score, and prize
 * money per division. Pure: the draft's shape, what is still wrong with it,
 * the sentences the steps and the review show, and what each save sends to
 * `operator.live.setEntryAccess`, `setScoreAccess`, `setDivisionPrizes` and
 * (LIVE-FINISH) `setSpectatorCourts`.
 *
 * Money: a fixed prize is an amount the person types. The prize pool, the
 * amount per place of a percentage prize and "projected at N entries" are
 * never worked out here: they are shown from the server's answer once the
 * event is saved (docs/product/money-visibility.md).
 */
import type { PrizeInput, ScoreAccess, StreamSetting } from "./live-words";
import {
  placeRangeWords,
  SCORE_ACCESS,
  streamSettingWords,
} from "./live-words";

export interface StudioEntryRule {
  readonly access: "everyone" | "members_only";
  /** Membership plans it is narrowed to; empty for any of the club's. */
  readonly tierIds: readonly string[];
  readonly teamRule: "every_player" | "captain_only";
}

export interface StudioPrizePlace {
  readonly from: number;
  readonly to: number;
  /** Fixed: what each team finishing in the row gets, in cents. */
  readonly amountMinor: number | null;
  /** Percentage: the row's share of the pool, in percent. */
  readonly percent: number | null;
}

export interface StudioPrize {
  readonly mode: "none" | "fixed" | "percent_of_fees";
  /** Percentage: the share of the division's entry fees, in percent. */
  readonly poolPercent: number | null;
  readonly places: readonly StudioPrizePlace[];
}

export interface StudioLiveDivision {
  /** Absent: the division follows the event's rule. */
  readonly entry?: StudioEntryRule;
  readonly prize?: StudioPrize;
}

export interface StudioLive {
  readonly scoreAccess: ScoreAccess;
  /** STREAMS. Absent in a draft made before streams: read as "on". */
  readonly streams?: StreamSetting;
  /**
   * LIVE-FINISH. Whether signed-out visitors see court numbers. Absent in a
   * draft made before the setting: read as the server's default, shown.
   */
  readonly spectatorCourts?: boolean;
  readonly entry: StudioEntryRule;
  /** By the division's key in the draft. */
  readonly divisions: Readonly<Record<string, StudioLiveDivision>>;
}

export const EVERYONE: StudioEntryRule = {
  access: "everyone",
  tierIds: [],
  teamRule: "every_player",
};

export const NO_PRIZE: StudioPrize = {
  mode: "none",
  poolPercent: null,
  places: [],
};

/** The server's defaults: anyone signed in keeps score, everyone can enter. */
export const DEFAULT_LIVE: StudioLive = {
  scoreAccess: "anyone_signed_in",
  entry: EVERYONE,
  divisions: {},
};

export const liveOf = (draft: { readonly live?: StudioLive }): StudioLive =>
  draft.live ?? DEFAULT_LIVE;

/** Who may add streams, as the draft holds it (the server's default: on). */
export const streamsOf = (live: StudioLive): StreamSetting =>
  live.streams ?? "on";

/** Whether spectators see court numbers, as the draft holds it (default: yes). */
export const spectatorCourtsOf = (live: StudioLive): boolean =>
  live.spectatorCourts ?? true;

/** What the choice does, in the one sentence every surface uses. */
export const spectatorCourtsWords = (visible: boolean): string =>
  visible
    ? "Signed-out visitors will see court numbers. Players and staff always do."
    : "Signed-out visitors won't see court numbers. Players and staff always do.";

export const divisionLive = (
  live: StudioLive,
  key: string,
): StudioLiveDivision => live.divisions[key] ?? {};

/** The rule a division follows: its own, else the event's. */
export const entryRuleOf = (live: StudioLive, key: string): StudioEntryRule =>
  live.divisions[key]?.entry ?? live.entry;

export const prizeOf = (live: StudioLive, key: string): StudioPrize =>
  live.divisions[key]?.prize ?? NO_PRIZE;

export function withDivisionLive(
  live: StudioLive,
  key: string,
  change: (current: StudioLiveDivision) => StudioLiveDivision,
): StudioLive {
  return {
    ...live,
    divisions: { ...live.divisions, [key]: change(divisionLive(live, key)) },
  };
}

/** The places a new prize table starts with: 1st, 2nd and a shared 3rd–4th. */
export const STARTING_PLACES: readonly StudioPrizePlace[] = [
  { from: 1, to: 1, amountMinor: null, percent: 50 },
  { from: 2, to: 2, amountMinor: null, percent: 30 },
  { from: 3, to: 4, amountMinor: null, percent: 20 },
];

/** The next row after the last one: the place that follows on. */
export function nextPlace(
  places: readonly StudioPrizePlace[],
): StudioPrizePlace {
  const from = (places.at(-1)?.to ?? 0) + 1;
  return { from, to: from, amountMinor: null, percent: 0 };
}

/**
 * Rows follow on from 1st without a gap: when a row's last place changes,
 * every row after it moves to start where the one before ends.
 */
export function reflowPlaces(
  places: readonly StudioPrizePlace[],
): StudioPrizePlace[] {
  let next = 1;
  return places.map((place) => {
    const width = Math.max(0, place.to - place.from);
    const row = { ...place, from: next, to: next + width };
    next = row.to + 1;
    return row;
  });
}

/** The percentages add up to this, live as the person types. */
export function percentTotal(places: readonly StudioPrizePlace[]): number {
  // Hundredths of a percent, so 33.33 + 33.33 + 33.34 is exactly 100.
  return (
    places.reduce(
      (sum, place) => sum + Math.round((place.percent ?? 0) * 100),
      0,
    ) / 100
  );
}

/**
 * A junior division by the server's rule that the setup can see: the
 * division has an age cap. (The server also refuses a division a junior has
 * entered, and every division of a juniors event; it says so when asked.)
 */
export function isJuniorDivision(division: {
  readonly age: { readonly enabled: boolean; readonly maximum: number | null };
}): boolean {
  return division.age.enabled && division.age.maximum !== null;
}

export const JUNIOR_PRIZE_WORDS =
  "Prize money is for adult divisions only: this division has an age cap.";

/** What is wrong with a prize as typed, in a sentence; nothing when it can be saved. */
export function prizeProblem(prize: StudioPrize): string | undefined {
  if (prize.mode === "none") return undefined;
  if (prize.places.length === 0) return "Add at least one place.";
  if (prize.places.some((place) => place.to < place.from))
    return "A row's last place can't come before its first.";
  if (prize.mode === "fixed") {
    if (prize.places.some((place) => place.amountMinor === null))
      return "Enter an amount for every place.";
    if (prize.places.every((place) => (place.amountMinor ?? 0) === 0))
      return "Enter an amount above zero for at least one place.";
    return undefined;
  }
  if (
    prize.poolPercent === null ||
    prize.poolPercent <= 0 ||
    prize.poolPercent > 100
  )
    return "Say what share of the entry fees is paid out, from 1 to 100 percent.";
  if (prize.places.some((place) => place.percent === null))
    return "Enter a percentage for every place.";
  const total = percentTotal(prize.places);
  if (total !== 100)
    return `The places add up to ${total}%. They must add up to 100%.`;
  return undefined;
}

/** What `setDivisionPrizes` takes. Call only when `prizeProblem` is empty. */
export function toPrizeInput(prize: StudioPrize): PrizeInput {
  if (prize.mode === "fixed")
    return {
      mode: "fixed",
      places: prize.places.map((place) => ({
        from: place.from,
        to: place.to,
        amountMinor: place.amountMinor ?? 0,
      })),
    };
  if (prize.mode === "percent_of_fees")
    return {
      mode: "percent_of_fees",
      poolShareBps: Math.round((prize.poolPercent ?? 0) * 100),
      places: prize.places.map((place) => ({
        from: place.from,
        to: place.to,
        shareBps: Math.round((place.percent ?? 0) * 100),
      })),
    };
  return { mode: "none" };
}

/** A saved division's prize as the editor holds it. */
export function prizeFromServer(saved: {
  readonly mode: "none" | "fixed" | "percent_of_fees";
  readonly poolShareBps?: number;
  readonly table: readonly {
    readonly from: number;
    readonly to: number;
    readonly amountMinor: number;
    readonly shareBps?: number;
  }[];
}): StudioPrize {
  if (saved.mode === "none") return NO_PRIZE;
  return {
    mode: saved.mode,
    poolPercent:
      saved.poolShareBps !== undefined ? saved.poolShareBps / 100 : null,
    places: saved.table.map((row) => ({
      from: row.from,
      to: row.to,
      amountMinor: saved.mode === "fixed" ? row.amountMinor : null,
      percent: row.shareBps !== undefined ? row.shareBps / 100 : null,
    })),
  };
}

/**
 * What Duna holds for a saved event, in the draft's shape: the event's
 * rule, each division's override (none when it follows the event) and its
 * prize. Divisions are matched by their saved id.
 */
export function liveFromServer(input: {
  readonly scoreAccess: ScoreAccess;
  readonly streams?: StreamSetting;
  readonly spectatorCourts?: boolean;
  readonly entry: {
    readonly event: Omit<StudioEntryRule, "tierIds"> & {
      readonly tierIds: readonly string[];
    };
    readonly divisions: readonly (Omit<StudioEntryRule, "tierIds"> & {
      readonly divisionId: string;
      readonly inherited: boolean;
      readonly tierIds: readonly string[];
    })[];
  };
  readonly prizes: readonly (Parameters<typeof prizeFromServer>[0] & {
    readonly divisionId: string;
  })[];
  readonly divisions: readonly { readonly key: string; readonly id?: string }[];
}): StudioLive {
  const rule = (from: StudioEntryRule): StudioEntryRule => ({
    access: from.access,
    tierIds: [...from.tierIds],
    teamRule: from.teamRule,
  });
  return {
    scoreAccess: input.scoreAccess,
    streams: input.streams ?? "on",
    ...(input.spectatorCourts !== undefined
      ? { spectatorCourts: input.spectatorCourts }
      : {}),
    entry: rule(input.entry.event),
    divisions: Object.fromEntries(
      input.divisions.flatMap((division) => {
        if (!division.id) return [];
        const entry = input.entry.divisions.find(
          (candidate) => candidate.divisionId === division.id,
        );
        const prize = input.prizes.find(
          (candidate) => candidate.divisionId === division.id,
        );
        const held: StudioLiveDivision = {
          ...(entry && !entry.inherited ? { entry: rule(entry) } : {}),
          ...(prize && prize.mode !== "none"
            ? { prize: prizeFromServer(prize) }
            : {}),
        };
        return Object.keys(held).length ? [[division.key, held] as const] : [];
      }),
    ),
  };
}

const sameRule = (
  a: StudioEntryRule | undefined,
  b: StudioEntryRule | undefined,
) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.access === b.access &&
    a.teamRule === b.teamRule &&
    [...a.tierIds].sort().join() === [...b.tierIds].sort().join());

export const samePrize = (a: StudioPrize, b: StudioPrize) =>
  JSON.stringify(toPrizeInput(a)) === JSON.stringify(toPrizeInput(b));

export interface LiveChanges {
  readonly scoreAccess?: ScoreAccess;
  readonly streams?: StreamSetting;
  readonly spectatorCourts?: boolean;
  readonly entry?: StudioEntryRule;
  readonly divisions: readonly {
    readonly key: string;
    readonly divisionId: string;
    /** `inherit`: the division follows the event's rule again. */
    readonly entry?: StudioEntryRule | "inherit";
    readonly prize?: PrizeInput;
  }[];
}

/**
 * What a save sends: only what differs from what Duna holds. A division
 * that is not saved yet (no id) waits for the next save. A junior division
 * and a prize with something still wrong send no prize; nor does a person
 * who may not set prizes.
 */
export function liveChanges(input: {
  readonly live: StudioLive;
  readonly saved: StudioLive;
  readonly divisions: readonly {
    readonly key: string;
    readonly id?: string;
    readonly age: {
      readonly enabled: boolean;
      readonly maximum: number | null;
    };
  }[];
  readonly canSetPrizes: boolean;
}): LiveChanges {
  const { live, saved } = input;
  return {
    ...(live.scoreAccess !== saved.scoreAccess
      ? { scoreAccess: live.scoreAccess }
      : {}),
    ...(streamsOf(live) !== streamsOf(saved)
      ? { streams: streamsOf(live) }
      : {}),
    ...(spectatorCourtsOf(live) !== spectatorCourtsOf(saved)
      ? { spectatorCourts: spectatorCourtsOf(live) }
      : {}),
    ...(sameRule(live.entry, saved.entry) ? {} : { entry: live.entry }),
    divisions: input.divisions.flatMap((division) => {
      if (!division.id) return [];
      const now = divisionLive(live, division.key);
      const before = divisionLive(saved, division.key);
      const prize = now.prize ?? NO_PRIZE;
      const prizeChanged =
        input.canSetPrizes &&
        !samePrize(prize, before.prize ?? NO_PRIZE) &&
        !prizeProblem(prize) &&
        (prize.mode === "none" || !isJuniorDivision(division));
      const entryChanged = !sameRule(now.entry, before.entry);
      if (!prizeChanged && !entryChanged) return [];
      return [
        {
          key: division.key,
          divisionId: division.id,
          ...(entryChanged ? { entry: now.entry ?? ("inherit" as const) } : {}),
          ...(prizeChanged ? { prize: toPrizeInput(prize) } : {}),
        },
      ];
    }),
  };
}

export const hasLiveChanges = (changes: LiveChanges) =>
  changes.scoreAccess !== undefined ||
  changes.streams !== undefined ||
  changes.spectatorCourts !== undefined ||
  changes.entry !== undefined ||
  changes.divisions.length > 0;

/* ───────────────────────────── The words ───────────────────────────── */

/** "Members only: Founders, every player" / "Everyone". */
export function entryRuleWords(
  rule: StudioEntryRule,
  memberships: readonly { readonly id: string; readonly name: string }[],
): string {
  if (rule.access === "everyone") return "Everyone";
  const names = rule.tierIds
    .map((id) => memberships.find((tier) => tier.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  const plans =
    rule.tierIds.length === 0
      ? "any membership"
      : names.length === rule.tierIds.length
        ? names.join(", ")
        : `${rule.tierIds.length} chosen ${rule.tierIds.length === 1 ? "plan" : "plans"}`;
  return `Members only: ${plans}, ${rule.teamRule === "captain_only" ? "the captain" : "every player"}`;
}

/** The prize as typed, in a sentence. Amounts are formatted by the caller. */
export function prizeWords(
  prize: StudioPrize,
  money: (minor: number) => string,
): string {
  if (prize.mode === "none") return "No prize money";
  if (prize.mode === "fixed")
    return prize.places
      .map(
        (place) =>
          `${placeRangeWords(place.from, place.to)} ${place.amountMinor === null ? "to set" : money(place.amountMinor)}${place.to > place.from ? " each" : ""}`,
      )
      .join(", ");
  return `${prize.poolPercent ?? 0}% of entry fees: ${prize.places
    .map(
      (place) =>
        `${placeRangeWords(place.from, place.to)} ${place.percent ?? 0}%`,
    )
    .join(", ")}`;
}

export const scoreAccessWords = (access: ScoreAccess) =>
  SCORE_ACCESS.find((option) => option.value === access)?.label ?? access;

export interface LiveReviewLine {
  readonly id: string;
  readonly state: "blocked" | "note" | "ready";
  readonly words: string;
  /** The field a fix-it action goes to. */
  readonly field?: string;
  readonly step: "divisions" | "registration";
  /** One press: take the prize money off this division. */
  readonly removePrizeKey?: string;
}

/**
 * The review's lines for who can enter and prize money, with a fix row for
 * each division whose prize can't be saved (it became a junior division,
 * or its table has something wrong).
 */
export function liveReview(input: {
  readonly live: StudioLive;
  readonly divisions: readonly {
    readonly key: string;
    readonly name: string;
    readonly age: {
      readonly enabled: boolean;
      readonly maximum: number | null;
    };
  }[];
  readonly memberships: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  readonly money: (minor: number) => string;
}): readonly LiveReviewLine[] {
  const { live } = input;
  const lines: LiveReviewLine[] = [];
  const overrides = input.divisions.filter(
    (division) => divisionLive(live, division.key).entry,
  );
  lines.push({
    id: "live.entry",
    state: "ready",
    step: "registration",
    field: "live.entry",
    words: `Who can enter: ${entryRuleWords(live.entry, input.memberships)}${
      overrides.length
        ? `. ${overrides
            .map(
              (division, index) =>
                `${division.name.trim() || `Division ${index + 1}`}: ${entryRuleWords(entryRuleOf(live, division.key), input.memberships)}`,
            )
            .join(". ")}`
        : ""
    }.`,
  });
  lines.push({
    id: "live.scoreAccess",
    state: "ready",
    step: "registration",
    field: "live.scoreAccess",
    words: `Who may keep score: ${scoreAccessWords(live.scoreAccess)}.`,
  });
  lines.push({
    id: "live.streams",
    state: "ready",
    step: "registration",
    field: "live.streams",
    words: `Streams on matches: ${streamSettingWords(streamsOf(live))}.`,
  });
  lines.push({
    id: "live.spectatorCourts",
    state: "ready",
    step: "registration",
    field: "live.spectatorCourts",
    words: spectatorCourtsOf(live)
      ? "Spectators see court numbers."
      : "Spectators don't see court numbers: only players, guardians and staff do.",
  });
  input.divisions.forEach((division, index) => {
    const prize = prizeOf(live, division.key);
    if (prize.mode === "none") return;
    const name = division.name.trim() || `Division ${index + 1}`;
    const field = `divisions.${index}.prize`;
    if (isJuniorDivision(division)) {
      lines.push({
        id: `live.prize.${division.key}`,
        state: "blocked",
        step: "divisions",
        field,
        removePrizeKey: division.key,
        words: `${name} has prize money and now has an age cap. Prize money is for adult divisions only: remove the age cap, or remove the prize money.`,
      });
      return;
    }
    const problem = prizeProblem(prize);
    lines.push(
      problem
        ? {
            id: `live.prize.${division.key}`,
            state: "blocked",
            step: "divisions",
            field,
            words: `${name} prize money: ${problem}`,
          }
        : {
            id: `live.prize.${division.key}`,
            state: "ready",
            step: "divisions",
            field,
            words: `${name} prize money: ${prizeWords(prize, input.money)}. The club pays winners itself.`,
          },
    );
  });
  return lines;
}
