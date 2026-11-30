/**
 * Training's words and shapes (M-P8), pure and unit-tested
 * (`training-model.test.ts`). Every number says what it is: planned load is
 * the coach's 0 to 100 plan for a session, not a measurement; touches are
 * the drills' typical count, an estimate.
 */
import type { PracticeBlock, TrainingEvent } from "./preview-training";

/** Blocks that start together (two courts at once), in start order. Pure. */
export function blockGroups(
  blocks: readonly PracticeBlock[],
): (readonly [minute: number, blocks: PracticeBlock[]])[] {
  const groups = new Map<number, PracticeBlock[]>();
  for (const block of [...blocks].sort((a, b) => a.sequence - b.sequence)) {
    groups.set(block.startsAtMinute, [
      ...(groups.get(block.startsAtMinute) ?? []),
      block,
    ]);
  }
  return [...groups.entries()].sort(([a], [b]) => a - b);
}

/** "7 of 16 sessions done" and the fraction, or null with none scheduled. Pure. */
export function programProgress(program: {
  readonly completedSessionCount: number;
  readonly scheduledSessionCount: number;
}): { readonly fraction: number; readonly label: string } | null {
  if (program.scheduledSessionCount <= 0) return null;
  const done = Math.min(
    program.completedSessionCount,
    program.scheduledSessionCount,
  );
  return {
    fraction: done / program.scheduledSessionCount,
    label: `${done} of ${program.scheduledSessionCount} sessions done`,
  };
}

/** "Atlantic Coast Open in 17 days" (dates are calendar dates). Pure. */
export function milestoneLine(
  milestone: { readonly title: string; readonly startsOn: string },
  now: number,
): string {
  const [year, month, day] = milestone.startsOn.split("-").map(Number);
  const today = new Date(now);
  const days = Math.round(
    (Date.UTC(year!, month! - 1, day!) -
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) /
      86_400_000,
  );
  if (days < 0) return milestone.title;
  if (days === 0) return `${milestone.title} today`;
  if (days === 1) return `${milestone.title} tomorrow`;
  return `${milestone.title} in ${days} days`;
}

export const KIND_LABELS: Readonly<Record<TrainingEvent["kind"], string>> = {
  practice: "Practice",
  tournament: "Tournament",
  travel: "Travel",
  recovery: "Recovery",
  strength: "Strength",
  conditioning: "Conditioning",
  plyometrics: "Plyometrics",
  film: "Film session",
  meeting: "Team meeting",
  assessment: "Assessment",
  rest: "Rest",
};

/** "Planned load 68 of 100". Pure. */
export function loadLabel(load: number): string {
  return `Planned load ${load} of 100`;
}

/** "Sun, Nov 29 · 5:00 PM" in the session's own time zone. Pure. */
export function sessionWhen(event: {
  readonly startsAt: string;
  readonly timezone: string;
}): string {
  const start = new Date(event.startsAt);
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: event.timezone,
  }).format(start);
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: event.timezone,
  }).format(start);
  return `${day} · ${time}`;
}

/** The recent session still waiting for the player's check-in, if any. Pure. */
export function pendingCheckIn(
  recent: readonly TrainingEvent[],
): TrainingEvent | undefined {
  return recent.find((session) => !session.response?.submittedAt);
}
