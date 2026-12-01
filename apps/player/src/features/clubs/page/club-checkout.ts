/**
 * The club page's checkout rules (pure): the booking doors a club page
 * leads with, what is still required before paying, whether a purchase is
 * short of credits, and where a confirmation ends. Every confirmation ends
 * where the purchase is used; none ends on "Done".
 */
import type { PaymentCharge } from "@duna/core";
import {
  payButton,
  type CheckoutRequirement,
  type PayButton,
} from "../../payments/requirements";
import {
  buyLabel,
  isMembership,
  productHighlights,
  type CatalogItem,
  type CheckoutFacts,
  type PaymentKind,
  type Storefront,
} from "./club-page-model";

type Bookable = Pick<
  CatalogItem,
  "id" | "type" | "subtype" | "title" | "visibility"
>;

export interface BookingDoor {
  readonly kind: "private-lesson" | "small-group" | "court";
  readonly title: string;
  /** The offer's or venue's own name. */
  readonly line: string;
  readonly itemId?: string;
  readonly venueId?: string;
}

/**
 * The "Book" block a club page leads with: a private lesson, a small group,
 * then open play on a court, each only when the club offers it.
 */
export function bookingDoors(input: {
  readonly catalog: readonly Bookable[];
  readonly venues: readonly {
    readonly id: string;
    readonly name: string;
    readonly courtCount: number;
  }[];
}): readonly BookingDoor[] {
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

/** How many credits a purchase is short by; 0 when the wallet covers it. */
export function creditShortfall(input: {
  readonly needed: number | undefined;
  readonly balance: number | undefined;
}): number {
  if (!input.needed || input.balance === undefined) return 0;
  return Math.max(0, input.needed - input.balance);
}

export function shortfallLine(shortBy: number): string {
  return `You need ${shortBy} more credit${shortBy === 1 ? "" : "s"}`;
}

/** What a club product still requires before its button pays. */
export function productRequirements(input: {
  readonly facts: CheckoutFacts;
  readonly occurrenceChosen: boolean;
  readonly addMembership: boolean;
  readonly membershipTitle?: string;
  readonly membershipTermsAccepted: boolean;
  readonly recordingConsentAccepted: boolean;
}): readonly CheckoutRequirement[] {
  const { facts } = input;
  return [
    ...(facts.fixedSession
      ? [
          {
            id: "session",
            name: "a session",
            kind: "choice" as const,
            prompt: "Choose a session to continue",
            satisfied: input.occurrenceChosen,
          },
        ]
      : []),
    ...(facts.requiresMembership
      ? [
          {
            id: "add-membership",
            name: input.membershipTitle ?? "the club membership",
            kind: "choice" as const,
            prompt: `Add ${input.membershipTitle ?? "the membership"} to continue`,
            satisfied: input.addMembership,
          },
        ]
      : []),
    ...(facts.requiresRecordingConsent
      ? [
          {
            id: "recording",
            name: "the recording and transcript notice",
            kind: "agreement" as const,
            satisfied: input.recordingConsentAccepted,
          },
        ]
      : []),
    ...(facts.isMembershipOffer || facts.requiresMembership
      ? [
          {
            id: "membership-terms",
            name: "the membership terms",
            kind: "agreement" as const,
            satisfied: input.membershipTermsAccepted,
          },
        ]
      : []),
  ];
}

export function productPayButton(input: {
  readonly facts: CheckoutFacts;
  readonly requirements: readonly CheckoutRequirement[];
  readonly paymentKind: PaymentKind;
  readonly included: boolean;
}): PayButton {
  return payButton({
    requirements: input.requirements,
    readyLabel: buyLabel({
      checkingMembership: input.facts.checkingMembership,
      included: input.included,
      requiresMembership: input.facts.requiresMembership,
      paymentKind: input.paymentKind,
    }),
  });
}

/**
 * The review may be skipped only when it would say nothing new: one charge,
 * no tax, and exactly the price the buyer just tapped.
 */
export function reviewNeeded(input: {
  readonly charge?: PaymentCharge;
  readonly bundled: boolean;
  readonly shownPriceMinor?: number;
}): boolean {
  if (input.bundled || !input.charge) return input.bundled;
  return (
    input.charge.taxMinor > 0 ||
    input.charge.lines.length > 1 ||
    input.charge.totalMinor !== input.shownPriceMinor
  );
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
    }
  | { readonly kind: "club"; readonly label: string };

export interface Confirmation {
  readonly heading: string;
  readonly lines: readonly string[];
  readonly next: NextStep;
}

/** Where a confirmed purchase ends. */
export function confirmationFor(input: {
  readonly item: CatalogItem;
  readonly storefront: Pick<Storefront, "catalog" | "venues">;
  /** The membership bought with it, when one was required. */
  readonly membership?: CatalogItem;
  /** The session booked, when a time was chosen. */
  readonly occurrence?: {
    readonly startsAt: string;
    readonly endsAt: string;
    readonly label: string;
  };
  /** The purchase the buyer was making when they stopped to add credits. */
  readonly returnTo?: Pick<CatalogItem, "id" | "title">;
  readonly reserved?: boolean;
}): Confirmation {
  const { item, storefront } = input;
  const doors = bookingDoors(storefront);
  const firstDoor = doors[0];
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
    const bookable = storefront.catalog.find(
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
  if (isMembership(item)) {
    return {
      heading: "You're a member",
      lines: [
        ...(item.shortSummary ? [item.shortSummary] : []),
        ...productHighlights(item).slice(0, 4),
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
