/**
 * Recruiting rules as data, and the one function that reads them.
 *
 * A rulebook covers one governing body, division and program for one school
 * year: from when a coach may do each thing (counted from the player's high
 * school class) and the published recruiting calendar. Every line names its
 * source. `recruitingStatus` answers "may this program do this with this
 * player today?" and never guesses: with no rulebook, a past season or a
 * missing class it answers `unknown`.
 *
 * This helps a coach plan. It does not replace the NCAA or NAIA manual or a
 * school's compliance office, and every screen says so.
 */
import type { GoverningBody, NcaaDivision, RecruitingProgram } from "./words";

export const RECRUITING_ACTIONS = [
  { value: "materials", label: "Send recruiting materials", group: "message" },
  {
    value: "messages",
    label: "Email, text and direct message",
    group: "message",
  },
  { value: "calls", label: "Phone and video calls", group: "message" },
  {
    value: "club",
    label: "Talk to the club coach about recruiting",
    group: "message",
  },
  {
    value: "evaluate",
    label: "Watch them play off campus",
    group: "in-person",
  },
  {
    value: "off-campus",
    label: "Talk in person off campus",
    group: "in-person",
  },
  {
    value: "unofficial-visit",
    label: "Host an unofficial visit",
    group: "visit",
  },
  { value: "official-visit", label: "Host an official visit", group: "visit" },
] as const;
export type RecruitingAction = (typeof RECRUITING_ACTIONS)[number]["value"];

export type RecruitingPeriodKind = "contact" | "evaluation" | "quiet" | "dead";

/** When an action opens for one class. */
export type RuleOpening =
  | { readonly kind: "any-time" }
  | {
      /** Month and day, `yearsBefore` the graduation year. */
      readonly kind: "from";
      readonly month: number;
      readonly day: number;
      readonly yearsBefore: number;
    }
  | { readonly kind: "unknown" };

export interface RuleSource {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly publisher: string;
  /** The date printed on the document, when it has one. */
  readonly updated?: string;
  /** `official` is the governing body's own page or document. */
  readonly standing: "official" | "secondary";
}

export interface RecruitingRule {
  readonly action: RecruitingAction;
  readonly opens: RuleOpening;
  readonly note?: string;
  readonly sourceId?: string;
}

export interface RecruitingPeriod {
  readonly kind: RecruitingPeriodKind;
  /** ISO dates, both inclusive. */
  readonly start: string;
  readonly end: string;
  readonly note?: string;
}

export interface RecruitingRulebook {
  readonly key: string;
  readonly body: GoverningBody;
  readonly division?: NcaaDivision;
  readonly program: RecruitingProgram;
  /** The dates it speaks for, both inclusive. */
  readonly seasonStart: string;
  readonly seasonEnd: string;
  readonly rules: readonly RecruitingRule[];
  /** `none`: the body publishes no calendar for this program. */
  readonly calendar: "published" | "none" | "not-found";
  readonly periods: readonly RecruitingPeriod[];
  readonly calendarSourceId?: string;
  readonly notes: readonly string[];
  readonly sources: readonly RuleSource[];
  /** When a person last checked it against the sources. */
  readonly checkedOn: string;
}

export function rulebookKey(input: {
  readonly body: GoverningBody;
  readonly division?: NcaaDivision;
  readonly program: RecruitingProgram;
}): string {
  return [input.body, input.division?.toLowerCase(), input.program]
    .filter(Boolean)
    .join("-");
}

const day = (value: Date) => value.toISOString().slice(0, 10);

/** The date an action opens for a class, or undefined when it always is. */
export function openingDate(
  opens: RuleOpening,
  gradYear: number,
): string | undefined {
  if (opens.kind !== "from") return undefined;
  return `${gradYear - opens.yearsBefore}-${String(opens.month).padStart(2, "0")}-${String(opens.day).padStart(2, "0")}`;
}

/**
 * The period in force on a date. Calendars print exceptions inside a longer
 * period, so the shortest one that covers the date wins, and a dead period
 * wins a tie.
 */
export function periodOn(
  rulebook: Pick<RecruitingRulebook, "periods">,
  on: Date | string,
): RecruitingPeriod | undefined {
  const date = typeof on === "string" ? on : day(on);
  const length = (period: RecruitingPeriod) =>
    Date.parse(period.end) - Date.parse(period.start);
  return [...rulebook.periods]
    .filter((period) => period.start <= date && date <= period.end)
    .sort(
      (a, b) =>
        length(a) - length(b) ||
        Number(b.kind === "dead") - Number(a.kind === "dead"),
    )[0];
}

/**
 * The season that speaks for a date. Duna can hold this season and the next
 * at once, so that new dates never replace the ones still in force. Between
 * seasons it is the last one that started, which then answers `unknown`.
 */
export function seasonOn(
  seasons: readonly RecruitingRulebook[] | undefined,
  on: Date | string,
): RecruitingRulebook | undefined {
  const date = typeof on === "string" ? on : day(on);
  const newestFirst = [...(seasons ?? [])].sort((a, b) =>
    b.seasonStart.localeCompare(a.seasonStart),
  );
  return (
    newestFirst.find(
      (item) => item.seasonStart <= date && date <= item.seasonEnd,
    ) ??
    newestFirst.find((item) => item.seasonStart <= date) ??
    newestFirst.at(-1)
  );
}

/** The first season that starts after another one ends. */
export function seasonAfter(
  seasons: readonly RecruitingRulebook[] | undefined,
  book: RecruitingRulebook,
): RecruitingRulebook | undefined {
  return [...(seasons ?? [])]
    .filter((item) => item.seasonStart > book.seasonEnd)
    .sort((a, b) => a.seasonStart.localeCompare(b.seasonStart))[0];
}

/** The next day the period changes after a date, into the next season too. */
export function nextPeriodChange(
  rulebook: RecruitingRulebook,
  on: Date | string,
  upcoming?: RecruitingRulebook,
): { readonly date: string; readonly period?: RecruitingPeriod } | undefined {
  const date = typeof on === "string" ? on : day(on);
  const now = periodOn(rulebook, date);
  const plusOne = (value: string) =>
    day(new Date(Date.parse(`${value}T00:00:00Z`) + 86_400_000));
  // Two seasons read as one only when nothing lies between them.
  const joined =
    upcoming && plusOne(rulebook.seasonEnd) === upcoming.seasonStart
      ? upcoming
      : undefined;
  const periods = [...rulebook.periods, ...(joined?.periods ?? [])];
  const end = joined?.seasonEnd ?? rulebook.seasonEnd;
  const edges = periods
    .flatMap((period) => [period.start, plusOne(period.end)])
    .filter((edge) => edge > date && edge <= end)
    .sort();
  for (const edge of edges) {
    const period = periodOn({ periods }, edge);
    if (period?.kind !== now?.kind) {
      return { date: edge, ...(period ? { period } : {}) };
    }
  }
  return undefined;
}

export type RecruitingActionState = "open" | "closed" | "check" | "unknown";

export interface RecruitingActionStatus {
  readonly action: RecruitingAction;
  readonly state: RecruitingActionState;
  /** ISO date it opens for this class, when it is closed by class. */
  readonly opensOn?: string;
  /** What decided it. */
  readonly because: "class" | "period" | "rule" | "no-rules";
  readonly period?: RecruitingPeriodKind;
  readonly note?: string;
  readonly sourceId?: string;
}

/** What each period stops, whatever the player's class. */
const stoppedBy: Readonly<
  Record<RecruitingPeriodKind, readonly RecruitingAction[]>
> = {
  contact: [],
  evaluation: ["off-campus"],
  quiet: ["off-campus", "evaluate"],
  dead: ["off-campus", "evaluate", "official-visit", "unofficial-visit"],
};
const inPerson: readonly RecruitingAction[] = [
  "off-campus",
  "evaluate",
  "official-visit",
  "unofficial-visit",
];

export function recruitingStatus(input: {
  readonly rulebook: RecruitingRulebook | undefined;
  readonly gradYear: number | undefined;
  readonly on: Date | string;
}): readonly RecruitingActionStatus[] {
  const { rulebook, gradYear } = input;
  const date = typeof input.on === "string" ? input.on : day(input.on);
  const inSeason =
    rulebook && rulebook.seasonStart <= date && date <= rulebook.seasonEnd;
  if (!rulebook || !inSeason) {
    return RECRUITING_ACTIONS.map(({ value }) => ({
      action: value,
      state: "unknown",
      because: "no-rules",
    }));
  }
  const period = periodOn(rulebook, date);
  return RECRUITING_ACTIONS.map(({ value: action }) => {
    const rule = rulebook.rules.find((item) => item.action === action);
    const shared = {
      action,
      ...(rule?.note ? { note: rule.note } : {}),
      ...(rule?.sourceId ? { sourceId: rule.sourceId } : {}),
    };
    if (!rule || rule.opens.kind === "unknown") {
      return { ...shared, state: "unknown", because: "rule" };
    }
    if (rule.opens.kind === "from") {
      if (!gradYear) return { ...shared, state: "unknown", because: "class" };
      const opensOn = openingDate(rule.opens, gradYear)!;
      if (date < opensOn) {
        return { ...shared, state: "closed", because: "class", opensOn };
      }
    }
    if (period && stoppedBy[period.kind].includes(action)) {
      return {
        ...shared,
        state: "closed",
        because: "period",
        period: period.kind,
        ...(period.note ? { note: period.note } : {}),
      };
    }
    // A calendar exists but Duna has not got it: in person needs a check.
    if (rulebook.calendar === "not-found" && inPerson.includes(action)) {
      return { ...shared, state: "check", because: "period" };
    }
    return { ...shared, state: "open", because: "rule" };
  });
}

/**
 * Whether a program may tell this player it is interested. Until then Duna
 * must not carry the message either: the player and their club see a count
 * and never a name. Unknown is treated as not yet.
 */
export function mayNameInterest(input: {
  readonly rulebook: RecruitingRulebook | undefined;
  readonly gradYear: number | undefined;
  readonly on: Date | string;
}): boolean {
  return recruitingStatus(input).some(
    (item) => item.action === "messages" && item.state === "open",
  );
}
