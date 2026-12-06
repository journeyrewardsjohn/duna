/**
 * Staff moments in Duna Pro (docs/product/moments.md): a calm note for a
 * session that filled, the first paid booking, a published event, a
 * finished tournament, with a puff at most; a coached player's rating
 * milestone is a plain note. Quieter than the Player by design: no burst,
 * no bloom, no haptic, nothing to share, and never an amount of money (the
 * server sends none). Pure.
 */
import type { DunaApiClient } from "../../../mobile-api";

export type StaffMoment = Awaited<
  ReturnType<DunaApiClient["operator"]["moments"]["pending"]["query"]>
>["moments"][number];

/** The kinds Pro draws; anything else from the server is left alone. */
export const STAFF_KINDS = [
  "session-filled",
  "first-paid-booking",
  "event-published",
  "tournament-finished",
  "player-rating-milestone",
] as const;

const isStaffKind = (kind: string) =>
  (STAFF_KINDS as readonly string[]).includes(kind);

export interface StaffNote {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  readonly accessibilityLabel: string;
  /** One small puff, or none. Never more, whatever size arrives. */
  readonly puff: boolean;
  /** The club's colour for the puff, when the moment carries one. */
  readonly clubColour?: string;
}

/** The note for a staff moment; `null` when it is not Pro's to draw. */
export function staffNote(moment: StaffMoment): StaffNote | null {
  if (!isStaffKind(moment.kind)) return null;
  const clubColour = moment.organization?.colour ?? moment.tone;
  return {
    key: moment.key,
    title: moment.title,
    detail: moment.detail,
    accessibilityLabel: moment.accessibilityLabel,
    // A player's milestone is a plain note; "none" stays none.
    puff: moment.kind !== "player-rating-milestone" && moment.size !== "none",
    ...(clubColour ? { clubColour } : {}),
  };
}

/** The newest staff moment this device has not shown. */
export function nextStaffMoment(
  pending: readonly StaffMoment[],
  seen: ReadonlySet<string>,
): StaffMoment | undefined {
  return [...pending]
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    .find((moment) => !seen.has(moment.key) && staffNote(moment) !== null);
}

export function parseKeys(stored: string | null): string[] {
  if (!stored) return [];
  try {
    const parsed = JSON.parse(stored) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

/** Adds keys, newest last, dropping the oldest past the limit. */
export function withKeys(
  current: readonly string[],
  added: readonly string[],
  limit = 200,
): string[] {
  const next = current.filter((key) => !added.includes(key));
  next.push(...new Set(added));
  return next.slice(Math.max(0, next.length - limit));
}
