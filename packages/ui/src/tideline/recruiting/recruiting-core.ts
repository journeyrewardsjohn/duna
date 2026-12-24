/**
 * Recruiting in words and lengths: pure, shared by HQ, the website and the
 * player's screens.
 */
import type {
  RecruitingActionStatus,
  RecruitingPeriod,
  RecruitingPeriodKind,
} from "@duna/core/recruiting";

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** Millimetres as feet and inches: 1854 is `6'1"`. */
export function feetInches(mm: number): string {
  const inches = Math.round(mm / 25.4);
  return `${Math.floor(inches / 12)}'${inches % 12}"`;
}

/**
 * A length as people type it, in millimetres: `6'1"`, "6-1", "6 ft 1 in",
 * `73"`, "185 cm", "1.85 m". A bare number up to 140 is inches, more is
 * centimetres. Undefined when it is none of these.
 */
export function parseLength(text: string): number | undefined {
  const value = text
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201c\u201d\u2033]/g, '"')
    .replace(/''/g, '"');
  const metric = /^(\d+(?:[.,]\d+)?)\s*(mm|cm|m)$/.exec(value);
  if (metric) {
    const amount = Number(metric[1]!.replace(",", "."));
    return Math.round(amount * { mm: 1, cm: 10, m: 1000 }[metric[2]!]!);
  }
  const feet =
    /^(\d{1,2})\s*(?:'|-|\s|ft\.?|feet)\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:"|in\.?|inches)?)?$/.exec(
      value,
    );
  if (feet) {
    const inches = Number(feet[2] ?? 0);
    return inches < 12
      ? Math.round((Number(feet[1]) * 12 + inches) * 25.4)
      : undefined;
  }
  const inches = /^(\d+(?:\.\d+)?)\s*(?:"|in\.?|inches)$/.exec(value);
  if (inches) return Math.round(Number(inches[1]) * 25.4);
  const bare = /^\d{2,3}(?:\.\d+)?$/.test(value) ? Number(value) : undefined;
  if (bare === undefined) return undefined;
  return Math.round(bare <= 140 ? bare * 25.4 : bare * 10);
}

/** A calendar day in words: "June 15, 2027". It has no time zone. */
export function calendarDay(iso: string, style: "long" | "short" = "long") {
  return new Intl.DateTimeFormat("en-US", {
    month: style === "long" ? "long" : "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(at(iso));
}

export const recruitingPeriods: Readonly<
  Record<
    RecruitingPeriodKind,
    { readonly label: string; readonly means: string }
  >
> = {
  contact: {
    label: "Contact period",
    means: "Coaches may watch and talk to players in person.",
  },
  evaluation: {
    label: "Evaluation period",
    means: "Coaches may watch players, with no talks in person off campus.",
  },
  quiet: {
    label: "Quiet period",
    means: "Coaches may talk to players in person on their own campus only.",
  },
  dead: {
    label: "Dead period",
    means: "No watching and no talks in person, on or off campus.",
  },
};

/** One action today, in a few words. */
export function actionWords(
  status: Pick<
    RecruitingActionStatus,
    "state" | "because" | "opensOn" | "period"
  >,
): string {
  if (status.state === "open") return "Open now";
  if (status.state === "check") return "Check with compliance";
  if (status.state === "unknown") {
    return status.because === "class"
      ? "Needs the graduation year"
      : "Not known yet";
  }
  if (status.opensOn) return `Opens ${calendarDay(status.opensOn)}`;
  return status.period
    ? `Closed: ${recruitingPeriods[status.period].label.toLowerCase()}`
    : "Not allowed";
}

export interface SeasonPart {
  readonly kind: RecruitingPeriodKind | "none";
  readonly start: string;
  /** Inclusive. */
  readonly end: string;
  readonly days: number;
}

/**
 * A season as parts that follow each other. Calendars print exceptions
 * inside longer periods, so the shortest period that covers a day wins and a
 * dead period wins a tie, as `periodOn` decides.
 */
export function seasonParts(input: {
  readonly start: string;
  readonly end: string;
  readonly periods: readonly RecruitingPeriod[];
}): readonly SeasonPart[] {
  const parts: { kind: SeasonPart["kind"]; from: number; to: number }[] = [];
  const rows = input.periods
    .map((period) => ({
      kind: period.kind,
      from: at(period.start),
      to: at(period.end),
    }))
    .sort(
      (a, b) =>
        a.to - a.from - (b.to - b.from) ||
        Number(b.kind === "dead") - Number(a.kind === "dead"),
    );
  for (let day = at(input.start); day <= at(input.end); day += DAY) {
    const kind =
      rows.find((row) => row.from <= day && day <= row.to)?.kind ?? "none";
    const last = parts.at(-1);
    if (last?.kind === kind) last.to = day;
    else parts.push({ kind, from: day, to: day });
  }
  return parts.map((part) => ({
    kind: part.kind,
    start: new Date(part.from).toISOString().slice(0, 10),
    end: new Date(part.to).toISOString().slice(0, 10),
    days: Math.round((part.to - part.from) / DAY) + 1,
  }));
}

/** How far through a season a day is, 0 to 1; undefined outside it. */
export function seasonPlace(
  season: { readonly start: string; readonly end: string },
  day: string,
): number | undefined {
  const from = at(season.start);
  const to = at(season.end) + DAY;
  const now = at(day);
  return now < from || now >= to ? undefined : (now - from) / (to - from);
}

/** The first of each month inside a season, for the ruler. */
export function seasonMonths(season: {
  readonly start: string;
  readonly end: string;
}): readonly { readonly label: string; readonly place: number }[] {
  const months: { label: string; place: number }[] = [];
  const first = new Date(at(season.start));
  for (let step = 0; step < 14; step += 1) {
    const month = Date.UTC(
      first.getUTCFullYear(),
      first.getUTCMonth() + step,
      1,
    );
    const place = seasonPlace(season, new Date(month).toISOString());
    if (place === undefined) continue;
    months.push({
      place,
      label: new Intl.DateTimeFormat("en-US", {
        month: "short",
        timeZone: "UTC",
      }).format(month),
    });
  }
  return months;
}
