/**
 * The rules of smart check-in with no database in them: the time window,
 * what blocks, and the order of the matches (docs/product/check-in.md,
 * "Window" and "Ranking").
 */
import type {
  CheckInBlocker,
  CheckInBlockerCode,
  CheckInMatch,
  CheckInSettings,
} from "../../contracts/check-in";

export const CHECK_IN_DEFAULTS: CheckInSettings = {
  opensMinutesBefore: 60,
  closesMinutesAfterEnd: 0,
  autoConfirm: false,
  autoConfirmSeconds: 3,
  selfCheckIn: false,
  arrivalCheckIn: true,
  arrivalRadiusMeters: 150,
};

/** Things that start within this long are listed as "too early". */
export const CHECK_IN_LOOK_AHEAD_MINUTES = 6 * 60;
/** Things that ended within this long are listed as "too late". */
export const CHECK_IN_LOOK_BACK_MINUTES = 2 * 60;

export type CheckInWindowState = "open" | "too-early" | "too-late";

export function checkInOpensAt(
  startsAt: Date,
  settings: Pick<CheckInSettings, "opensMinutesBefore">,
): Date {
  return new Date(startsAt.getTime() - settings.opensMinutesBefore * 60_000);
}

/** Open from `opensMinutesBefore` before the start to `closesMinutesAfterEnd` after the end, both ends included. */
export function checkInWindowState(input: {
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly at: Date;
  readonly settings: Pick<
    CheckInSettings,
    "opensMinutesBefore" | "closesMinutesAfterEnd"
  >;
}): CheckInWindowState {
  if (input.at < checkInOpensAt(input.startsAt, input.settings)) {
    return "too-early";
  }
  const closesAt =
    input.endsAt.getTime() + input.settings.closesMinutesAfterEnd * 60_000;
  return input.at.getTime() > closesAt ? "too-late" : "open";
}

/** Whether something is near enough in time to be listed at all. */
export function checkInIsNearby(input: {
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly at: Date;
}): boolean {
  return (
    input.startsAt.getTime() <=
      input.at.getTime() + CHECK_IN_LOOK_AHEAD_MINUTES * 60_000 &&
    input.endsAt.getTime() >=
      input.at.getTime() - CHECK_IN_LOOK_BACK_MINUTES * 60_000
  );
}

const WINDOW_WORDS: Record<"too-early" | "too-late", string> = {
  "too-early": "Check-in has not opened yet.",
  "too-late": "This has ended.",
};

export function windowBlocker(
  state: CheckInWindowState,
): CheckInBlocker | undefined {
  return state === "open"
    ? undefined
    : { code: state, message: WINDOW_WORDS[state] };
}

/** Most serious first: what the desk must sort out before anything else. */
const BLOCKER_ORDER: readonly CheckInBlockerCode[] = [
  "membership-lapsed",
  "payment-owed",
  "desk-hold",
  "waiver-unsigned",
  "too-late",
  "too-early",
];

export function orderBlockers(
  blockers: readonly CheckInBlocker[],
): CheckInBlocker[] {
  return [...blockers].sort(
    (left, right) =>
      BLOCKER_ORDER.indexOf(left.code) - BLOCKER_ORDER.indexOf(right.code),
  );
}

const STATE_RANK = { ready: 0, blocked: 1, "checked-in": 2 } as const;

/** A tie between kinds: a coach's arrival, then bookings, then walking in. */
const KIND_RANK: Record<CheckInMatch["target"]["kind"], number> = {
  "staff-arrival": 0,
  "catalog-session": 1,
  session: 1,
  "court-booking": 1,
  match: 1,
  "member-entry": 2,
};

function timeBlocked(match: CheckInMatch): number {
  // Only the clock is in the way: nearer to "ready" than a real blocker.
  return match.blockers.every(
    (blocker) => blocker.code === "too-early" || blocker.code === "too-late",
  )
    ? 0
    : 1;
}

/**
 * The order of the matches; the first is the best.
 *
 * 1. Ready, then blocked, then already checked in.
 * 2. Among blocked: only-the-clock before a real blocker.
 * 3. Something they booked (or coach) before open play they could walk in to.
 * 4. At this desk's place before anywhere else (when the place is known).
 * 5. Nearest start to the scan (something already under way counts as now).
 * 6. A coach's arrival before a booking.
 * 7. The id, so the order never flickers.
 */
export function rankMatches(
  matches: readonly CheckInMatch[],
  input: { readonly at: Date; readonly placeId?: string },
): CheckInMatch[] {
  const distance = (match: CheckInMatch) => {
    const starts = Date.parse(match.startsAt);
    const ends = Date.parse(match.endsAt);
    const at = input.at.getTime();
    return at >= starts && at <= ends ? 0 : Math.abs(starts - at);
  };
  const elsewhere = (match: CheckInMatch) =>
    input.placeId && match.placeId && match.placeId !== input.placeId ? 1 : 0;
  return [...matches].sort(
    (left, right) =>
      STATE_RANK[left.state] - STATE_RANK[right.state] ||
      timeBlocked(left) - timeBlocked(right) ||
      Number(!left.booked) - Number(!right.booked) ||
      elsewhere(left) - elsewhere(right) ||
      distance(left) - distance(right) ||
      KIND_RANK[left.target.kind] - KIND_RANK[right.target.kind] ||
      left.target.id.localeCompare(right.target.id),
  );
}

/** A junior is first name and last initial on every check-in surface. */
export function checkInDisplayName(person: {
  readonly displayName: string;
  readonly givenName?: string | null;
  readonly familyName?: string | null;
  readonly isMinor: boolean;
}): string {
  if (!person.isMinor) return person.displayName;
  const words = person.displayName.trim().split(/\s+/);
  const first = person.givenName?.trim() || words[0] || "Junior";
  const last =
    person.familyName?.trim() || (words.length > 1 ? words.at(-1)! : "");
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first;
}

/** Auto-confirm applies when exactly one match is ready (nothing blocks it). */
export function autoConfirmTarget(
  matches: readonly CheckInMatch[],
  settings: Pick<CheckInSettings, "autoConfirm">,
): CheckInMatch | undefined {
  if (!settings.autoConfirm) return undefined;
  const ready = matches.filter((match) => match.state === "ready");
  return ready.length === 1 ? ready[0] : undefined;
}
