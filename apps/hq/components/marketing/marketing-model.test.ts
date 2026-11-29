import { describe, expect, it } from "vitest";
import {
  audienceInWords,
  canOpenTab,
  channelBreakdown,
  draftFromPromo,
  emptyPromoDraft,
  nextVersionCode,
  type PromoDraft,
  type PromoRecord,
  promoProblems,
  promoState,
  promoSummary,
  promotionInput,
  rowsFromRule,
  ruleFromRows,
  usageWords,
} from "./marketing-model";

const rule = (
  operator: "all" | "any",
  ...rules: { fact: string; operator: string; value: unknown }[]
) => ({
  version: 1,
  root: {
    kind: "group",
    operator,
    rules: rules.map((entry) => ({ kind: "condition", ...entry })),
  },
});

function promo(overrides: Partial<PromoRecord> = {}): PromoRecord {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    code: "SPRING20",
    name: "Spring",
    revision: 1,
    discountType: "percent",
    discountValue: 2000,
    currency: "USD",
    minimumPurchaseMinor: null,
    maximumDiscountMinor: null,
    redemptionCap: null,
    perPersonLimit: null,
    appliesToAllPlans: true,
    appliesToAllServices: true,
    appliesToAllProducts: true,
    active: true,
    activeNow: true,
    lifecycle: "active",
    startsAt: undefined,
    endsAt: undefined,
    catalogItems: [],
    members: [],
    lineage: [],
    metrics: {
      redemptions: 0,
      grossSalesMinor: 0,
      netSalesMinor: 0,
      discountsMinor: 0,
    },
    ...overrides,
  } as unknown as PromoRecord;
}

describe("who may open each Marketing tab", () => {
  it("keeps promo codes (club money) to payment roles", () => {
    const coach = ["messages:read", "audiences:read", "payments:collect"];
    expect(canOpenTab("campaigns", coach)).toBe(true);
    expect(canOpenTab("audiences", coach)).toBe(true);
    expect(canOpenTab("promo-codes", coach)).toBe(false);
    expect(canOpenTab("promo-codes", ["payments:read"])).toBe(true);
    expect(canOpenTab("promo-codes", ["*"])).toBe(true);
    expect(canOpenTab("audiences", ["payments:read"])).toBe(false);
  });
});

describe("audiences in words", () => {
  it("reads a rule as a sentence", () => {
    expect(
      audienceInWords({
        mode: "dynamic",
        ruleAst: rule(
          "all",
          { fact: "person-type", operator: "is", value: "adult-guardian" },
          {
            fact: "verified-dependent-count",
            operator: "greater-than-or-equal",
            value: 2,
          },
        ),
      }),
    ).toBe(
      "People who are a parent or guardian and look after at least 2 juniors",
    );
    expect(
      audienceInWords({
        mode: "dynamic",
        ruleAst: rule(
          "any",
          { fact: "payment-state", operator: "is", value: "failed" },
          {
            fact: "lifetime-value-minor",
            operator: "greater-than",
            value: 50000,
          },
        ),
      }),
    ).toBe(
      "People who have a payment that failed or spent more than $500 in total",
    );
  });

  it("names people chosen by hand and the ones left out", () => {
    expect(audienceInWords({ mode: "static", includeCount: 1 })).toBe(
      "1 person chosen by hand",
    );
    expect(
      audienceInWords({
        mode: "hybrid",
        ruleAst: rule("all", {
          fact: "person-type",
          operator: "is-not",
          value: "minor",
        }),
        includeCount: 2,
        excludeCount: 1,
      }),
    ).toBe(
      "People who are not a junior, plus 2 people chosen by hand, leaving out 1",
    );
  });

  it("turns a flat rule into editable rows and back, and refuses nested rules", () => {
    const saved = rule("any", {
      fact: "session-count",
      operator: "less-than",
      value: 3,
    });
    const rows = rowsFromRule(saved, (index) => `r${index}`);
    expect(rows).toMatchObject({ kind: "rows", match: "any" });
    if (rows.kind !== "rows") throw new Error("rows");
    expect(ruleFromRows(rows.match, rows.rows)).toEqual(saved);
    expect(
      rowsFromRule(
        {
          version: 1,
          root: { kind: "group", operator: "all", rules: [saved.root] },
        },
        String,
      ),
    ).toEqual({ kind: "advanced" });
  });
});

describe("promo codes", () => {
  it("states each code's state and usage out of its limit", () => {
    expect(promoState(promo())).toBe("active");
    expect(promoState(promo({ lifecycle: "scheduled" }))).toBe("scheduled");
    expect(promoState(promo({ lifecycle: "expired" }))).toBe("ended");
    expect(promoState(promo({ lifecycle: "inactive", active: false }))).toBe(
      "off",
    );
    const used = promo({
      redemptionCap: 10,
      metrics: {
        redemptions: 10,
        grossSalesMinor: 0,
        netSalesMinor: 0,
        discountsMinor: 0,
      },
    });
    expect(promoState(used)).toBe("used-up");
    expect(usageWords(used)).toBe("10 of 10 used");
    expect(usageWords(promo())).toBe("0 used");
  });

  it("summarises what a code does and to what, in plain words", () => {
    const draft: PromoDraft = {
      ...emptyPromoDraft,
      name: "Clinics",
      code: "CLINIC15",
      discountValue: "15",
      maximumDiscount: "30",
      minimumPurchase: "50",
      scope: "offerings",
      catalogItemIds: ["c1"],
      who: "anyone",
      perPersonLimit: "1",
      redemptionCap: "40",
    };
    expect(
      promoSummary(draft, {
        currency: "USD",
        offeringTitles: new Map([["c1", "Saturday clinic"]]),
      }),
    ).toEqual([
      "CLINIC15 takes 15% off Saturday clinic.",
      "It gives at most $30 off an order, only on orders of $50 or more.",
      "Anyone can use it at checkout, once each, and it stops after 40 uses in all.",
      "It works from the moment you turn it on, with no end date.",
    ]);
  });

  it("refuses an invalid draft before anything is saved", () => {
    const problems = promoProblems({
      ...emptyPromoDraft,
      code: "bad code",
      discountValue: "120",
      scope: "categories",
      window: "dates",
      startsAt: "2026-12-10T10:00",
      endsAt: "2026-12-09T10:00",
      who: "chosen",
    });
    expect(Object.keys(problems).sort()).toEqual(
      [
        "code",
        "discountValue",
        "endsAt",
        "memberPersonIds",
        "name",
        "scope",
      ].sort(),
    );
  });

  it("sends the API minor units and only the scope that was chosen", () => {
    const input = promotionInput(
      {
        ...emptyPromoDraft,
        name: "Ten off",
        code: "TEN",
        discountType: "amount",
        discountValue: "10.50",
        maximumDiscount: "99",
        scope: "categories",
        services: true,
        catalogItemIds: ["ignored"],
      },
      "USD",
    );
    expect(input).toMatchObject({
      discountValue: 1050,
      maximumDiscountMinor: undefined,
      appliesToAllPlans: false,
      appliesToAllServices: true,
      appliesToAllProducts: false,
      catalogItemIds: [],
      memberPersonIds: [],
    });
  });

  it("starts a new version from the code's own rules", () => {
    expect(nextVersionCode({ code: "SPRING20-V2", revision: 2 })).toBe(
      "SPRING20-V3",
    );
    const draft = draftFromPromo(
      promo({ redemptionCap: 50, maximumDiscountMinor: 2500 }),
    );
    expect(draft).toMatchObject({
      code: "SPRING20-V2",
      discountValue: "20",
      maximumDiscount: "25.00",
      redemptionCap: "50",
      scope: "everything",
    });
  });
});

describe("campaign words", () => {
  it("restates how many people each channel reaches", () => {
    expect(
      channelBreakdown([
        { channel: "duna" },
        { channel: "email" },
        { channel: "duna" },
      ]),
    ).toBe("2 in the Duna app, 1 by Email");
  });
});
