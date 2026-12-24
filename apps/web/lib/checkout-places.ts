import {
  cleanAttendeeName,
  type AttendeeInput,
  type AttendeeNamePolicy,
} from "@duna/core";

/**
 * The places on a checkout as the buyer fills them in: one row per place,
 * each a person from their account or a typed name
 * (docs/product/attendees.md). Pure, shared by the club catalog and event
 * ticket checkouts. The server checks everything again.
 */

/** The buyer's own row; signed out, it has no person id until they sign in. */
export const SELF_KEY = "self";

/** Someone the buyer can put on a place with one tap. */
export interface PlacePerson {
  readonly key: string;
  readonly personId?: string;
  readonly name: string;
  /** Their photo; initials show without one. */
  readonly avatarUrl?: string;
}

export interface CheckoutPlace {
  /** A `PlacePerson` key, when the place is for someone on the account. */
  readonly key?: string;
  readonly name: string;
}

export const emptyPlace: CheckoutPlace = { name: "" };

const isBlank = (place: CheckoutPlace) =>
  !place.key && !cleanAttendeeName(place.name);

interface PersonOnAccount {
  readonly id: string;
  readonly displayName: string;
  readonly avatarUrl?: string;
}

/** The buyer and the children they may book for. */
export function placePeople(input: {
  readonly self?: PersonOnAccount;
  readonly household?: readonly {
    readonly person: PersonOnAccount;
    readonly role: "guardian" | "dependent";
    readonly verified: boolean;
    readonly canApproveSpending: boolean;
  }[];
}): readonly PlacePerson[] {
  return [
    {
      key: SELF_KEY,
      ...(input.self ? { personId: input.self.id } : {}),
      name: input.self?.displayName ?? "You",
      ...(input.self?.avatarUrl ? { avatarUrl: input.self.avatarUrl } : {}),
    },
    ...(input.household ?? [])
      .filter(
        (member) =>
          member.role === "dependent" &&
          member.verified &&
          member.canApproveSpending,
      )
      .map((member) => ({
        key: member.person.id,
        personId: member.person.id,
        name: member.person.displayName,
        ...(member.person.avatarUrl
          ? { avatarUrl: member.person.avatarUrl }
          : {}),
      })),
  ];
}

/** Adds empty places, or takes places away: the last empty one first. */
export function setPlaceCount(
  places: readonly CheckoutPlace[],
  count: number,
): readonly CheckoutPlace[] {
  const next = [...places];
  while (next.length < count) next.push(emptyPlace);
  while (next.length > Math.max(1, count)) {
    const blank = next.findLastIndex(isBlank);
    next.splice(blank === -1 ? next.length - 1 : blank, 1);
  }
  return next;
}

/**
 * One tap on a person: takes them off if they are on, otherwise puts them on
 * the first empty place, or on a new place when there is room.
 */
export function togglePlacePerson(
  places: readonly CheckoutPlace[],
  key: string,
  maximum: number,
): readonly CheckoutPlace[] {
  if (places.some((place) => place.key === key)) {
    return places.map((place) => (place.key === key ? emptyPlace : place));
  }
  const open = places.findIndex(isBlank);
  if (open !== -1) {
    return places.map((place, index) =>
      index === open ? { key, name: "" } : place,
    );
  }
  return places.length < maximum ? [...places, { key, name: "" }] : places;
}

export function setPlaceName(
  places: readonly CheckoutPlace[],
  index: number,
  name: string,
): readonly CheckoutPlace[] {
  return places.map((place, at) => (at === index ? { name } : place));
}

/** Whether the names setting is met: every place when it is required. */
export function placesComplete(
  places: readonly CheckoutPlace[],
  policy: AttendeeNamePolicy,
): boolean {
  return policy !== "required" || !places.some(isBlank);
}

/** What the checkout sends: a person where there is one, else the name. */
export function placesToAttendees(
  places: readonly CheckoutPlace[],
  people: readonly PlacePerson[],
): AttendeeInput[] {
  return places.map((place) => {
    const person = people.find((candidate) => candidate.key === place.key);
    if (person?.personId) return { personId: person.personId };
    const name = cleanAttendeeName(place.name);
    return name ? { name } : {};
  });
}
