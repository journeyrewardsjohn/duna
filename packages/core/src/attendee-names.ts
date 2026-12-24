/**
 * Who each place on a booking or ticket is for (docs/product/attendees.md).
 *
 * An organizer chooses, per catalog item and per ticket type, whether
 * checkout asks for the name on every place: `off`, `optional` or
 * `required`. A catalog item keeps its choice in
 * `configuration.attendeeNames`; a ticket type in `attendee_names`.
 */

export const attendeeNamePolicies = ["off", "optional", "required"] as const;
export type AttendeeNamePolicy = (typeof attendeeNamePolicies)[number];

export const ATTENDEE_NAME_MAX_LENGTH = 120;

/** One place as the buyer fills it in: a linked player, or a typed name. */
export interface AttendeeInput {
  readonly name?: string;
  /** The buyer, or a child they are the verified guardian of. */
  readonly personId?: string;
}

export function isAttendeeNamePolicy(
  value: unknown,
): value is AttendeeNamePolicy {
  return (attendeeNamePolicies as readonly unknown[]).includes(value);
}

/** True for an offer with set session times: a clinic, class or camp. */
export function isScheduledSessionOffer(item: {
  readonly type: string;
  readonly configuration: Readonly<Record<string, unknown>>;
}): boolean {
  const schedule = item.configuration.sessionSchedule;
  if (item.type !== "service" || !schedule || typeof schedule !== "object") {
    return false;
  }
  const mode = (schedule as { readonly mode?: unknown }).mode;
  return mode === "one-off" || mode === "recurring";
}

/**
 * The item's choice. An item saved before the setting existed asks for names
 * without insisting when it is a session people attend, and does not ask
 * otherwise, so no checkout that works today starts refusing.
 */
export function catalogAttendeeNamePolicy(item: {
  readonly type: string;
  readonly configuration: Readonly<Record<string, unknown>>;
}): AttendeeNamePolicy {
  // A plan belongs to the person who buys it.
  if (item.type === "plan") return "off";
  const chosen = item.configuration.attendeeNames;
  if (isAttendeeNamePolicy(chosen)) return chosen;
  return isScheduledSessionOffer(item) ? "optional" : "off";
}

/** A typed name as it is stored: one line, single spaces, or undefined. */
export function cleanAttendeeName(value: string | undefined) {
  const name = (value ?? "")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, ATTENDEE_NAME_MAX_LENGTH)
    .trim();
  return name || undefined;
}

/** The places the buyer actually filled in. */
export function filledAttendees(
  attendees: readonly AttendeeInput[] | undefined,
): readonly AttendeeInput[] {
  return (attendees ?? []).flatMap((attendee): AttendeeInput[] => {
    if (attendee.personId) return [{ personId: attendee.personId }];
    const name = cleanAttendeeName(attendee.name);
    return name ? [{ name }] : [];
  });
}

export type AttendeeProblem = "too-many" | "missing" | "same-person-twice";

/** What is wrong with the names for this many places, if anything. */
export function attendeeProblem(input: {
  readonly policy: AttendeeNamePolicy;
  readonly quantity: number;
  /** From `filledAttendees`. */
  readonly attendees: readonly AttendeeInput[];
}): AttendeeProblem | undefined {
  const { attendees, policy, quantity } = input;
  if (attendees.length > quantity) return "too-many";
  const people = attendees.flatMap((attendee) =>
    attendee.personId ? [attendee.personId] : [],
  );
  if (new Set(people).size !== people.length) return "same-person-twice";
  if (policy === "required" && attendees.length < quantity) return "missing";
  return undefined;
}

export function attendeeProblemMessage(
  problem: AttendeeProblem,
  noun: "player" | "ticket holder" | "person" = "person",
): string {
  if (problem === "too-many") {
    return "There are more names than places. Remove a name or add a place.";
  }
  if (problem === "same-person-twice") {
    return "The same person is on this booking twice. Choose someone else for one of the places.";
  }
  return `Add the name of each ${noun}.`;
}

/**
 * The person a booking is filed under: the buyer when they play or when
 * nobody on it has a Duna profile, otherwise the first player who has one.
 */
export function bookingParticipant(input: {
  readonly buyerPersonId: string;
  readonly participantPersonId?: string;
  readonly attendees?: readonly AttendeeInput[];
}): string {
  if (input.participantPersonId) return input.participantPersonId;
  const people = (input.attendees ?? []).flatMap((attendee) =>
    attendee.personId ? [attendee.personId] : [],
  );
  if (people.length === 0 || people.includes(input.buyerPersonId)) {
    return input.buyerPersonId;
  }
  return people[0]!;
}

/**
 * A booking on a roster, in words: everyone who was named, then how many
 * places have no name. The person it is filed under holds a place unless
 * every place is named for someone else.
 */
export function bookingRosterName(booking: {
  readonly personId: string;
  readonly displayName: string;
  readonly quantity: number;
  readonly attendees?: readonly {
    readonly name: string;
    readonly personId?: string;
  }[];
}): string {
  const attendees = booking.attendees ?? [];
  const filedPersonShown =
    attendees.length >= booking.quantity ||
    attendees.some((attendee) => attendee.personId === booking.personId);
  const names = [
    ...(filedPersonShown ? [] : [booking.displayName]),
    ...attendees.map((attendee) => attendee.name),
  ];
  const unnamed = booking.quantity - names.length;
  return `${names.join(", ")}${unnamed > 0 ? ` + ${unnamed}` : ""}`;
}
