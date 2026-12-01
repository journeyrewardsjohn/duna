/**
 * Choosing a coach, a day and a time for a lesson bought without one (pure).
 * Every coach, day and time comes from the server's answer; nothing is made
 * up here and nothing is shown that the server did not offer. The picker is
 * one screen with three choices in order, and each choice narrows the next.
 */

export interface LessonCoach {
  readonly personId: string;
  readonly displayName: string;
}

/** One open time, with the coaches free to take it. */
export interface LessonTime {
  readonly startsAt: string;
  readonly endsAt: string;
  /** The club's own calendar date and wall time: "2026-12-05", "09:00". */
  readonly localDate: string;
  readonly localTime: string;
  readonly coachPersonIds: readonly string[];
}

/** "Any coach": the club assigns one of the coaches free at that time. */
export const ANY_COACH = "any";

export interface LessonSelection {
  /** A coach's person id, or `ANY_COACH`. Absent until chosen. */
  readonly coach?: string;
  readonly localDate?: string;
  readonly startsAt?: string;
}

function offered(time: LessonTime, coach: string | undefined): boolean {
  if (!coach) return false;
  return coach === ANY_COACH || time.coachPersonIds.includes(coach);
}

/** The coaches who have at least one open time, in the server's order. */
export function lessonCoaches(input: {
  readonly coaches: readonly LessonCoach[];
  readonly times: readonly LessonTime[];
}): readonly (LessonCoach & { readonly openTimes: number })[] {
  return input.coaches
    .map((coach) => ({
      ...coach,
      openTimes: input.times.filter((time) =>
        time.coachPersonIds.includes(coach.personId),
      ).length,
    }))
    .filter((coach) => coach.openTimes > 0);
}

/** The days the chosen coach has an open time, soonest first. */
export function lessonDays(
  times: readonly LessonTime[],
  coach: string | undefined,
): readonly { readonly localDate: string; readonly openTimes: number }[] {
  const counts = new Map<string, number>();
  for (const time of times) {
    if (!offered(time, coach)) continue;
    counts.set(time.localDate, (counts.get(time.localDate) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([localDate, openTimes]) => ({ localDate, openTimes }));
}

/** The open times on the chosen day with the chosen coach, earliest first. */
export function lessonTimesOn(
  times: readonly LessonTime[],
  selection: Pick<LessonSelection, "coach" | "localDate">,
): readonly LessonTime[] {
  return times
    .filter(
      (time) =>
        offered(time, selection.coach) &&
        time.localDate === selection.localDate,
    )
    .toSorted((left, right) => left.startsAt.localeCompare(right.startsAt));
}

/**
 * A selection that still matches what the server offers: changing the coach,
 * or a refresh in which a time was taken, clears the day or time it no
 * longer covers instead of leaving a stale choice selected.
 */
export function reconcileLessonSelection(
  times: readonly LessonTime[],
  selection: LessonSelection,
): LessonSelection {
  if (!selection.coach) return {};
  const days = lessonDays(times, selection.coach);
  if (days.length === 0) return {};
  const localDate = days.some((day) => day.localDate === selection.localDate)
    ? selection.localDate
    : undefined;
  if (!localDate) return { coach: selection.coach };
  const open = lessonTimesOn(times, { coach: selection.coach, localDate });
  return {
    coach: selection.coach,
    localDate,
    ...(open.some((time) => time.startsAt === selection.startsAt)
      ? { startsAt: selection.startsAt }
      : {}),
  };
}

export type LessonStep = "coach" | "day" | "time" | "confirm";

/** The first choice still to make. */
export function lessonStep(selection: LessonSelection): LessonStep {
  if (!selection.coach) return "coach";
  if (!selection.localDate) return "day";
  if (!selection.startsAt) return "time";
  return "confirm";
}

/** What the button says while a choice is missing, and what it leads to. */
export function lessonButton(selection: LessonSelection): {
  readonly label: string;
  readonly ready: boolean;
  readonly target?: Exclude<LessonStep, "confirm">;
} {
  const step = lessonStep(selection);
  if (step === "coach") {
    return { label: "Choose a coach to continue", ready: false, target: step };
  }
  if (step === "day") {
    return { label: "Choose a day to continue", ready: false, target: step };
  }
  if (step === "time") {
    return { label: "Choose a time to continue", ready: false, target: step };
  }
  return { label: "Book this time", ready: true };
}

/** The coach to ask the server for; none when the club should assign one. */
export function requestedCoach(selection: LessonSelection): string | undefined {
  return selection.coach && selection.coach !== ANY_COACH
    ? selection.coach
    : undefined;
}

const DAY = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** "Sat, Dec 5" from the club's own calendar date. */
export function lessonDayLabel(localDate: string): string {
  return DAY.format(new Date(`${localDate}T00:00:00Z`));
}

/** "9:00 AM" from the club's own wall time. */
export function lessonTimeLabel(localTime: string): string {
  const [hour = 0, minute = 0] = localTime.split(":").map(Number);
  const suffix = hour < 12 ? "AM" : "PM";
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${String(minute).padStart(2, "0")} ${suffix}`;
}

/** "Sat, Dec 5 at 9:00 AM with Ana Costa" for the confirmation. */
export function lessonSummary(input: {
  readonly time: Pick<LessonTime, "localDate" | "localTime">;
  readonly coachName?: string;
}): string {
  const when = `${lessonDayLabel(input.time.localDate)} at ${lessonTimeLabel(input.time.localTime)}`;
  return input.coachName ? `${when} with ${input.coachName}` : when;
}
