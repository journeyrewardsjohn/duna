import {
  RECRUITING_ACTIONS,
  type RecruitingPeriod,
  type RecruitingRulebook,
  type RuleOpening,
} from "@duna/core/recruiting";
import { calendarDay, recruitingPeriods } from "@duna/ui/tideline";

/** One thing a proposal would change, so that a person can check it. */
export interface RuleChange {
  readonly what: string;
  readonly before?: string;
  readonly after?: string;
}

const month = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

/** "June 15, 2 years before graduating", whatever the class. */
export function openingWords(opens: RuleOpening | undefined): string {
  if (!opens || opens.kind === "unknown") return "Not known";
  if (opens.kind === "any-time") return "Any time";
  const date = month.format(Date.UTC(2024, opens.month - 1, opens.day));
  if (!opens.yearsBefore) return `${date} of the graduation year`;
  return `${date}, ${opens.yearsBefore} ${opens.yearsBefore === 1 ? "year" : "years"} before the graduation year`;
}

const calendars = {
  published: "Published",
  none: "The association publishes none",
  "not-found": "Not found",
} as const;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const periodKey = (row: RecruitingPeriod) =>
  [row.kind, row.start, row.end].join("|");
const periodWords = (row: RecruitingPeriod) =>
  row.start === row.end
    ? calendarDay(row.start)
    : `${calendarDay(row.start)} to ${calendarDay(row.end)}`;

/**
 * Every difference between the rules in force and a proposal. Approving
 * replaces the whole rulebook, so nothing that differs may go unsaid.
 */
export function ruleChanges(
  current: RecruitingRulebook | undefined,
  proposed: RecruitingRulebook,
): readonly RuleChange[] {
  const changes: RuleChange[] = [];
  const compare = (what: string, before?: string, after?: string) => {
    if ((before ?? "") !== (after ?? "")) changes.push({ what, before, after });
  };
  const season = (book: RecruitingRulebook) =>
    `${calendarDay(book.seasonStart)} to ${calendarDay(book.seasonEnd)}`;
  compare("Season", current && season(current), season(proposed));
  for (const { value, label } of RECRUITING_ACTIONS) {
    const before = current?.rules.find((rule) => rule.action === value);
    const after = proposed.rules.find((rule) => rule.action === value);
    compare(
      label,
      current && openingWords(before?.opens),
      openingWords(after?.opens),
    );
    compare(`${label}: note`, before?.note, after?.note);
  }
  compare(
    "Calendar",
    current && calendars[current.calendar],
    calendars[proposed.calendar],
  );
  const old = new Map(current?.periods.map((row) => [periodKey(row), row]));
  const next = new Map(proposed.periods.map((row) => [periodKey(row), row]));
  for (const [key, row] of old) {
    const { label } = recruitingPeriods[row.kind];
    if (!next.has(key)) changes.push({ what: label, before: periodWords(row) });
    else compare(`${label}: note`, row.note, next.get(key)?.note);
  }
  for (const [key, row] of next) {
    if (!old.has(key)) {
      changes.push({
        what: recruitingPeriods[row.kind].label,
        after: periodWords(row),
      });
    }
  }
  for (const note of current?.notes ?? []) {
    if (!proposed.notes.includes(note)) {
      changes.push({ what: "Note", before: note });
    }
  }
  for (const note of proposed.notes) {
    if (!current?.notes.includes(note)) {
      changes.push({ what: "Note", after: note });
    }
  }
  const urls = (book?: RecruitingRulebook) =>
    book?.sources.map((source) => source.url).sort();
  if (!same(urls(current), urls(proposed))) {
    compare(
      "Sources",
      current?.sources.map((source) => source.title).join(", "),
      proposed.sources.map((source) => source.title).join(", "),
    );
  }
  return changes;
}
