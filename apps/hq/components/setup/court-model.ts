import type { OperatorWorkspace } from "@duna/api";
import type { CourtSurface } from "@duna/core";

/**
 * Courts' pure rules (H-LAST): weekly hours, the time words people read and
 * the booking-configuration input built from a court plus one section's
 * changes. No React, no I/O; `court-model.test.ts` pins them.
 */

export type Venue = OperatorWorkspace["venues"][number];
export type Court = Venue["courts"][number];
export type HoursBlock = Court["schedule"][number];
export type HoursMode = HoursBlock["mode"];

export const dayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const hoursModes: readonly {
  readonly value: HoursMode;
  readonly label: string;
}[] = [
  { value: "open", label: "Open play and booking" },
  { value: "rentals-only", label: "Court rentals only" },
  { value: "members-only", label: "Members only" },
  { value: "private-lessons-only", label: "Private lessons only" },
  { value: "group-only", label: "Group programs only" },
  { value: "league-reserved", label: "Reserved for leagues" },
  { value: "maintenance", label: "Maintenance" },
  { value: "blocked", label: "Closed" },
];

export const bookingAudiences = [
  { value: "public", label: "Anyone" },
  { value: "members", label: "Members" },
  { value: "tiers", label: "Chosen membership tiers" },
  { value: "staff", label: "Staff only" },
  { value: "none", label: "Not booked on its own" },
] as const;
export type BookingAudience = (typeof bookingAudiences)[number]["value"];

/** 420 → "07:00"; the end of the day (1440) is "00:00". */
export function minuteToTime(minute: number): string {
  if (minute >= 1440) return "00:00";
  const safe = Math.max(0, Math.round(minute));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

/** "07:30" → 450. An end time of "00:00" means midnight at the end of the day. */
export function timeToMinute(value: string, end = false): number {
  const [hour = "0", minute = "0"] = value.split(":");
  const total = Number(hour) * 60 + Number(minute);
  if (!Number.isFinite(total)) return 0;
  return end && total === 0 ? 1440 : total;
}

/** "7 AM–10 PM" for a minute range, in words people read. */
export function minuteRange(start: number, end: number): string {
  const words = (minute: number) =>
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: minute % 60 ? "2-digit" : undefined,
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2026, 0, 1, 0, minute)));
  return `${words(start)}–${words(end >= 1440 ? 0 : end)}`;
}

/** Is the court bookable at all in this window (not closed or maintenance)? */
export function isOpenMode(mode: HoursMode): boolean {
  return mode !== "blocked" && mode !== "maintenance";
}

/** "Every day · 7 AM–10 PM", "5 days a week · …", or "No weekly hours". */
export function hoursSummary(blocks: readonly HoursBlock[]): string {
  const open = blocks.filter((block) => isOpenMode(block.mode));
  if (open.length === 0) return "No weekly hours";
  const days = new Set(open.map((block) => block.weekday)).size;
  const earliest = Math.min(...open.map((block) => block.startsAtMinute));
  const latest = Math.max(...open.map((block) => block.endsAtMinute));
  return `${days === 7 ? "Every day" : `${days} day${days === 1 ? "" : "s"} a week`} · ${minuteRange(earliest, latest)}`;
}

/** What is wrong with a set of weekly hours, one sentence per problem. */
export function hoursProblems(blocks: readonly HoursBlock[]): string[] {
  const problems: string[] = [];
  for (const [weekday, day] of dayNames.entries()) {
    const windows = blocks
      .filter((block) => block.weekday === weekday)
      .sort((a, b) => a.startsAtMinute - b.startsAtMinute);
    if (windows.some((block) => block.endsAtMinute <= block.startsAtMinute)) {
      problems.push(`${day}: each window has to end after it starts.`);
    }
    for (let index = 1; index < windows.length; index += 1) {
      if (windows[index]!.startsAtMinute < windows[index - 1]!.endsAtMinute) {
        problems.push(`${day}: two windows overlap.`);
        break;
      }
    }
  }
  return problems;
}

/** The hours as the API takes them (no local ids). */
export function hoursInput(blocks: readonly HoursBlock[]) {
  return blocks.map(
    ({
      weekday,
      startsAtMinute,
      endsAtMinute,
      mode,
      effectiveFrom,
      effectiveTo,
    }) => ({
      weekday,
      startsAtMinute,
      endsAtMinute,
      mode,
      ...(effectiveFrom ? { effectiveFrom } : {}),
      ...(effectiveTo ? { effectiveTo } : {}),
    }),
  );
}

/** Whether two sets of hours differ (what a person would have to save). */
export function hoursChanged(
  saved: readonly HoursBlock[],
  draft: readonly HoursBlock[],
): boolean {
  return (
    JSON.stringify(hoursInput(saved)) !== JSON.stringify(hoursInput(draft))
  );
}

/** "60, 90, 120" → [60, 90, 120]: whole positive minutes, sorted, once each. */
export function parseLengths(value: string): number[] {
  return [
    ...new Set(
      value
        .split(/[,\s]+/)
        .map((part) => Number(part))
        .filter((minutes) => Number.isInteger(minutes) && minutes > 0),
    ),
  ].sort((a, b) => a - b);
}

/** The settings a court's booking configuration carries. */
export interface CourtSettings {
  readonly name: string;
  readonly surface: CourtSurface;
  readonly imageUrl: string;
  readonly lit: boolean;
  readonly capacity: number;
  readonly bookingPolicy: BookingAudience;
  readonly ratePlanId: string | null;
  readonly minimumDurationMinutes: number;
  readonly maximumDurationMinutes: number;
  readonly durationOptionsMinutes: readonly number[];
  readonly bookingIncrementMinutes: number;
  readonly bufferBeforeMinutes: number;
  readonly bufferAfterMinutes: number;
  readonly minimumNoticeMinutes: number;
  readonly maximumAdvanceDays: number;
  readonly policyTitle: string;
  readonly policyMarkdown: string;
  readonly refundBeforeHours: number;
  readonly creditBeforeHours: number;
  readonly lateCancellation: string;
  readonly requireFullScroll: boolean;
}

export function courtSettings(court: Court): CourtSettings {
  return {
    name: court.name,
    surface: court.surface as CourtSurface,
    imageUrl: court.imageUrl ?? "",
    lit: court.lit,
    capacity: court.capacity,
    bookingPolicy: court.bookingPolicy as BookingAudience,
    ratePlanId: court.ratePlanId ?? null,
    minimumDurationMinutes: court.minimumDurationMinutes,
    maximumDurationMinutes: court.maximumDurationMinutes,
    durationOptionsMinutes: court.durationOptionsMinutes,
    bookingIncrementMinutes: court.bookingIncrementMinutes,
    bufferBeforeMinutes: court.bufferBeforeMinutes,
    bufferAfterMinutes: court.bufferAfterMinutes,
    minimumNoticeMinutes: court.minimumNoticeMinutes,
    maximumAdvanceDays: court.maximumAdvanceDays,
    policyTitle: court.cancellationPolicy.title,
    policyMarkdown: court.cancellationPolicy.markdown,
    refundBeforeHours: court.cancellationPolicy.refundBeforeHours ?? 24,
    creditBeforeHours: court.cancellationPolicy.creditBeforeHours ?? 2,
    lateCancellation: court.cancellationPolicy.lateCancellation ?? "",
    requireFullScroll: Boolean(court.cancellationPolicy.requireFullScroll),
  };
}

/** What stops court settings from saving. Pure. */
export function settingsProblems(settings: CourtSettings): string[] {
  const problems: string[] = [];
  if (!settings.name.trim()) problems.push("Give the court a name.");
  if (!Number.isInteger(settings.capacity) || settings.capacity < 1)
    problems.push("Capacity is at least one player.");
  if (settings.maximumDurationMinutes < settings.minimumDurationMinutes)
    problems.push("The longest booking can't be shorter than the shortest.");
  if (settings.durationOptionsMinutes.length === 0)
    problems.push("Add at least one booking length, in minutes.");
  if (!settings.policyTitle.trim() || !settings.policyMarkdown.trim())
    problems.push("The cancellation policy needs a title and its words.");
  if (settings.creditBeforeHours > settings.refundBeforeHours)
    problems.push(
      "The credit cut-off can't be earlier than the refund cut-off.",
    );
  return problems;
}

/** The API input for a court's booking configuration. Pure. */
export function courtConfigInput(courtId: string, settings: CourtSettings) {
  return {
    courtId,
    name: settings.name.trim(),
    surface: settings.surface,
    imageUrl: settings.imageUrl.trim() || undefined,
    lit: settings.lit,
    bookingPolicy: settings.bookingPolicy,
    ratePlanId: settings.ratePlanId,
    capacity: settings.capacity,
    minimumDurationMinutes: settings.minimumDurationMinutes,
    maximumDurationMinutes: settings.maximumDurationMinutes,
    durationOptionsMinutes: [...settings.durationOptionsMinutes],
    bookingIncrementMinutes: settings.bookingIncrementMinutes,
    bufferBeforeMinutes: settings.bufferBeforeMinutes,
    bufferAfterMinutes: settings.bufferAfterMinutes,
    minimumNoticeMinutes: settings.minimumNoticeMinutes,
    maximumAdvanceDays: settings.maximumAdvanceDays,
    cancellationPolicy: {
      title: settings.policyTitle.trim(),
      markdown: settings.policyMarkdown.trim(),
      refundBeforeHours: settings.refundBeforeHours,
      creditBeforeHours: settings.creditBeforeHours,
      lateCancellation: settings.lateCancellation.trim() || undefined,
      requireFullScroll: settings.requireFullScroll,
    },
  };
}

/** The prompt the availability box hands to Ask Duna (the court and its time zone named). */
export function availabilityPrompt(
  request: string,
  courtName: string,
  timeZone: string,
): string {
  return `${request.trim()}\n\nFor ${courtName} (${timeZone}).`;
}

/** A local "YYYY-MM-DD" for an instant in a time zone. */
export function dateInZone(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** What stops a closure from saving: dates in order and a reason. Pure. */
export function closureProblem(input: {
  readonly startDate: string | null;
  readonly startTime: string;
  readonly endDate: string | null;
  readonly endTime: string;
  readonly reason: string;
}): string | undefined {
  if (!input.startDate || !input.endDate)
    return "Choose when it starts and ends.";
  const start = `${input.startDate}T${input.startTime}`;
  const end = `${input.endDate}T${input.endTime}`;
  if (end <= start) return "The closure has to end after it starts.";
  if (!input.reason.trim()) return "Say why, like net maintenance.";
  return undefined;
}
