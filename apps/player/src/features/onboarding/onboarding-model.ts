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
  | "level"
  | "years"
  | "background"
  | "history"
  | "instagram"
  | "summary";

export const WHY =
  "Your Duna Rating may affect which matches you can join, and it helps keep you improving: it moves with every confirmed match you play.";

export const YEAR_CHIPS = [1, 3, 5, 10, 15] as const;
export const MAX_YEARS = 80;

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
}): readonly OnboardingStep[] {
  return [
    "intro",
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
