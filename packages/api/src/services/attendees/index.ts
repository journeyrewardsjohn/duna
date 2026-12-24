/**
 * Who each place on a booking or ticket is for
 * (docs/product/attendees.md). The names are checked here, once, for both
 * checkouts; the rows are read here for every roster, list and door.
 *
 * A place is a linked player (the buyer, or a child they are the verified
 * guardian of) or a typed name. Only a linked player is registered: they
 * join the club's people and cannot hold two places in one session.
 */
import {
  attendeeProblem,
  attendeeProblemMessage,
  filledAttendees,
  type AttendeeInput,
  type AttendeeNamePolicy,
} from "@duna/core";
import {
  catalogBookingAttendees,
  catalogFulfillments,
  getDatabase,
  people,
} from "@duna/db";
import { and, asc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { ApiActor } from "../../context";

export const attendeeInputSchema = z.object({
  /** A typed name, for someone without a linked Duna profile. */
  name: z.string().trim().max(120).optional(),
  /** The buyer, or a child they are the verified guardian of. */
  personId: z.string().uuid().optional(),
});

export interface Attendee {
  readonly position: number;
  readonly name: string;
  readonly personId?: string;
}

export class AttendeeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AttendeeError";
  }
}

/**
 * The places as they will be stored. Throws `AttendeeError` when the names
 * do not fit the booking, and whatever `assertMayBookFor` throws when the
 * buyer may not book for someone they chose. Writes nothing.
 */
export async function resolveAttendees(input: {
  readonly actor: ApiActor;
  readonly policy: AttendeeNamePolicy;
  readonly quantity: number;
  readonly attendees?: readonly AttendeeInput[];
  /** Fills a single required place, so a one-place checkout never fails. */
  readonly solePersonId: string;
  /** Sessions register linked players even when names are not asked for. */
  readonly registersPlayers: boolean;
  readonly noun: "player" | "ticket holder" | "person";
  readonly assertMayBookFor: (personId: string) => Promise<void>;
}): Promise<readonly Attendee[]> {
  let places = filledAttendees(input.attendees);
  if (input.policy === "off") {
    places = input.registersPlayers
      ? places.filter((place) => place.personId)
      : [];
  }
  if (
    input.policy === "required" &&
    input.quantity === 1 &&
    places.length === 0
  ) {
    places = [{ personId: input.solePersonId }];
  }
  const problem = attendeeProblem({
    policy: input.policy,
    quantity: input.quantity,
    attendees: places,
  });
  if (problem) {
    throw new AttendeeError(attendeeProblemMessage(problem, input.noun));
  }
  const personIds = places.flatMap((place) =>
    place.personId ? [place.personId] : [],
  );
  for (const personId of personIds) {
    if (personId !== input.actor.personId) {
      await input.assertMayBookFor(personId);
    }
  }
  const names = new Map(
    personIds.length === 0
      ? []
      : (
          await getDatabase()
            .select({ id: people.id, displayName: people.displayName })
            .from(people)
            .where(inArray(people.id, personIds))
        ).map((person) => [person.id, person.displayName] as const),
  );
  return places.map((place, index) => {
    const name = place.personId ? names.get(place.personId) : place.name;
    if (!name) throw new AttendeeError("One of these people was not found.");
    return {
      position: index + 1,
      name: name.slice(0, 120),
      ...(place.personId ? { personId: place.personId } : {}),
    };
  });
}

/** The named places of many bookings in one query, in place order. */
export async function attendeesByBooking(
  fulfillmentIds: readonly string[],
): Promise<ReadonlyMap<string, readonly Attendee[]>> {
  const byBooking = new Map<string, Attendee[]>();
  if (fulfillmentIds.length === 0) return byBooking;
  const rows = await getDatabase()
    .select()
    .from(catalogBookingAttendees)
    .where(
      inArray(catalogBookingAttendees.catalogFulfillmentId, [
        ...new Set(fulfillmentIds),
      ]),
    )
    .orderBy(asc(catalogBookingAttendees.position));
  for (const row of rows) {
    const list = byBooking.get(row.catalogFulfillmentId) ?? [];
    list.push({
      position: row.position,
      name: row.name,
      ...(row.personId ? { personId: row.personId } : {}),
    });
    byBooking.set(row.catalogFulfillmentId, list);
  }
  return byBooking;
}

/**
 * The Duna players on a booking. When every place is named, only the named
 * people play; otherwise the person the booking is filed under does too.
 */
export function bookingPlayerIds(booking: {
  readonly personId: string;
  readonly quantity: number;
  readonly attendees: readonly { readonly personId?: string | null }[];
}): readonly string[] {
  const linked = booking.attendees.flatMap((attendee) =>
    attendee.personId ? [attendee.personId] : [],
  );
  return booking.attendees.length >= booking.quantity
    ? linked
    : [...new Set([booking.personId, ...linked])];
}

/** SQL: this fulfillment is filed under, or names, one of these people. */
export function bookingIncludesPerson(personIds: readonly string[]): SQL {
  if (personIds.length === 0) return sql`false`;
  return or(
    inArray(catalogFulfillments.personId, [...personIds]),
    sql`EXISTS (${getDatabase()
      .select({ one: sql`1` })
      .from(catalogBookingAttendees)
      .where(
        and(
          eq(
            catalogBookingAttendees.catalogFulfillmentId,
            catalogFulfillments.id,
          ),
          inArray(catalogBookingAttendees.personId, [...personIds]),
        ),
      )})`,
  )!;
}
