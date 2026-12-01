/**
 * Where a confirmed purchase ends (pure, shared by the app and the web).
 * Every confirmation ends where the purchase is used: a membership on what
 * it unlocks and the first thing to book, a session on its booking, a lesson
 * bought without a time on choosing one, credits on what they were for.
 * None ends on "Done". Words about an offer are the club's own, passed in.
 */

export interface ConfirmationOffer {
  readonly id: string;
  readonly type: string;
  readonly subtype: string;
  readonly title: string;
  readonly visibility?: string;
  readonly allowCredits?: boolean;
  readonly shortSummary?: string | null;
}

export interface BookingDoor {
  readonly kind: "private-lesson" | "small-group" | "court";
  readonly title: string;
  /** The offer's or venue's own name. */
  readonly line: string;
  readonly itemId?: string;
  readonly venueId?: string;
}

export interface ConfirmationClub {
  readonly catalog: readonly ConfirmationOffer[];
  readonly venues: readonly {
    readonly id: string;
    readonly name: string;
    readonly courtCount: number;
  }[];
}

/**
 * The "Book" block a club page leads with: a private lesson, a small group,
 * then a court, each only when the club offers it, always in that order.
 */
export function bookingDoors(input: ConfirmationClub): readonly BookingDoor[] {
  const service = (subtype: string) =>
    input.catalog.find(
      (item) =>
        item.type === "service" &&
        item.subtype === subtype &&
        item.visibility !== "private",
    );
  const lesson = service("private-lesson");
  const group = service("group-lesson");
  const venue = input.venues.find((entry) => entry.courtCount > 0);
  const doors: BookingDoor[] = [];
  if (lesson) {
    doors.push({
      kind: "private-lesson",
      title: "Book a private lesson",
      line: lesson.title,
      itemId: lesson.id,
    });
  }
  if (group) {
    doors.push({
      kind: "small-group",
      title: "Book a small group",
      line: group.title,
      itemId: group.id,
    });
  }
  if (venue) {
    doors.push({
      kind: "court",
      title: "Book a court",
      line: venue.name,
      venueId: venue.id,
    });
  }
  return doors;
}

export type NextStep =
  /** Back to the purchase the credits were for, ready to confirm. */
  | {
      readonly kind: "resume-purchase";
      readonly itemId: string;
      readonly label: string;
    }
  /** Into an offer's booking flow. */
  | {
      readonly kind: "open-item";
      readonly itemId: string;
      readonly label: string;
    }
  | {
      readonly kind: "book-court";
      readonly venueId: string;
      readonly label: string;
    }
  /** A booked session: the booking itself, with calendar and directions. */
  | {
      readonly kind: "booking";
      readonly label: string;
      readonly startsAt: string;
      readonly endsAt: string;
    }
  /** Choose the coach and time for a service bought without one. */
  | {
      readonly kind: "pick-time";
      readonly itemId: string;
      readonly label: string;
      /** The paid order to choose a time for, once the caller knows it. */
      readonly orderId?: string;
    }
  | { readonly kind: "club"; readonly label: string };

export interface Confirmation {
  readonly heading: string;
  readonly lines: readonly string[];
  readonly next: NextStep;
}

const isMembershipOffer = (item: ConfirmationOffer) =>
  item.type === "plan" && item.subtype === "membership";

/** Where a confirmed purchase ends. */
export function purchaseConfirmation(input: {
  readonly item: ConfirmationOffer;
  readonly club: ConfirmationClub;
  /** What the offer unlocks, in the club's own words (for a membership). */
  readonly includes?: readonly string[];
  /** The membership bought with it, when one was required. */
  readonly membership?: Pick<ConfirmationOffer, "title">;
  /** The session booked, when a time was chosen. */
  readonly occurrence?: {
    readonly startsAt: string;
    readonly endsAt: string;
    readonly label: string;
  };
  /** The purchase the buyer was making when they stopped to add credits. */
  readonly returnTo?: Pick<ConfirmationOffer, "id" | "title">;
  readonly reserved?: boolean;
}): Confirmation {
  const { item, club } = input;
  const firstDoor = bookingDoors(club)[0];
  const doorStep = (): NextStep =>
    firstDoor?.itemId
      ? { kind: "open-item", itemId: firstDoor.itemId, label: firstDoor.title }
      : firstDoor?.venueId
        ? {
            kind: "book-court",
            venueId: firstDoor.venueId,
            label: firstDoor.title,
          }
        : { kind: "club", label: "See what's on at the club" };
  const memberLine = input.membership
    ? `You're a member: ${input.membership.title} is active.`
    : undefined;

  if (item.subtype === "credit-pack") {
    const bookable = club.catalog.find(
      (entry) => entry.type === "service" && entry.allowCredits,
    );
    return {
      heading: "Credits added",
      lines: [memberLine].filter((line): line is string => Boolean(line)),
      next: input.returnTo
        ? {
            kind: "resume-purchase",
            itemId: input.returnTo.id,
            label: `Continue with ${input.returnTo.title}`,
          }
        : bookable
          ? {
              kind: "open-item",
              itemId: bookable.id,
              label: `Use them: ${bookable.title}`,
            }
          : doorStep(),
    };
  }
  if (isMembershipOffer(item)) {
    return {
      heading: "You're a member",
      lines: [
        ...(item.shortSummary ? [item.shortSummary] : []),
        ...(input.includes ?? []).slice(0, 4),
      ],
      next: doorStep(),
    };
  }
  if (input.occurrence) {
    return {
      heading: input.reserved ? "Place reserved" : "You're booked",
      lines: [
        `${item.title} · ${input.occurrence.label}`,
        ...(memberLine ? [memberLine] : []),
      ],
      next: {
        kind: "booking",
        label: "Add to calendar",
        startsAt: input.occurrence.startsAt,
        endsAt: input.occurrence.endsAt,
      },
    };
  }
  if (item.type === "service") {
    return {
      heading: `${item.title} is yours`,
      lines: [
        "Next: choose your coach and a time.",
        ...(memberLine ? [memberLine] : []),
      ],
      next: { kind: "pick-time", itemId: item.id, label: "Pick a time" },
    };
  }
  return {
    heading: `${item.title} is yours`,
    lines: memberLine ? [memberLine] : [],
    next: doorStep(),
  };
}

/** A credit balance that changed: what to roll from and to, and "+N". */
export function creditChange(input: {
  readonly before: number | undefined;
  readonly after: number | undefined;
}):
  | {
      readonly before: number;
      readonly after: number;
      /** "+10 credits"; absent when the balance did not go up. */
      readonly added?: string;
    }
  | undefined {
  if (input.before === undefined || input.after === undefined) return undefined;
  if (input.before === input.after) return undefined;
  const added = input.after - input.before;
  return {
    before: input.before,
    after: input.after,
    ...(added > 0
      ? { added: `+${added} credit${added === 1 ? "" : "s"}` }
      : {}),
  };
}
