/**
 * Health (M-HEALTH): the words and choices behind "How ready am I today?".
 * Pure: no React Native, so the screen, the detail screens and the tests read
 * the same rules.
 *
 * - `healthStage` picks what the top of the screen is (connect, declined,
 *   first import, no data today, ready …) and `syncPill` the words above it.
 * - `readinessSentence` is the one plain sentence; `signalCards` are the
 *   three things that moved the number, each against the player's own usual.
 * - Readiness is guidance for training. Nothing here names a condition,
 *   predicts an injury or tells anyone what their body "needs".
 * - No value from here is ever logged: callers pass these strings to the
 *   screen only.
 */
import type {
  HealthCategory,
  HealthCheckIn,
  HealthCheckInInput,
  HealthDashboard,
  HealthGuardianOverview,
  HealthSharingScope,
} from "@duna/api";

type Intelligence = HealthDashboard["intelligence"];
export type Readiness = Intelligence["readiness"];
export type ReadinessFactor = Readiness["factors"][number];
export type HealthTrend = Intelligence["trends"][number];
export type TrendPoint = HealthTrend["points"][number];
type Daily = HealthDashboard["daily"][number];

/* ---------- days and times ---------- */

/** The calendar day at `now` in a time zone, as "2026-11-30". */
export function dayIn(now: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(now));
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The calendar day of a moment ("…T05:14:00Z") on this device. */
export function localDay(iso: string, timeZone?: string): string {
  return dayIn(
    Date.parse(iso),
    timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),
  );
}

function dayNumber(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

/** Intl puts a narrow no-break space before AM / PM. */
const NARROW_SPACE = String.fromCharCode(0x202f);

function clock(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  })
    .format(new Date(at))
    .replaceAll(NARROW_SPACE, " ");
}

/** "Nov 28" for a calendar day ("2026-11-28"). */
export function shortDay(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(new Date(`${day}T12:00:00Z`));
}

/** "Sat, Nov 28" for a calendar day. */
export function weekDay(day: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${day}T12:00:00Z`));
}

/** "7 h 42 min" from hours; whole hours read "8 h". */
export function hoursText(hours: number): string {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "a", "a and b", "a, b and c". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/* ---------- what the top of the screen is ---------- */

export type HealthStage =
  /** The first answer is on its way. */
  | "loading"
  /** Policy says this player cannot use Duna Health (age, region). */
  | "unavailable"
  /** A teen has not opted in, or is waiting for a guardian. */
  | "consent"
  /** No connection: show what they will get, and the check-in. */
  | "not-connected"
  /** Connected, and nothing has ever come through. */
  | "permission-declined"
  /** The first import is running and there is no number yet. */
  | "importing"
  /** Readings exist; not enough days for a number yet. */
  | "learning"
  /** A number exists, from an earlier day. */
  | "no-data-today"
  /** Today's number. */
  | "ready";

export interface StageInput {
  readonly loading: boolean;
  readonly hasDashboard: boolean;
  readonly blocked: boolean;
  readonly consentPending: boolean;
  readonly connected: boolean;
  /** An import the player started is running. */
  readonly importing: boolean;
  /** Records Duna has taken in, as far as the server or this phone knows. */
  readonly recordsKnown: number;
  /** Readings the dashboard carries (timeline and daily rows). */
  readonly readingCount: number;
  readonly readinessScore?: number;
  readonly readinessDate?: string;
  readonly today: string;
}

export function healthStage(input: StageInput): HealthStage {
  if (input.blocked) return "unavailable";
  if (input.loading && !input.hasDashboard) return "loading";
  if (input.consentPending) return "consent";
  if (!input.connected) return input.importing ? "importing" : "not-connected";
  if (input.readingCount === 0 && input.recordsKnown === 0)
    return input.importing ? "importing" : "permission-declined";
  if (input.readinessScore === undefined)
    return input.importing ? "importing" : "learning";
  if (input.readinessDate !== input.today) return "no-data-today";
  return "ready";
}

export type SyncPill =
  | { readonly state: "sample"; readonly text: string }
  | { readonly state: "off"; readonly text: string }
  | { readonly state: "syncing"; readonly text: string }
  | { readonly state: "paused"; readonly text: string }
  | { readonly state: "waiting"; readonly text: string }
  | { readonly state: "updated"; readonly text: string };

/** The words above the number: when it was updated, syncing, or paused. */
export function syncPill(input: {
  readonly preview: boolean;
  readonly connected: boolean;
  readonly syncing: boolean;
  readonly paused: boolean;
  readonly lastSyncedAt?: string;
  readonly now: number;
  readonly timeZone: string;
}): SyncPill {
  if (input.preview) return { state: "sample", text: "Sample data" };
  if (input.syncing) return { state: "syncing", text: "Syncing" };
  if (input.paused) return { state: "paused", text: "Sync paused" };
  if (!input.connected) return { state: "off", text: "Not connected" };
  if (!input.lastSyncedAt)
    return { state: "waiting", text: "Waiting for the first sync" };
  return {
    state: "updated",
    text: `Updated ${updatedWhen(input.lastSyncedAt, input.now, input.timeZone)}`,
  };
}

/** "8:02 AM" today, "yesterday, 9:14 PM", else "Nov 27". */
export function updatedWhen(at: string, now: number, timeZone: string): string {
  const time = Date.parse(at);
  const days =
    dayNumber(dayIn(now, timeZone)) - dayNumber(dayIn(time, timeZone));
  if (days <= 0) return clock(time, timeZone);
  if (days === 1) return `yesterday, ${clock(time, timeZone)}`;
  return shortDay(dayIn(time, timeZone));
}

/* ---------- today's plan ---------- */

export interface PlanBooking {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly status: string;
  readonly venueTimezone?: string;
}

export interface TodaysPlan {
  readonly id: string;
  readonly title: string;
  /** "6:00 PM", in the venue's time. */
  readonly time: string;
  /** "session", "clinic", "league match" … */
  readonly noun: string;
  readonly underWay: boolean;
  /** "Before your 6:00 PM session". */
  readonly phrase: string;
}

const PLAN_NOUNS: Readonly<Record<string, string>> = {
  tournament: "tournament",
  league: "league match",
  clinic: "clinic",
  "open-play": "session",
  "private-lesson": "lesson",
  "court-rental": "court time",
  pickup: "game",
};

/**
 * The booking or match still ahead of the player today (or under way), the
 * earliest first. A waitlisted place is not a plan.
 */
export function todaysPlan(
  bookings: readonly PlanBooking[],
  now: number,
  timeZone: string,
): TodaysPlan | null {
  const next = bookings
    .filter((booking) => booking.status !== "waitlisted")
    .filter((booking) => Date.parse(booking.endsAt) > now)
    .filter((booking) => {
      const zone = booking.venueTimezone ?? timeZone;
      return dayIn(Date.parse(booking.startsAt), zone) === dayIn(now, zone);
    })
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  if (!next) return null;
  const start = Date.parse(next.startsAt);
  const time = clock(start, next.venueTimezone ?? timeZone);
  const noun = PLAN_NOUNS[next.kind] ?? "session";
  const underWay = start <= now;
  return {
    id: next.id,
    title: next.title,
    time,
    noun,
    underWay,
    phrase: underWay
      ? `Your ${time} ${noun} is under way`
      : `Before your ${time} ${noun}`,
  };
}

/* ---------- the one sentence ---------- */

export const READINESS_WORDS: Readonly<Record<Readiness["label"], string>> = {
  primed: "Primed",
  balanced: "Balanced",
  building: "Building",
  "recovery-favored": "Recovery day",
  "limited-data": "Learning",
};

const FACTOR_ORDER: readonly ReadinessFactor["id"][] = [
  "sleep-quality",
  "resting-heart-rate",
  "hrv-balance",
  "strain-balance",
  "self-report",
];

const SUPPORTING: Readonly<Record<ReadinessFactor["id"], string>> = {
  "sleep-quality": "slept well",
  "resting-heart-rate": "heart rate settled",
  "hrv-balance": "HRV up",
  "strain-balance": "load in range",
  "self-report": "you feel good",
};

const WATCH: Readonly<Record<ReadinessFactor["id"], string>> = {
  "sleep-quality": "sleep off your usual",
  "resting-heart-rate": "heart rate up",
  "hrv-balance": "HRV down",
  "strain-balance": "a heavy few days",
  "self-report": "you feel flat",
};

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface SentenceInput {
  readonly readiness: Pick<Readiness, "label" | "factors">;
  /** Last night, for "slept short" against "restless night". */
  readonly sleep?: {
    readonly hours?: number;
    readonly usualLow?: number;
    readonly restless?: boolean;
  };
  readonly plan?: Pick<TodaysPlan, "time" | "noun" | "underWay"> | null;
}

/**
 * What moved the number, then what it means for today: "Slept short, heart
 * rate up. Keep today's session light." At most two causes; what is holding
 * the player back comes before what is helping.
 */
export function readinessSentence(input: SentenceInput): {
  readonly cause: string;
  readonly advice: string;
  readonly text: string;
} {
  const { readiness, sleep, plan } = input;
  if (readiness.label === "limited-data") {
    const cause = "Duna is still learning your usual range.";
    const advice = "Check in below to add how you feel.";
    return { cause, advice, text: `${cause} ${advice}` };
  }
  const factors = FACTOR_ORDER.map((id) =>
    readiness.factors.find((factor) => factor.id === id),
  ).filter((factor): factor is ReadinessFactor => Boolean(factor));
  const watchWords = factors
    .filter((factor) => factor.status === "watch")
    .map((factor) => {
      if (factor.id !== "sleep-quality") return WATCH[factor.id];
      if (
        sleep?.hours !== undefined &&
        sleep.usualLow !== undefined &&
        sleep.hours < sleep.usualLow
      )
        return "slept short";
      return sleep?.restless ? "a restless night" : WATCH[factor.id];
    });
  const supportWords = factors
    .filter((factor) => factor.status === "supporting")
    .map((factor) => SUPPORTING[factor.id]);
  const chosen = (watchWords.length ? watchWords : supportWords).slice(0, 2);
  const cause = chosen.length
    ? `${capital(chosen.join(", "))}.`
    : factors.some((factor) => factor.status === "typical")
      ? "Everything is in your usual range."
      : "Not much to go on yet.";

  const yours = plan && !plan.underWay ? `your ${plan.time} ${plan.noun}` : "";
  let advice: string;
  switch (readiness.label) {
    case "primed":
      advice = yours
        ? `A good day to push in ${yours}.`
        : "A good day to push.";
      break;
    case "balanced":
      advice = yours ? `Go into ${yours} as planned.` : "Train as planned.";
      break;
    case "building":
      advice = yours
        ? `Ease into ${yours} and see how the warm-up feels.`
        : "Ease in and see how the warm-up feels.";
      break;
    default:
      advice = yours ? `Keep ${yours} light.` : "Keep today's session light.";
  }
  return { cause, advice, text: `${cause} ${advice}` };
}

/** What a screen reader hears for the ring. */
export function ringLabel(input: {
  readonly score?: number;
  readonly label: Readiness["label"];
  readonly sentence: string;
  readonly asOf?: string;
}): string {
  if (input.score === undefined)
    return `Readiness: no number yet. ${input.sentence}`;
  const when = input.asOf ? `, from ${weekDay(input.asOf)}` : " today";
  return `Readiness ${input.score.toFixed(1)} out of 10${when}: ${READINESS_WORDS[input.label]}. ${input.sentence}`;
}

/* ---------- against your own usual ---------- */

export type Against = "above" | "below" | "within" | "unknown";

/**
 * Where a value sits against the player's own usual: inside the band when
 * there is one, otherwise within 5% of the average.
 */
export function against(
  value: number | undefined,
  usual: {
    readonly average?: number;
    readonly low?: number;
    readonly high?: number;
  },
): Against {
  if (value === undefined) return "unknown";
  if (usual.low !== undefined && usual.high !== undefined) {
    if (value < usual.low) return "below";
    if (value > usual.high) return "above";
    return "within";
  }
  if (usual.average === undefined || usual.average === 0) return "unknown";
  const ratio = value / usual.average;
  if (ratio > 1.05) return "above";
  if (ratio < 0.95) return "below";
  return "within";
}

interface Usual {
  readonly average?: number;
  readonly low?: number;
  readonly high?: number;
}

type DailyKey =
  | "sleepHours"
  | "restingHeartRate"
  | "heartRateVariabilityMs"
  | "activeEnergyKcal"
  | "steps";

function trendOf(
  trends: readonly HealthTrend[],
  metric: HealthTrend["metric"],
): HealthTrend | undefined {
  return trends.find((trend) => trend.metric === metric);
}

function dailyValues(
  daily: readonly Daily[],
  key: DailyKey,
): { readonly date: string; readonly value: number }[] {
  return daily
    .filter((day) => day[key] !== undefined)
    .map((day) => ({ date: day.date, value: day[key] as number }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The player's usual for a signal: the server's personal band when there is
 * one, otherwise the average of earlier days (three or more) in the daily
 * rows.
 */
export function usualFor(
  dashboard: Pick<HealthDashboard, "daily" | "intelligence">,
  metric: HealthTrend["metric"],
  key: DailyKey,
): Usual {
  const trend = trendOf(dashboard.intelligence.trends, metric);
  if (trend && (trend.average !== undefined || trend.typicalLow !== undefined))
    return {
      average: trend.average,
      low: trend.typicalLow,
      high: trend.typicalHigh,
    };
  const earlier = dailyValues(dashboard.daily, key).slice(0, -1);
  if (earlier.length < 3) return {};
  return {
    average:
      earlier.reduce((sum, item) => sum + item.value, 0) / earlier.length,
  };
}

function lastSeven(
  dashboard: Pick<HealthDashboard, "daily" | "intelligence">,
  metric: HealthTrend["metric"],
  key: DailyKey,
): readonly number[] {
  const trend = trendOf(dashboard.intelligence.trends, metric);
  if (trend && trend.points.length > 1)
    return trend.points.slice(-7).map((point) => point.value);
  return dailyValues(dashboard.daily, key)
    .slice(-7)
    .map((item) => item.value);
}

export type SignalKey = "sleep" | "recovery" | "load";

export interface SignalCard {
  readonly key: SignalKey;
  readonly title: string;
  /** Today's value(s), largest first: "7 h 42 min"; "54 bpm" and "58 ms". */
  readonly values: readonly {
    readonly text: string;
    readonly caption: string;
  }[];
  /** Against the player's own usual, in words. */
  readonly trend: { readonly against: Against; readonly text: string };
  /** One plain line. */
  readonly reading: string;
  /** The last seven values, oldest first, for the small line. */
  readonly spark: readonly number[];
  /** One sentence for a screen reader. */
  readonly label: string;
}

function sleepCard(
  dashboard: Pick<HealthDashboard, "summary" | "daily" | "intelligence">,
): SignalCard {
  const night = dashboard.intelligence.sleep;
  const hours = night?.durationHours ?? dashboard.summary.lastSleepHours;
  const usual = usualFor(dashboard, "sleep-duration", "sleepHours");
  const where = against(hours, usual);
  let trendText = "No usual range yet";
  if (hours !== undefined && usual.average !== undefined) {
    const minutes = Math.round((hours - usual.average) * 60);
    trendText =
      Math.abs(minutes) < 10
        ? "About your usual"
        : `${hoursText(Math.abs(minutes) / 60)} ${minutes > 0 ? "more" : "less"} than your usual`;
  }
  const reading =
    hours === undefined
      ? "No sleep recorded for last night."
      : where === "below"
        ? "A shorter night than your usual."
        : where === "above"
          ? "A longer night than your usual."
          : where === "unknown"
            ? "A few more nights and Duna can compare."
            : night?.label === "restless"
              ? "Your usual length, but broken up."
              : night?.label === "restorative"
                ? "In your usual range, and settled."
                : "In your usual range.";
  const value = hours === undefined ? "No reading" : hoursText(hours);
  return {
    key: "sleep",
    title: "Sleep",
    values: [{ text: value, caption: "asleep last night" }],
    trend: { against: where, text: trendText },
    reading,
    spark: lastSeven(dashboard, "sleep-duration", "sleepHours"),
    label: `Sleep: ${value}. ${trendText}. ${reading}`,
  };
}

function recoveryCard(
  dashboard: Pick<HealthDashboard, "summary" | "daily" | "intelligence">,
): SignalCard {
  const resting = dashboard.summary.restingHeartRate;
  const hrv = dashboard.summary.heartRateVariabilityMs;
  const restingUsual = usualFor(
    dashboard,
    "resting-heart-rate",
    "restingHeartRate",
  );
  const hrvUsual = usualFor(dashboard, "hrv-sdnn", "heartRateVariabilityMs");
  const restingWhere = against(resting, restingUsual);
  const hrvWhere = against(hrv, hrvUsual);
  const parts: string[] = [];
  if (resting !== undefined && restingUsual.average !== undefined) {
    const delta = Math.round(resting - restingUsual.average);
    parts.push(
      delta === 0
        ? "Heart rate at your usual"
        : `Heart rate ${Math.abs(delta)} bpm ${delta > 0 ? "above" : "below"} your usual`,
    );
  }
  if (hrv !== undefined && hrvUsual.average !== undefined) {
    const delta = Math.round(hrv - hrvUsual.average);
    parts.push(
      delta === 0
        ? "HRV at your usual"
        : `HRV ${Math.abs(delta)} ms ${delta > 0 ? "above" : "below"} your usual`,
    );
  }
  const trendText = parts.length ? parts.join(", ") : "No usual range yet";
  // Resting heart rate above and HRV below the player's usual both lean
  // toward an easier day; the reverse is their good side.
  const tired =
    (restingWhere === "above" ? 1 : 0) + (hrvWhere === "below" ? 1 : 0);
  const fresh =
    (restingWhere === "below" ? 1 : 0) + (hrvWhere === "above" ? 1 : 0);
  const reading =
    resting === undefined && hrv === undefined
      ? "No heart readings yet today."
      : restingWhere === "unknown" && hrvWhere === "unknown"
        ? "A few more mornings and Duna can compare."
        : tired === 2
          ? "Heart rate is up and HRV is down. Both lean toward an easier day."
          : tired === 1 && fresh === 0
            ? restingWhere === "above"
              ? "Resting heart rate is above your usual."
              : "HRV is below your usual."
            : fresh === 2
              ? "Heart rate is down and HRV is up: your good side."
              : fresh === 1 && tired === 0
                ? restingWhere === "below"
                  ? "Resting heart rate is below your usual."
                  : "HRV is above your usual."
                : tired === 1 && fresh === 1
                  ? "Mixed: one is on your good side, one is not."
                  : "Both are in your usual range.";
  const overall: Against =
    tired > fresh
      ? "below"
      : fresh > tired
        ? "above"
        : parts.length
          ? "within"
          : "unknown";
  const values = [
    {
      text: resting === undefined ? "No reading" : `${Math.round(resting)} bpm`,
      caption: "resting heart rate",
    },
    {
      text: hrv === undefined ? "No reading" : `${Math.round(hrv)} ms`,
      caption: "HRV",
    },
  ];
  return {
    key: "recovery",
    title: "Recovery",
    values,
    trend: { against: overall, text: trendText },
    reading,
    spark: lastSeven(dashboard, "hrv-sdnn", "heartRateVariabilityMs"),
    label: `Recovery: resting heart rate ${values[0]!.text}, HRV ${values[1]!.text}. ${trendText}. ${reading}`,
  };
}

function loadCard(
  dashboard: Pick<HealthDashboard, "summary" | "daily" | "intelligence">,
): SignalCard {
  const energy = dashboard.summary.sevenDayActiveEnergyKcal;
  const strain = dashboard.intelligence.strain;
  const recent = strain.recentThreeDayAverage;
  const base = strain.baselineTwentyEightDayAverage;
  const ratio = recent !== undefined && base ? recent / base : undefined;
  const where: Against =
    ratio === undefined
      ? "unknown"
      : ratio > 1.25
        ? "above"
        : ratio < 0.75
          ? "below"
          : "within";
  const percent = ratio === undefined ? 0 : Math.round((ratio - 1) * 100);
  const trendText =
    ratio === undefined
      ? "No four-week average yet"
      : percent === 0
        ? "Last three days at your four-week average"
        : `Last three days ${Math.abs(percent)}% ${percent > 0 ? "above" : "below"} your four-week average`;
  const reading =
    where === "unknown"
      ? "A few more workouts and Duna can compare."
      : where === "above"
        ? "Heavier than your usual few days."
        : where === "below"
          ? "Lighter than your usual few days."
          : "Close to your usual load.";
  const values = [
    {
      text:
        energy === undefined
          ? "No reading"
          : `${Math.round(energy).toLocaleString("en-US")} kcal`,
      caption: "active energy, 7 days",
    },
    ...(strain.score === undefined
      ? []
      : [{ text: `${strain.score.toFixed(1)} of 10`, caption: "load today" }]),
  ];
  return {
    key: "load",
    title: "Load",
    values,
    trend: { against: where, text: trendText },
    reading,
    spark: lastSeven(dashboard, "strain", "activeEnergyKcal"),
    label: `Load: ${values.map((value) => `${value.text} ${value.caption}`).join(", ")}. ${trendText}. ${reading}`,
  };
}

/** Sleep, Recovery and Load: what moved the number. */
export function signalCards(
  dashboard: Pick<HealthDashboard, "summary" | "daily" | "intelligence">,
): readonly SignalCard[] {
  return [sleepCard(dashboard), recoveryCard(dashboard), loadCard(dashboard)];
}

/* ---------- detail: 7 / 30 / 90 days ---------- */

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export interface Series {
  readonly metric: string;
  readonly title: string;
  /** How a value reads: "7 h 42 min", "54 bpm". */
  readonly format: (value: number) => string;
  readonly points: readonly TrendPoint[];
  readonly typicalLow?: number;
  readonly typicalHigh?: number;
  /** What the number is, in plain words. */
  readonly meaning: string;
}

const SERIES_COPY: Readonly<
  Record<
    HealthTrend["metric"] | "active-energy" | "steps",
    {
      readonly title: string;
      readonly format: (value: number) => string;
      readonly meaning: string;
    }
  >
> = {
  readiness: {
    title: "Readiness",
    format: (value) => value.toFixed(1),
    meaning:
      "A number from 0 to 10 that weighs your sleep, resting heart rate, HRV, recent load and check-in against your own history. It is a guide for training, not a measure of health.",
  },
  "sleep-duration": {
    title: "Time asleep",
    format: hoursText,
    meaning:
      "The hours your watch estimated you were asleep. The band is where your own nights usually fall, not a target.",
  },
  "sleep-continuity": {
    title: "Sleep continuity",
    format: (value) => `${Math.round(value)}%`,
    meaning:
      "The share of your time in bed that your watch counted as asleep. Wearables estimate this; treat the trend as the signal, not one night.",
  },
  "resting-heart-rate": {
    title: "Resting heart rate",
    format: (value) => `${Math.round(value)} bpm`,
    meaning:
      "Your heart rate at rest. Against your own usual, lower often goes with feeling fresh; higher often follows hard training, heat, travel or a short night.",
  },
  "hrv-sdnn": {
    title: "HRV",
    format: (value) => `${Math.round(value)} ms`,
    meaning:
      "Heart rate variability: the small changes in time between heartbeats, in milliseconds. It differs a lot between people, so compare it only with your own usual range.",
  },
  strain: {
    title: "Load",
    format: (value) => value.toFixed(1),
    meaning:
      "A number from 0 to 10 for how much you did, from workout heart rate, workouts or your check-in effort, against your own last four weeks. It does not predict injury.",
  },
  "active-energy": {
    title: "Active energy",
    format: (value) => `${Math.round(value).toLocaleString("en-US")} kcal`,
    meaning:
      "The energy your watch estimated you used moving, each day. An estimate: read the shape of the weeks, not single numbers.",
  },
  steps: {
    title: "Steps",
    format: (value) => Math.round(value).toLocaleString("en-US"),
    meaning: "Steps counted by your phone and watch each day.",
  },
};

function seriesFromTrend(trend: HealthTrend): Series {
  const copy = SERIES_COPY[trend.metric];
  return {
    metric: trend.metric,
    title: copy.title,
    format: copy.format,
    points: trend.points,
    typicalLow: trend.typicalLow,
    typicalHigh: trend.typicalHigh,
    meaning: copy.meaning,
  };
}

function seriesFromDaily(
  daily: readonly Daily[],
  key: DailyKey,
  metric: keyof typeof SERIES_COPY,
): Series | undefined {
  const points = dailyValues(daily, key);
  if (points.length === 0) return undefined;
  const copy = SERIES_COPY[metric];
  return {
    metric,
    title: copy.title,
    format: copy.format,
    points,
    meaning: copy.meaning,
  };
}

/** The charts a detail screen shows, in order. Only ones with data. */
export function detailSeries(
  dashboard: Pick<HealthDashboard, "daily" | "intelligence">,
  key: SignalKey | "readiness",
): readonly Series[] {
  const trends = dashboard.intelligence.trends;
  const pick = (
    metric: HealthTrend["metric"],
    fallback?: readonly [DailyKey, keyof typeof SERIES_COPY],
  ): Series | undefined => {
    const trend = trendOf(trends, metric);
    if (trend && trend.points.length > 0) return seriesFromTrend(trend);
    return fallback
      ? seriesFromDaily(dashboard.daily, fallback[0], fallback[1])
      : undefined;
  };
  const list =
    key === "sleep"
      ? [
          pick("sleep-duration", ["sleepHours", "sleep-duration"]),
          pick("sleep-continuity"),
        ]
      : key === "recovery"
        ? [
            pick("resting-heart-rate", [
              "restingHeartRate",
              "resting-heart-rate",
            ]),
            pick("hrv-sdnn", ["heartRateVariabilityMs", "hrv-sdnn"]),
          ]
        : key === "load"
          ? [
              pick("strain"),
              seriesFromDaily(
                dashboard.daily,
                "activeEnergyKcal",
                "active-energy",
              ),
              seriesFromDaily(dashboard.daily, "steps", "steps"),
            ]
          : [pick("readiness")];
  return list.filter((series): series is Series => Boolean(series));
}

export interface PeriodView {
  readonly points: readonly TrendPoint[];
  readonly average?: number;
  readonly lowest?: TrendPoint;
  readonly highest?: TrendPoint;
  /** Days outside the player's usual band. */
  readonly outside: number;
  /** The period asked for holds more days than there is data. */
  readonly short: boolean;
}

/** The points of the last `days` days ending today, with their summary. */
export function periodView(
  series: Pick<Series, "points" | "typicalLow" | "typicalHigh">,
  days: Period,
  today: string,
): PeriodView {
  const end = dayNumber(today);
  const points = series.points
    .filter((point) => {
      const age = end - dayNumber(point.date);
      return age >= 0 && age < days;
    })
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));
  if (points.length === 0) return { points, outside: 0, short: true };
  const average =
    points.reduce((sum, point) => sum + point.value, 0) / points.length;
  let lowest = points[0]!;
  let highest = points[0]!;
  let outside = 0;
  for (const point of points) {
    if (point.value < lowest.value) lowest = point;
    if (point.value > highest.value) highest = point;
    const low = point.typicalLow ?? series.typicalLow;
    const high = point.typicalHigh ?? series.typicalHigh;
    if (
      point.anomaly ||
      (low !== undefined && point.value < low) ||
      (high !== undefined && point.value > high)
    )
      outside += 1;
  }
  return {
    points,
    average,
    lowest,
    highest,
    outside,
    short: points.length < Math.min(days, 7),
  };
}

/** A chart in one sentence, for a screen reader and under the chart. */
export function chartSummary(
  series: Pick<Series, "title" | "format" | "typicalLow" | "typicalHigh">,
  view: PeriodView,
  days: Period,
): string {
  if (view.points.length === 0)
    return `${series.title}: no readings in the last ${days} days.`;
  const count = view.points.length;
  const parts = [
    `${series.title}, last ${days} days: ${count} ${count === 1 ? "day" : "days"} of readings`,
    `average ${series.format(view.average!)}`,
    `lowest ${series.format(view.lowest!.value)} on ${shortDay(view.lowest!.date)}`,
    `highest ${series.format(view.highest!.value)} on ${shortDay(view.highest!.date)}`,
  ];
  if (series.typicalLow !== undefined && series.typicalHigh !== undefined)
    parts.push(
      `your usual range is ${series.format(series.typicalLow)} to ${series.format(series.typicalHigh)}`,
      view.outside === 0
        ? "every day inside it"
        : `${view.outside} ${view.outside === 1 ? "day" : "days"} outside it`,
    );
  return `${parts.join(", ")}.`;
}

/** The line and band of a chart in a box, as SVG coordinates. */
export function chartGeometry(
  view: Pick<PeriodView, "points">,
  band: { readonly low?: number; readonly high?: number },
  box: {
    readonly width: number;
    readonly height: number;
    readonly inset: number;
  },
): {
  readonly path: string;
  readonly dots: readonly { readonly x: number; readonly y: number }[];
  readonly band?: { readonly y: number; readonly height: number };
} {
  const values = view.points.map((point) => point.value);
  if (values.length === 0) return { path: "", dots: [] };
  const all = [
    ...values,
    ...(band.low === undefined ? [] : [band.low]),
    ...(band.high === undefined ? [] : [band.high]),
  ];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const pad = Math.max((max - min) * 0.15, Math.abs(max) * 0.02, 0.5);
  const floor = min - pad;
  const ceiling = max + pad;
  const span = Math.max(0.001, ceiling - floor);
  const inner = box.width - box.inset * 2;
  const x = (index: number) =>
    values.length === 1
      ? box.width / 2
      : box.inset + (index / (values.length - 1)) * inner;
  const y = (value: number) =>
    box.inset + ((ceiling - value) / span) * (box.height - box.inset * 2);
  const dots = values.map((value, index) => ({
    x: Math.round(x(index) * 10) / 10,
    y: Math.round(y(value) * 10) / 10,
  }));
  const path = dots
    .map((dot, index) => `${index === 0 ? "M" : "L"} ${dot.x} ${dot.y}`)
    .join(" ");
  if (band.low === undefined || band.high === undefined) return { path, dots };
  const top = y(band.high);
  return {
    path,
    dots,
    band: { y: top, height: Math.max(2, y(band.low) - top) },
  };
}

/* ---------- the check-in ---------- */

export type CheckInScale =
  "perceivedRecovery" | "energy" | "stress" | "soreness";

export const CHECK_IN_QUESTIONS: readonly {
  readonly key: CheckInScale;
  readonly label: string;
  readonly ask: string;
  readonly low: string;
  readonly high: string;
}[] = [
  {
    key: "perceivedRecovery",
    label: "Recovered",
    ask: "How recovered do you feel?",
    low: "Not at all",
    high: "Fully",
  },
  {
    key: "energy",
    label: "Energy",
    ask: "Energy right now",
    low: "Flat",
    high: "High",
  },
  {
    key: "stress",
    label: "Stress",
    ask: "Stress today",
    low: "Low",
    high: "High",
  },
  {
    key: "soreness",
    label: "Soreness",
    ask: "Body soreness",
    low: "None",
    high: "A lot",
  },
];

export const PRACTICE_EFFORTS: readonly {
  readonly label: string;
  readonly rpe: number | undefined;
}[] = [
  { label: "No practice", rpe: undefined },
  { label: "Easy", rpe: 3 },
  { label: "Solid", rpe: 6 },
  { label: "Hard", rpe: 9 },
];

export const PRACTICE_MINUTES: readonly number[] = [45, 75, 105];

export type CheckInDraft = Partial<Record<CheckInScale, number>> & {
  readonly practiceRpe?: number;
  readonly practiceMinutes?: number;
  readonly note?: string;
};

/** Today's saved check-in, if the latest one is today's. */
export function todaysCheckIn(
  latest: HealthCheckIn | undefined,
  today: string,
): HealthCheckIn | undefined {
  return latest && latest.date === today ? latest : undefined;
}

export function draftFrom(checkIn: HealthCheckIn | undefined): CheckInDraft {
  if (!checkIn) return {};
  return {
    perceivedRecovery: checkIn.perceivedRecovery,
    energy: checkIn.energy,
    stress: checkIn.stress,
    soreness: checkIn.soreness,
    ...(checkIn.practiceRpe === undefined
      ? {}
      : { practiceRpe: checkIn.practiceRpe }),
    ...(checkIn.practiceMinutes === undefined
      ? {}
      : { practiceMinutes: checkIn.practiceMinutes }),
    ...(checkIn.note ? { note: checkIn.note } : {}),
  };
}

/** How many of the four taps are still to make. */
export function checkInRemaining(draft: CheckInDraft): number {
  return CHECK_IN_QUESTIONS.filter((item) => draft[item.key] === undefined)
    .length;
}

/**
 * What is sent: all four answers, effort and minutes together or not at all
 * (the server refuses one without the other), a trimmed note. Null until the
 * four taps are made.
 */
export function checkInInput(
  draft: CheckInDraft,
  today: string,
): HealthCheckInInput | null {
  if (checkInRemaining(draft) > 0) return null;
  const practised = draft.practiceRpe !== undefined;
  const note = draft.note?.trim();
  return {
    date: today,
    perceivedRecovery: draft.perceivedRecovery!,
    energy: draft.energy!,
    stress: draft.stress!,
    soreness: draft.soreness!,
    ...(practised
      ? {
          practiceRpe: draft.practiceRpe,
          practiceMinutes: draft.practiceMinutes ?? 75,
        }
      : {}),
    ...(note ? { note } : {}),
  };
}

/** Today's answers as short facts: "Recovered 4 of 5". */
export function checkInFacts(
  checkIn: Pick<
    HealthCheckIn,
    CheckInScale | "practiceRpe" | "practiceMinutes"
  >,
): readonly { readonly label: string; readonly value: string }[] {
  const facts = CHECK_IN_QUESTIONS.map((item) => ({
    label: item.label,
    value: `${checkIn[item.key]} of 5`,
  }));
  if (checkIn.practiceRpe === undefined) return facts;
  const effort =
    PRACTICE_EFFORTS.slice()
      .reverse()
      .find(
        (item) => item.rpe !== undefined && checkIn.practiceRpe! >= item.rpe,
      )?.label ?? "Easy";
  return [
    ...facts,
    {
      label: "Practice",
      value: `${effort}, ${checkIn.practiceMinutes ?? 0} min`,
    },
  ];
}

/* ---------- who can see this ---------- */

export const CATEGORY_ORDER: readonly HealthCategory[] = [
  "heart",
  "recovery",
  "activity",
  "body",
];

export const CATEGORY_COPY: Readonly<
  Record<HealthCategory, { readonly label: string; readonly reads: string }>
> = {
  heart: {
    label: "Heart",
    reads:
      "Heart rate, resting heart rate, HRV, walking heart rate and VO₂ max",
  },
  recovery: {
    label: "Recovery",
    reads: "Sleep, respiratory rate, oxygen saturation and body temperature",
  },
  activity: {
    label: "Activity",
    reads: "Energy, steps, distance, exercise, stand time and workouts",
  },
  body: {
    label: "Body",
    reads: "Weight, body-fat percentage and lean body mass",
  },
};

export const SCOPE_ORDER: readonly HealthSharingScope[] = [
  "summary",
  "timeline",
  "video-overlay",
];

export const SCOPE_COPY: Readonly<
  Record<
    HealthSharingScope,
    { readonly label: string; readonly detail: string }
  >
> = {
  summary: {
    label: "Summary",
    detail: "Readiness, headline numbers and what surrounded your matches",
  },
  timeline: {
    label: "Every reading",
    detail: "Each imported reading, with its time",
  },
  "video-overlay": {
    label: "Heart rate on film",
    detail: "Your heart rate lined up with your Duna film",
  },
};

/** Heart rate on film needs Heart: dropping Heart drops it. */
export function scopesFor(
  categories: readonly HealthCategory[],
  scopes: readonly HealthSharingScope[],
): HealthSharingScope[] {
  return categories.includes("heart")
    ? [...scopes]
    : scopes.filter((scope) => scope !== "video-overlay");
}

/** The categories a player may choose (a junior's list is shorter). */
export function categoriesAllowed(
  allowed: readonly HealthCategory[] | undefined,
): readonly HealthCategory[] {
  return allowed
    ? CATEGORY_ORDER.filter((category) => allowed.includes(category))
    : CATEGORY_ORDER;
}

/**
 * Sharing is ready only when someone, something, a view and the player's
 * explicit yes (given again each time) are all there.
 */
export function shareReady(input: {
  readonly candidateId?: string;
  readonly categories: readonly HealthCategory[];
  readonly scopes: readonly HealthSharingScope[];
  readonly consent: boolean;
}): boolean {
  return Boolean(
    input.candidateId &&
    input.categories.length > 0 &&
    scopesFor(input.categories, input.scopes).length > 0 &&
    input.consent,
  );
}

export function categoryWords(categories: readonly HealthCategory[]): string {
  return listWords(
    CATEGORY_ORDER.filter((category) => categories.includes(category)).map(
      (category) => CATEGORY_COPY[category].label,
    ),
  );
}

export function scopeWords(scopes: readonly HealthSharingScope[]): string {
  return listWords(
    SCOPE_ORDER.filter((scope) => scopes.includes(scope)).map((scope, index) =>
      index === 0
        ? SCOPE_COPY[scope].label
        : SCOPE_COPY[scope].label.charAt(0).toLowerCase() +
          SCOPE_COPY[scope].label.slice(1),
    ),
  );
}

/** What someone can see and until when, in one line. */
export function grantLine(grant: {
  readonly categories: readonly HealthCategory[];
  readonly scopes: readonly HealthSharingScope[];
  readonly expiresAt: string;
  readonly approvalStatus?: string;
}): string {
  const what = `${categoryWords(grant.categories)}: ${scopeWords(grant.scopes)}`;
  if (grant.approvalStatus === "pending")
    return `${what}. Waiting for your parent or guardian.`;
  return `${what}. Until ${shortDay(localDay(grant.expiresAt))}.`;
}

export interface SharingRequest {
  readonly minorId: string;
  readonly minorName: string;
  readonly grantId: string;
  readonly audienceLabel: string;
  readonly audienceKind: "player" | "coach" | "organization";
  /** "Heart and Activity: summary". */
  readonly what: string;
  readonly until: string;
  /** Policy stops this guardian from approving (region, age). */
  readonly canApprove: boolean;
}

/**
 * The sharing requests waiting for this person's yes or no: a junior asked
 * to share with a coach, a player or a club, and nothing is visible until
 * their parent or guardian approves.
 */
export function sharingRequests(
  overview: HealthGuardianOverview | undefined,
): readonly SharingRequest[] {
  return (overview?.minors ?? []).flatMap((minor) =>
    minor.grants
      .filter((grant) => grant.approvalStatus === "pending")
      .map((grant) => ({
        minorId: minor.personId,
        minorName: minor.displayName,
        grantId: grant.id,
        audienceLabel: grant.audienceLabel,
        audienceKind: grant.audienceKind,
        what: `${categoryWords(grant.categories)}: ${scopeWords(grant.scopes).toLowerCase()}`,
        until: shortDay(localDay(grant.expiresAt)),
        canApprove: minor.eligible.allowed,
      })),
  );
}

/** Where a junior's Duna Health stands, as a guardian sees it. */
export function juniorStatus(
  minor: HealthGuardianOverview["minors"][number],
): string {
  const base = !minor.eligible.allowed
    ? (minor.eligible.message ?? "Duna Health is not available.")
    : minor.consent.guardianApproved
      ? minor.connection?.status === "active"
        ? `Connected${minor.connection.lastSyncedAt ? `. Last sync ${shortDay(localDay(minor.connection.lastSyncedAt))}` : ""}`
        : "Approved, not connected"
      : minor.consent.teenOptedIn
        ? "Asked to turn on Duna Health"
        : "Off";
  return minor.connection?.purgePending
    ? `${base}. Deletion scheduled.`
    : base.endsWith(".")
      ? base
      : `${base}.`;
}

/* ---------- import progress ---------- */

export type ImportPhase =
  "permission" | "reading" | "protecting" | "processing" | "complete";

export interface ImportStatus {
  readonly phase: ImportPhase;
  readonly imported: number;
  readonly deleted: number;
  readonly recordsFound: number;
  readonly pages?: number;
  readonly totalRecordsProcessed?: number;
  readonly remainingMetrics?: readonly string[];
  readonly complete?: boolean;
}

export const IMPORT_PROGRESS: Readonly<Record<ImportPhase, number>> = {
  permission: 0.12,
  reading: 0.34,
  protecting: 0.64,
  processing: 0.86,
  complete: 1,
};

export const IMPORT_STEPS: readonly string[] = ["Read", "Protect", "Organize"];

/** How many of Read, Protect, Organize are reached. */
export function importStep(phase: ImportPhase): number {
  return phase === "permission" || phase === "reading"
    ? 1
    : phase === "protecting"
      ? 2
      : 3;
}

/** The words for an import that is running. Counts of records only. */
export function importCopy(status: ImportStatus): {
  readonly title: string;
  readonly body: string;
  readonly count: string;
} {
  const total = (
    status.totalRecordsProcessed ??
    (status.phase === "reading" ? status.recordsFound : status.imported)
  ).toLocaleString("en-US");
  switch (status.phase) {
    case "permission":
      return {
        title: "Choose what Duna may read",
        body: "Apple's permission sheet is opening. Duna never receives a category you do not approve.",
        count: "Private by default",
      };
    case "reading":
      return status.recordsFound > 0
        ? {
            title: "Bringing in your history",
            body: "What is in already is usable now. Older records carry on in pages, so years of history never have to finish in one go.",
            count: `${total} records so far, page ${(status.pages ?? 0) + 1}`,
          }
        : {
            title: "Reading what you chose",
            body: "Duna is collecting the records you chose, straight from this iPhone.",
            count: "Looking through the categories you chose",
          };
    case "protecting":
      return {
        title: "Protecting a page",
        body: "Every record is encrypted, with its source, before it joins your private timeline.",
        count: `${total} records so far`,
      };
    case "processing":
      return {
        title: "Finding your usual range",
        body: "Duna is lining up sleep, heart, activity and body readings with your matches and film.",
        count: `${total} records so far`,
      };
    default:
      return status.imported > 0
        ? {
            title: "Your Health timeline is ready",
            body:
              status.complete === false
                ? "Older history will carry on while Duna is open, and pick up again when you return."
                : "Everything you chose is in.",
            count: `${total} records in`,
          }
        : {
            title: "Apple Health is connected",
            body: "No new records came through. You can review access or sync again at any time.",
            count: "Connection confirmed",
          };
  }
}

/** Where the history import stands, for the Sources sheet. */
export function historyLine(input: {
  readonly complete: boolean;
  readonly records: number;
  readonly stored: boolean;
  readonly remaining: number;
  readonly earliest?: string;
}): { readonly title: string; readonly body: string } {
  const records = `${input.records.toLocaleString("en-US")} records ${input.stored ? "stored" : "processed"}`;
  if (input.complete)
    return {
      title: `History up to date: ${records}`,
      body: `Duna has reached the end of the history you chose${input.earliest ? `, back to ${input.earliest}` : ""}. New records arrive as they are written.`,
    };
  return {
    title: `History import in progress: ${records}`,
    body: `Older history carries on while Duna is open and whenever you return${input.remaining ? `. ${input.remaining} ${input.remaining === 1 ? "data type is" : "data types are"} still filling in` : ""}.`,
  };
}

/* ---------- every reading ---------- */

const METRIC_NAMES: Readonly<Record<string, string>> = {
  "heart-rate": "Heart rate",
  "resting-heart-rate": "Resting heart rate",
  "heart-rate-variability": "HRV",
  "walking-heart-rate": "Walking heart rate",
  "vo2-max": "VO₂ max",
  "respiratory-rate": "Respiratory rate",
  "oxygen-saturation": "Oxygen saturation",
  "body-temperature": "Body temperature",
  sleep: "Sleep",
  "active-energy": "Active energy",
  "basal-energy": "Basal energy",
  steps: "Steps",
  distance: "Distance",
  "exercise-minutes": "Exercise",
  "stand-minutes": "Stand time",
  workout: "Workout",
  weight: "Weight",
  "body-fat": "Body fat",
  "lean-body-mass": "Lean body mass",
};

export function metricName(metric: string): string {
  return METRIC_NAMES[metric] ?? capital(metric.replaceAll("-", " "));
}

/** One reading's value in words: "7 h 42 min", "54 bpm", "66.4 kg". */
export function readingValue(sample: {
  readonly metric: string;
  readonly kind: string;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly value?: number;
  readonly unit?: string;
  readonly categoryValue?: string;
  readonly workout?: { readonly durationSeconds?: number };
}): string {
  if (sample.metric === "sleep")
    return hoursText(
      (Date.parse(sample.endedAt) - Date.parse(sample.startedAt)) / 3_600_000,
    );
  if (sample.kind === "workout")
    return `${Math.round((sample.workout?.durationSeconds ?? 0) / 60)} min`;
  if (sample.value === undefined)
    return sample.categoryValue?.replaceAll("-", " ") ?? "No value";
  if (sample.unit === "count/min") return `${Math.round(sample.value)} bpm`;
  if (sample.unit === "kg") return `${sample.value.toFixed(1)} kg`;
  return `${Math.round(sample.value * 10) / 10}${sample.unit ? ` ${sample.unit}` : ""}`;
}
