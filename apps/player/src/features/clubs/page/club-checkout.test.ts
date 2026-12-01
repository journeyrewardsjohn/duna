import { describe, expect, it } from "vitest";
import {
  bookingDoors,
  confirmationFor,
  creditShortfall,
  productPayButton,
  productRequirements,
  reviewNeeded,
  shortfallLine,
} from "./club-checkout";
import type { CatalogItem, CheckoutFacts } from "./club-page-model";

const item = (extra: Partial<CatalogItem>): CatalogItem =>
  ({
    id: "item",
    type: "service",
    subtype: "private-lesson",
    slug: "item",
    title: "Private lesson",
    visibility: "public",
    allowCard: true,
    allowCredits: true,
    allowCash: false,
    membershipRequired: false,
    configuration: {},
    variants: [],
    upcomingOccurrences: [],
    ...extra,
  }) as unknown as CatalogItem;

const lesson = item({ id: "lesson" });
const group = item({
  id: "group",
  subtype: "group-lesson",
  title: "Small group",
});
const pack = item({
  id: "pack",
  type: "plan",
  subtype: "credit-pack",
  title: "3 credits",
});
const membership = item({
  id: "member",
  type: "plan",
  subtype: "membership",
  title: "Academy Membership",
  shortSummary: "Member pricing and priority booking.",
});
const venues = [{ id: "venue", name: "North courts", courtCount: 4 }];
const storefront = {
  catalog: [pack, group, lesson, membership],
  venues,
} as never;

const facts = (extra: Partial<CheckoutFacts>): CheckoutFacts =>
  ({
    cardPrices: [],
    installmentCount: 0,
    installmentAmountMinor: 0,
    installmentsAvailable: false,
    annualSavings: 0,
    isMembershipOffer: false,
    paymentKinds: ["credit"],
    requiresMembership: false,
    checkingMembership: false,
    fixedSession: false,
    requiresRecordingConsent: false,
    ...extra,
  }) as CheckoutFacts;

describe("the club page leads with booking", () => {
  it("offers a private lesson, a small group, then a court, from what exists", () => {
    expect(bookingDoors(storefront).map((door) => door.kind)).toEqual([
      "private-lesson",
      "small-group",
      "court",
    ]);
    expect(
      bookingDoors({
        catalog: [pack],
        venues: [{ ...venues[0]!, courtCount: 0 }],
      }),
    ).toEqual([]);
  });
});

describe("the pay button on a club product", () => {
  const requirements = (state: {
    terms?: boolean;
    add?: boolean;
    session?: boolean;
  }) =>
    productRequirements({
      facts: facts({ requiresMembership: true, fixedSession: true }),
      occurrenceChosen: state.session ?? true,
      addMembership: state.add ?? true,
      membershipTitle: "Academy Membership",
      membershipTermsAccepted: state.terms ?? false,
      recordingConsentAccepted: false,
    });
  const button = (state: Parameters<typeof requirements>[0]) =>
    productPayButton({
      facts: facts({ requiresMembership: true }),
      requirements: requirements(state),
      paymentKind: "credit",
      included: false,
    });

  it("says what is missing and where, in order", () => {
    expect(button({ session: false })).toMatchObject({
      label: "Choose a session to continue",
      target: "session",
      ready: false,
    });
    expect(button({ add: false })).toMatchObject({
      label: "Add Academy Membership to continue",
      target: "add-membership",
    });
    expect(button({})).toMatchObject({
      label: "Agree to the membership terms to continue",
      target: "membership-terms",
      remaining: "1 of 1 agreement left",
    });
  });

  it("reads the action once everything is satisfied", () => {
    expect(button({ terms: true })).toMatchObject({
      label: "Add membership and buy",
      ready: true,
    });
  });
});

describe("credits", () => {
  it("knows when a purchase is short, and by how many", () => {
    expect(creditShortfall({ needed: 3, balance: 2 })).toBe(1);
    expect(shortfallLine(1)).toBe("You need 1 more credit");
    expect(creditShortfall({ needed: 3, balance: 0 })).toBe(3);
    expect(shortfallLine(3)).toBe("You need 3 more credits");
    expect(creditShortfall({ needed: 3, balance: 3 })).toBe(0);
    expect(creditShortfall({ needed: 3, balance: undefined })).toBe(0);
  });

  it("a top-up made for a purchase returns to that purchase", () => {
    expect(
      confirmationFor({ item: pack, storefront, returnTo: lesson }).next,
    ).toEqual({
      kind: "resume-purchase",
      itemId: "lesson",
      label: "Continue with Private lesson",
    });
    expect(confirmationFor({ item: pack, storefront }).next).toMatchObject({
      kind: "open-item",
    });
  });
});

describe("every confirmation ends where the purchase is used", () => {
  it("a membership says what it unlocks and leads to booking", () => {
    const confirmation = confirmationFor({ item: membership, storefront });
    expect(confirmation.heading).toBe("You're a member");
    expect(confirmation.lines).toContain(
      "Member pricing and priority booking.",
    );
    expect(confirmation.next).toEqual({
      kind: "open-item",
      itemId: "lesson",
      label: "Book a private lesson",
    });
  });

  it("a lesson bought without a time goes to picking one", () => {
    expect(confirmationFor({ item: lesson, storefront }).next).toEqual({
      kind: "pick-time",
      itemId: "lesson",
      label: "Pick a time",
    });
  });

  it("a session with a time ends on the booking, and names the membership bought with it", () => {
    const confirmation = confirmationFor({
      item: group,
      storefront,
      membership,
      occurrence: {
        startsAt: "2026-12-10T17:00:00.000Z",
        endsAt: "2026-12-10T18:00:00.000Z",
        label: "Thu, Dec 10, 5:00 PM",
      },
    });
    expect(confirmation.heading).toBe("You're booked");
    expect(confirmation.lines).toEqual([
      "Small group · Thu, Dec 10, 5:00 PM",
      "You're a member: Academy Membership is active.",
    ]);
    expect(confirmation.next.kind).toBe("booking");
  });

  it("never ends without a next step", () => {
    for (const bought of [pack, membership, lesson, group]) {
      const confirmation = confirmationFor({
        item: bought,
        storefront: { catalog: [], venues: [] } as never,
      });
      expect(confirmation.next.label.length).toBeGreaterThan(3);
      expect(confirmation.next.label).not.toBe("Done");
    }
  });
});

describe("the review before the sheet", () => {
  const charge = {
    lines: [{ label: "3 credits", amountMinor: 3000 }],
    taxMinor: 0,
    totalMinor: 3000,
    currency: "USD",
  };
  it("is skipped only when it would say nothing new", () => {
    expect(
      reviewNeeded({ charge, bundled: false, shownPriceMinor: 3000 }),
    ).toBe(false);
    expect(reviewNeeded({ charge, bundled: true, shownPriceMinor: 3000 })).toBe(
      true,
    );
    expect(
      reviewNeeded({
        charge: { ...charge, taxMinor: 248, totalMinor: 3248 },
        bundled: false,
        shownPriceMinor: 3000,
      }),
    ).toBe(true);
    expect(
      reviewNeeded({ charge, bundled: false, shownPriceMinor: 2500 }),
    ).toBe(true);
  });
});
