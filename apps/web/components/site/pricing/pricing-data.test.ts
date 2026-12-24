import { MEMBERSHIP_PLANS, ORGANIZATION_PLANS } from "@duna/core";
import { describe, expect, it } from "vitest";
import {
  calculateBooking,
  clubPlanCards,
  dollars,
  organizationFeeLine,
  playerPlanCards,
  processingTerms,
} from "./pricing-data";

describe("pricing figures come from the plan tables", () => {
  it("prints every club plan's prices and fee from ORGANIZATION_PLANS", () => {
    const cards = clubPlanCards((id) => `/sign-up/${id}`);
    expect(cards.map((card) => card.id)).toEqual(
      Object.keys(ORGANIZATION_PLANS),
    );
    for (const card of cards) {
      const plan =
        ORGANIZATION_PLANS[card.id as keyof typeof ORGANIZATION_PLANS];
      expect(card.name).toBe(plan.name);
      expect(card.monthlyMinor).toBe(plan.monthlyPriceMinor);
      expect(card.annualMinor).toBe(plan.annualPriceMinor);
      expect(card.feeRate).toBe(`${plan.defaultCommissionBps / 100}%`);
      expect(organizationFeeLine(plan.defaultCommissionBps)).toBe(
        `${card.feeRate} + processing fee`,
      );
    }
  });

  it("prints every player plan from MEMBERSHIP_PLANS and no service fee rate", () => {
    const cards = playerPlanCards("/premium", "/sign-up");
    for (const card of cards) {
      const plan = MEMBERSHIP_PLANS[card.id as keyof typeof MEMBERSHIP_PLANS];
      expect(card.monthlyMinor).toBe(plan.monthlyPriceMinor);
      expect(card.annualMinor).toBe(plan.annualPriceMinor);
      expect(card.feeRate).toBeUndefined();
      expect(card.inclusions.join(" ")).not.toMatch(/%|service fee/i);
    }
  });

  it("formats whole and fractional dollars", () => {
    expect(dollars(0)).toBe("$0");
    expect(dollars(19_900)).toBe("$199");
    expect(dollars(999)).toBe("$9.99");
    expect(dollars(199_000)).toBe("$1,990");
  });

  it("reads the processing estimates from the fee functions", () => {
    expect(processingTerms()).toEqual({
      card: "3% + $0.35",
      bank: "1%, capped at $6",
    });
  });
});

describe("the booking calculator uses the real fee composition", () => {
  it("takes the plan fee and processing from the club", () => {
    const result = calculateBooking({
      priceMinor: 4_000,
      planId: "coach",
      tender: "online-card",
    });
    const planFee = Math.round(
      (4_000 * ORGANIZATION_PLANS.coach.defaultCommissionBps) / 10_000,
    );
    expect(result.bookingMinor).toBe(4_000);
    expect(result.organizationFeeMinor).toBe(planFee);
    expect(result.paidOutMinor).toBe(4_000 - planFee - result.processingMinor);
  });

  it("drops the plan fee on Scale", () => {
    const result = calculateBooking({
      priceMinor: 4_000,
      planId: "club",
      tender: "ach",
    });
    expect(result.organizationFeeMinor).toBe(
      Math.round(
        (4_000 * ORGANIZATION_PLANS.club.defaultCommissionBps) / 10_000,
      ),
    );
    expect(result.processingMinor).toBe(40);
  });

  it("never pays out a negative amount", () => {
    const result = calculateBooking({
      priceMinor: 0,
      planId: "coach",
      tender: "online-card",
    });
    expect(result.paidOutMinor).toBe(0);
    expect(result.bookingMinor).toBe(0);
  });
});
