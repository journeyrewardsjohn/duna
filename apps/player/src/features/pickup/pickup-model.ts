/**
 * Hosting a pickup match (M-TOUR): the words, numbers and rules the guided
 * steps share. Pure: no React, no clock of its own (callers pass `now`).
 */
import { formatMoney, type PersonSummary } from "@duna/core";

export type PickupFormat = "2s" | "3s" | "4s" | "6s" | "king-queen";
export type PickupMatchType = "competitive" | "casual";
export type PickupGender = "open" | "mens" | "womens" | "mixed";
export type PickupVisibility = "public" | "unlisted";

export type HostedMatchSeed = {
  readonly courtBookingId: string;
  readonly venueId: string;
  readonly venueName: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly localStartsAt: string;
  readonly localEndsAt: string;
  readonly durationMinutes: number;
  readonly invitedPlayers?: readonly PersonSummary[];
  readonly courtPaymentMode?: "full" | "split";
  readonly courtPaidMinor?: number;
  readonly courtCurrency?: string;
};

export type PickupGuest = {
  readonly id: string;
  readonly givenName: string;
  readonly familyName: string;
};

/** The guided steps, in order: what, when and where, who, access, review. */
export const PICKUP_STEPS = [
  "Match",
  "When and where",
  "Players",
  "Access",
  "Review",
] as const;
export const LAST_STEP = PICKUP_STEPS.length - 1;

export const PICKUP_FORMATS: readonly PickupFormat[] = [
  "2s",
  "3s",
  "4s",
  "6s",
  "king-queen",
];
export const PICKUP_GENDERS: readonly PickupGender[] = [
  "open",
  "mixed",
  "womens",
  "mens",
];
export const PICKUP_DURATIONS = [60, 90, 120] as const;
export const PICKUP_TIMES = [
  { label: "9:00 AM", hour: 9 },
  { label: "12:00 PM", hour: 12 },
  { label: "5:00 PM", hour: 17 },
  { label: "7:00 PM", hour: 19 },
] as const;

/** A date as the local `YYYY-MM-DDTHH:MM` the draft keeps. */
export function localInputValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/** Two hours from now, on the next quarter hour. */
export function defaultPickupStart(now: number = Date.now()): string {
  const date = new Date(now + 2 * 60 * 60 * 1_000);
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  return localInputValue(date);
}

/** The seven days a host can pick from, at the draft's time of day. */
export function dayChoices(start: Date, now: Date = new Date()): Date[] {
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now);
    day.setHours(start.getHours(), start.getMinutes(), 0, 0);
    day.setDate(day.getDate() + index);
    return day;
  });
}

export function capacityForFormat(format: PickupFormat): number {
  return format === "2s"
    ? 4
    : format === "3s"
      ? 6
      : format === "4s"
        ? 8
        : format === "6s"
          ? 12
          : 8;
}

/** How many named guests still fit once a format's capacity applies. */
export function guestsThatFit(capacity: number, selectedCount: number): number {
  return Math.max(0, capacity - 1 - Math.min(selectedCount, capacity - 1));
}

export function formatLabel(format: PickupFormat): string {
  return format === "king-queen" ? "King / Queen" : format.toUpperCase();
}

export function matchTypeLabel(matchType: PickupMatchType): string {
  return matchType === "competitive" ? "Competitive" : "Casual";
}

export function genderLabel(gender: PickupGender): string {
  return gender === "open"
    ? "All players"
    : gender === "mixed"
      ? "Mixed"
      : gender === "womens"
        ? "Women"
        : "Men";
}

export function visibilityLabel(visibility: PickupVisibility): string {
  return visibility === "public" ? "Public" : "Link only";
}

/** The host plus everyone already named. */
export function placesTaken(selectedCount: number, guestCount: number): number {
  return selectedCount + guestCount + 1;
}

export function placesOpen(
  capacity: number,
  selectedCount: number,
  guestCount: number,
): number {
  return capacity - placesTaken(selectedCount, guestCount);
}

/** No more players or guests can be added beside the host. */
export function rosterFull(
  capacity: number,
  selectedCount: number,
  guestCount: number,
): boolean {
  return selectedCount + guestCount >= capacity - 1;
}

/** Why the host cannot leave a step yet; nothing when they can. */
export function stepError(input: {
  readonly step: number;
  readonly title: string;
  readonly venueName: string;
  readonly venueId?: string;
  readonly courtBookingId?: string;
  readonly start: Date;
  readonly capacity: number;
  readonly selectedCount: number;
  readonly guestCount: number;
  readonly now: number;
}): string | undefined {
  const { step, start } = input;
  if (step === 0 && input.title.trim().length < 3)
    return "Give the match a short, recognizable name.";
  if (
    step === 1 &&
    (input.venueName.trim().length < 2 || !Number.isFinite(start.getTime()))
  )
    return "Choose a valid place, day, and time.";
  if (step === 1 && input.venueId && !input.courtBookingId)
    return "This is a Duna venue. Reserve a court first so every player sees a confirmed time and court.";
  if (step === 1 && start.getTime() <= input.now)
    return "Choose a future start time.";
  if (
    step === 2 &&
    placesTaken(input.selectedCount, input.guestCount) > input.capacity
  )
    return "Remove a player or increase the match capacity.";
  return undefined;
}

/** True when the draft's start is a real time that has already passed. */
export function startIsPast(start: Date, now: number): boolean {
  return Number.isFinite(start.getTime()) && start.getTime() <= now;
}

/** The Sand Rating range a competitive match publishes, or why it cannot. */
export function ratingRange(input: {
  readonly enabled: boolean;
  readonly matchType: PickupMatchType;
  readonly minimum: string;
  readonly maximum: string;
}):
  | { readonly ok: true; readonly minimum?: number; readonly maximum?: number }
  | { readonly ok: false; readonly error: string } {
  if (!input.enabled || input.matchType !== "competitive") return { ok: true };
  const minimum = Number(input.minimum);
  const maximum = Number(input.maximum);
  if (
    !Number.isFinite(minimum) ||
    !Number.isFinite(maximum) ||
    minimum < 1 ||
    maximum > 8 ||
    maximum < minimum
  )
    return {
      ok: false,
      error: "Choose a Sand Rating range from 1.00 to 8.00.",
    };
  return { ok: true, minimum, maximum };
}

/** Why a guest cannot be added by name; nothing when they can. */
export function guestError(input: {
  readonly givenName: string;
  readonly familyName: string;
  readonly capacity: number;
  readonly selectedCount: number;
  readonly guestCount: number;
}): string | undefined {
  if (!input.givenName.trim() || !input.familyName.trim())
    return "Add the guest's first and last name.";
  if (placesTaken(input.selectedCount, input.guestCount) >= input.capacity)
    return "This match roster is full.";
  return undefined;
}

export function dayText(start: Date): string {
  return start.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function timeText(start: Date): string {
  return start.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "Saturday, June 6 at 5:00 PM", or nothing for a time that is not set. */
export function whenText(start: Date): string | undefined {
  if (!Number.isFinite(start.getTime())) return undefined;
  return `${dayText(start)} at ${timeText(start)}`;
}

export function courtWhenText(startsAt: string): string {
  return new Date(startsAt).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** A looking-to-play candidate's line: their Sand Rating and reliability. */
export function candidateLine(input: {
  readonly rating: number;
  readonly reliabilityScore?: number;
  readonly reliabilityLabel: string;
}): string {
  const reliability =
    input.reliabilityScore !== undefined
      ? `${input.reliabilityScore}% reliability`
      : input.reliabilityLabel.replaceAll("-", " ");
  return `Sand Rating ${input.rating.toFixed(2)} · ${reliability}`;
}

export interface PickupReceiptRow {
  readonly label: string;
  readonly value: string;
}

/** What the confirmation restates under the match: format, spots, money. */
export function pickupReceipt(input: {
  readonly format: PickupFormat;
  readonly matchType: PickupMatchType;
  readonly capacity: number;
  readonly court?: Pick<
    HostedMatchSeed,
    "courtPaidMinor" | "courtPaymentMode" | "courtCurrency"
  >;
}): PickupReceiptRow[] {
  return [
    {
      label: "Format",
      value: `${formatLabel(input.format)} · ${matchTypeLabel(input.matchType)}`,
    },
    { label: "Spots", value: `${input.capacity} total` },
    { label: "Match fee", value: "Free in Duna" },
    ...(input.court?.courtPaidMinor
      ? [
          {
            label:
              input.court.courtPaymentMode === "split"
                ? "Court, you paid"
                : "Court paid",
            value: formatMoney(
              input.court.courtPaidMinor,
              input.court.courtCurrency ?? "USD",
            ),
          },
        ]
      : []),
  ];
}

/** The live preview, as one sentence for a screen reader. */
export function previewSentence(input: {
  readonly title: string;
  readonly when?: string;
  readonly venueName: string;
  readonly format: PickupFormat;
  readonly matchType: PickupMatchType;
  readonly taken: number;
  readonly open: number;
}): string {
  return [
    `Player preview: ${input.title.trim() || "Match not named yet"}`,
    input.when,
    input.venueName.trim() || "Place not chosen yet",
    `${matchTypeLabel(input.matchType)} ${formatLabel(input.format)}`,
    `${input.taken} in, ${Math.max(0, input.open)} open`,
  ]
    .filter(Boolean)
    .join(". ");
}
