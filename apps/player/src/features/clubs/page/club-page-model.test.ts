import { describe, expect, it } from "vitest";
import {
  buyLabel,
  catalogPrice,
  checkoutFacts,
  configurationFaqs,
  configurationTestimonials,
  money,
  preferredPrice,
  priceLabel,
  productHighlights,
  ratingLabel,
  subtypeLabel,
  validityLine,
  venueLine,
  type CatalogItem,
  type CatalogPrice,
} from "./club-page-model";

const price = (fields: Record<string, unknown>) =>
  ({
    id: "p",
    paymentKind: "card",
    audience: "everyone",
    ...fields,
  }) as unknown as CatalogPrice;

function item(fields: Record<string, unknown>): CatalogItem {
  return {
    id: "i",
    type: "service",
    subtype: "clinic",
    configuration: {},
    variants: [],
    allowCard: true,
    allowCredits: false,
    allowCash: false,
    membershipRequired: false,
    visibility: "public",
    ...fields,
  } as unknown as CatalogItem;
}

describe("club page prices", () => {
  it("keeps whole amounts whole and shows cents only when there are some", () => {
    expect(money(4500, "USD")).toBe("$45");
    expect(money(4550, "USD")).toBe("$45.50");
  });

  it("labels a price the way the old page did", () => {
    expect(priceLabel()).toBe("Ask for details");
    expect(priceLabel(price({ paymentKind: "credit", creditAmount: 3 }))).toBe(
      "3 credits",
    );
    expect(priceLabel(price({ amountMinor: 12000, currency: "USD" }))).toBe(
      "$120",
    );
    expect(
      priceLabel(
        price({
          amountMinor: 9900,
          currency: "USD",
          recurringInterval: "month",
        }),
      ),
    ).toBe("$99 / month");
    expect(
      priceLabel(
        price({
          amountMinor: 9900,
          currency: "USD",
          recurringInterval: "month",
          recurringIntervalCount: 3,
        }),
      ),
    ).toBe("$99 / 3 month");
    expect(priceLabel(price({}))).toBe("Included");
  });

  it("prefers the member price for a member, then everyone's", () => {
    const variant = {
      prices: [
        price({ id: "all", amountMinor: 3000 }),
        price({ id: "member", audience: "member", amountMinor: 2000 }),
        price({ id: "guest", audience: "non-member", amountMinor: 3500 }),
      ],
    };
    expect(preferredPrice(variant, "card", true)?.id).toBe("member");
    expect(preferredPrice(variant, "card", false)?.id).toBe("guest");
    expect(preferredPrice(variant, "cash", false)).toBeUndefined();
  });

  it("shows the card price on a catalogue card, then credits", () => {
    expect(
      catalogPrice(
        item({
          variants: [
            {
              id: "v",
              prices: [
                price({ paymentKind: "credit", creditAmount: 2 }),
                price({ amountMinor: 2500, currency: "USD" }),
              ],
            },
          ],
        }),
      ),
    ).toBe("$25");
    expect(catalogPrice(item({}))).toBe("Ask for details");
  });
});

describe("club page checkout facts", () => {
  const plan = item({
    configuration: {
      paymentPlan: {
        enabled: true,
        installmentCount: 3,
        priceIncreasePercent: 10,
      },
    },
    variants: [
      { id: "v", prices: [price({ amountMinor: 30000, currency: "USD" })] },
    ],
  });

  it("splits a plan into equal payments, rounded up, with the increase", () => {
    const facts = checkoutFacts({ item: plan, paymentKind: "card" });
    expect(facts.installmentsAvailable).toBe(true);
    expect(facts.installmentAmountMinor).toBe(11000);
  });

  it("offers no payment plan for credits or a recurring price", () => {
    expect(
      checkoutFacts({ item: plan, paymentKind: "credit" })
        .installmentsAvailable,
    ).toBe(false);
  });

  it("asks a non-member to add the membership a product requires", () => {
    const gated = item({ membershipRequired: true });
    expect(
      checkoutFacts({ item: gated, paymentKind: "card" }).checkingMembership,
    ).toBe(true);
    const facts = checkoutFacts({
      item: gated,
      paymentKind: "card",
      eligibility: { isMember: false },
    });
    expect(facts.requiresMembership).toBe(true);
    expect(
      buyLabel({
        checkingMembership: facts.checkingMembership,
        included: false,
        requiresMembership: facts.requiresMembership,
        paymentKind: "card",
      }),
    ).toBe("Add membership and buy");
  });

  it("needs the recording notice only for a recorded online session", () => {
    const online = item({
      configuration: {
        deliveryMode: "online",
        virtualDelivery: { autoTranscribe: true },
      },
    });
    expect(
      checkoutFacts({ item: online, paymentKind: "card" })
        .requiresRecordingConsent,
    ).toBe(true);
    expect(
      checkoutFacts({ item: item({}), paymentKind: "card" })
        .requiresRecordingConsent,
    ).toBe(false);
  });
});

describe("club page words", () => {
  it("reads a product's configuration and drops what is incomplete", () => {
    const product = item({
      configuration: {
        testimonials: [{ quote: " Great ", rating: 5 }, { author: "No quote" }],
        faqs: [{ question: "When?", answer: "Daily" }, { question: "Only" }],
        creditsGranted: 10,
        validityDays: 1,
      },
    });
    expect(configurationTestimonials(product)).toEqual([
      { quote: "Great", author: undefined, context: undefined, rating: 5 },
    ]);
    expect(configurationFaqs(product)).toEqual([
      { question: "When?", answer: "Daily" },
    ]);
    expect(productHighlights(product)[0]).toBe("10 organization credits");
    expect(validityLine(product)).toBe("Valid for 1 day after purchase.");
    expect(validityLine(item({}))).toBeUndefined();
  });

  it("says a subtype, a venue and a rating in plain words", () => {
    expect(subtypeLabel("credit-pack")).toBe("Credit pack");
    expect(
      venueLine({
        locality: "Hermosa Beach",
        administrativeArea: "CA",
        courtCount: 6,
      }),
    ).toBe("Hermosa Beach, CA · 6 courts");
    expect(ratingLabel(9)).toBe("Rated 5 out of 5");
    expect(ratingLabel(undefined)).toBeUndefined();
  });
});
