/**
 * The club page's checkout rules (pure): the booking doors a club page
 * leads with, what is still required before paying, whether a purchase is
 * short of credits, and where a confirmation ends. Every confirmation ends
 * where the purchase is used; none ends on "Done".
 */
import type { PaymentCharge } from "@duna/core";
import {
  bookingDoors,
  purchaseConfirmation,
  type BookingDoor,
  type Confirmation,
  type NextStep,
} from "@duna/tideline-core/purchase-confirmation";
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

export { bookingDoors, type BookingDoor };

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

export type { Confirmation, NextStep };

/** Where a confirmed purchase ends (the rule is shared with the web). */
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
  return purchaseConfirmation({
    item: input.item,
    club: input.storefront,
    includes: isMembership(input.item) ? productHighlights(input.item) : [],
    membership: input.membership,
    occurrence: input.occurrence,
    returnTo: input.returnTo,
    reserved: input.reserved,
  });
}
