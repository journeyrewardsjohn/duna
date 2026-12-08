/**
 * Duna Rating onboarding on native: the pure rules the flow, the launch gate
 * and the profile share (the web flow is
 * `apps/web/components/player/onboarding/onboarding-flow.tsx`). No React
 * Native, so the test reads the same rules the screens do.
 */
import {
  competitionLevelLabel,
  proTourById,
  type CompetitionLevel,
} from "@duna/core";
import type { RatingOnboardingSubject } from "@duna/api";

export type OnboardingStep =
  | "intro"
  | "you"
  | "level"
  | "years"
  | "background"
  | "history"
  | "instagram"
  | "summary";

export const WHY =
  "Your Duna Rating may affect which matches you can join, and it helps keep you improving: it moves with every confirmed match you play.";

/**
 * The questions in order. The background question (college, pro tours) is
 * asked only for collegiate and professional players; "Is this your
 * playing history?" only when imported results may be theirs (any level);
 * Instagram never for a minor.
 */
export function onboardingSteps(input: {
  readonly level: CompetitionLevel | null;
  readonly isMinor: boolean;
  readonly history?: boolean;
  /** About you: the player's legal name and date of birth, when missing. */
  readonly identity?: boolean;
}): readonly OnboardingStep[] {
  return [
    "intro",
    ...(input.identity ? (["you"] as const) : []),
    "level",
    "years",
    ...(hasBackgroundQuestion(input.level) ? (["background"] as const) : []),
    ...(input.history && !input.isMinor ? (["history"] as const) : []),
    ...(input.isMinor ? [] : (["instagram"] as const)),
    "summary",
  ];
}

export function hasBackgroundQuestion(level: CompetitionLevel | null): boolean {
  return level === "collegiate" || level === "professional";
}

/** How sure the starting range is, in words, from its width. */
export function rangeWords(
  level: CompetitionLevel | null,
  low: number,
  high: number,
): string {
  if (!level) return "A wide start";
  const width = high - low;
  // The half-width is the engine's uncertainty (phi / 400): about 0.5 for
  // a pro start, 0.6 for college, 0.7–0.8 for local and pickup.
  return width <= 1
    ? "A good start"
    : width <= 1.2
      ? "A fair start"
      : "A rough start";
}

/** ± half the range's width, one decimal. */
export function rangeAccuracy(low: number, high: number): string {
  return `±${((high - low) / 2).toFixed(1)}`;
}

/** Followers and following, short ("12.4K"); "–" when not known. */
export function compactCount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return new Intl.NumberFormat("en-US", {
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/** "@Mara.Lewis " → "Mara.Lewis"; what the lookup and the save take. */
export function cleanHandle(value: string): string {
  return value.trim().replace(/^@+/, "").trim();
}

/**
 * Every Instagram lookup is a paid call, so the step is frugal: it waits
 * 700 ms after typing stops, looks up only a well-formed handle of three
 * characters or more, and never asks twice for one handle in a session.
 * Return ("search") looks up at once.
 */
export const INSTAGRAM_LOOKUP_DEBOUNCE_MS = 700;
const INSTAGRAM_HANDLE = /^(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9._]{1,30}$/;

/** The handle as a lookup key: no `@`, lower case. */
export function instagramLookupKey(value: string): string {
  return cleanHandle(value).toLowerCase();
}

/** Whether a handle may be looked up: `now` is the player pressing search. */
export function instagramLookupAllowed(handle: string, now = false): boolean {
  return (now || handle.length >= 3) && INSTAGRAM_HANDLE.test(handle);
}

/**
 * Whether the flow opens by itself at launch: the signed-in player's own
 * answers have never been started, and this device has not already seen
 * them saved or skipped (a server that does not keep the answers would
 * otherwise ask again every launch).
 */
export function shouldOpenOnLaunch(
  subjects: readonly RatingOnboardingSubject[] | undefined,
  settledOnDevice: ReadonlySet<string>,
): boolean {
  const self = subjects?.find((subject) => subject.self);
  return Boolean(
    self &&
    self.onboardingStatus === "not-started" &&
    !settledOnDevice.has(self.personId),
  );
}

/** "Collegiate · 6 years · UCLA", for the profile. Empty when unanswered. */
export function backgroundLine(subject: RatingOnboardingSubject): string {
  const parts: string[] = [];
  const level = competitionLevelLabel(subject.level);
  if (level) parts.push(level);
  if (subject.yearsPlaying !== null) {
    parts.push(
      subject.yearsPlaying === 1 ? "1 year" : `${subject.yearsPlaying} years`,
    );
  }
  if (subject.collegeName) parts.push(subject.collegeName);
  const tours = subject.proTours
    .map((tour) => proTourById(tour.tourId)?.shortName)
    .filter((name): name is string => Boolean(name));
  if (tours.length) parts.push(tours.join(", "));
  return parts.join(" · ");
}

/** The Instagram handle the profile may show: never a minor's. */
export function profileInstagram(
  subject: RatingOnboardingSubject | undefined,
): string | null {
  if (!subject || subject.isMinor) return null;
  const handle = subject.instagram?.handle;
  return handle ? cleanHandle(handle) : null;
}

export function instagramUrl(handle: string): string {
  return `https://instagram.com/${encodeURIComponent(cleanHandle(handle))}`;
}

export interface BirthDateParts {
  readonly month: string;
  readonly day: string;
  readonly year: string;
}

/** `YYYY-MM-DD` for a real past date typed as month, day and year. */
export function parseBirthDate(
  parts: BirthDateParts,
  now = new Date(),
):
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly reason: string | null } {
  const { month, day, year } = parts;
  if (!month && !day && !year) return { ok: false, reason: null };
  if (year.length < 4 || !month || !day) {
    return { ok: false, reason: "Enter the month, day and four-digit year." };
  }
  const m = Number(month);
  const d = Number(day);
  const y = Number(year);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return { ok: false, reason: "That date doesn’t exist. Check the day." };
  }
  if (date > now || y < now.getUTCFullYear() - 110) {
    return { ok: false, reason: "Check the year." };
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  return { ok: true, value: `${y}-${pad(m)}-${pad(d)}` };
}

/** "March 2, 1994" for a stored `YYYY-MM-DD`. */
export function formatBirthDate(value: string): string {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
