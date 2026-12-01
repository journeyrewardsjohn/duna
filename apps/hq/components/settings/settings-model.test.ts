import { describe, expect, it } from "vitest";
import {
  addressLine,
  addressProblems,
  canOpenSection,
  clampPacks,
  deletionBlockers,
  draftFromWaiver,
  emptyWaiverDraft,
  extrasSummary,
  feePercent,
  hasWaiverProblems,
  normalizedSections,
  openDeletionRequest,
  pendingPlan,
  planPrice,
  planSentence,
  settingsSections,
  signerSentence,
  subscriptionLabel,
  timeZoneOptions,
  validityLabel,
  waiverProblems,
  whereRequired,
} from "./settings-model";

/** Each role's scopes, from packages/api/src/role-scopes.ts. */
const owner = ["*"];
const accountant = ["sessions:read", "payments:read", "reports:read"];
const coach = [
  "members:read",
  "sessions:read",
  "payments:collect",
  "reports:read",
];
const scorekeeper = ["matches:read", "matches:score"];

describe("who may open which part of Settings", () => {
  it("shows the owner every section", () => {
    expect(settingsSections(owner).map((section) => section.id)).toEqual([
      "overview",
      "plan",
      "business",
      "waivers",
      "sites",
    ]);
  });

  it("keeps website sign-in for owners and managers (members:write)", () => {
    expect(canOpenSection("sites", ["members:read", "members:write"])).toBe(
      true,
    );
    expect(canOpenSection("sites", coach)).toBe(false);
    expect(canOpenSection("sites", accountant)).toBe(false);
  });

  it("leaves plan and billing out for anyone without payments:read", () => {
    expect(settingsSections(coach).map((section) => section.id)).toEqual([
      "overview",
      "business",
      "waivers",
    ]);
    expect(canOpenSection("plan", coach)).toBe(false);
    expect(canOpenSection("plan", scorekeeper)).toBe(false);
  });

  it("lets an accountant read the plan", () => {
    expect(canOpenSection("plan", accountant)).toBe(true);
  });

  it("keeps the waiver library from people who can't read sessions", () => {
    expect(canOpenSection("waivers", scorekeeper)).toBe(false);
    expect(canOpenSection("overview", scorekeeper)).toBe(true);
  });
});

describe("plan and billing words", () => {
  const state = {
    plan: "small-club" as const,
    effectivePlan: "small-club" as const,
    planSubscriptionStatus: "active",
    planCurrentPeriodEndsAt: "2026-12-14T17:00:00.000Z",
    planCancelAtPeriodEnd: false,
    billingPortalAvailable: true,
    commissionRateBps: 250,
    currency: "USD",
  };

  it("says the plan and when it renews or ends", () => {
    expect(planSentence(state, "America/Los_Angeles")).toBe(
      "Club plan · renews Dec 14, 2026",
    );
    expect(planSentence({ ...state, planCancelAtPeriodEnd: true })).toBe(
      "Club plan · ends Dec 14, 2026",
    );
  });

  it("says a chosen plan waits for its first payment", () => {
    expect(pendingPlan(state)).toBeUndefined();
    expect(pendingPlan({ ...state, plan: "club" })).toMatch(/^Scale is chosen/);
  });

  it("never shows the billing system's raw status", () => {
    expect(subscriptionLabel("past_due")).toBe("Payment overdue");
    expect(subscriptionLabel("something_new")).toBe("Something new");
  });

  it("formats prices and fees from the plan table", () => {
    expect(planPrice("small-club", "month")).toBe("$199 a month");
    expect(planPrice("club", "year")).toBe("$4,990 a year");
    expect(planPrice("coach", "month")).toBe("Free");
    expect(feePercent(250)).toBe("2.5%");
    expect(feePercent(0)).toBe("0%");
    expect(feePercent(500)).toBe("5%");
  });

  it("restates the extras and keeps pack counts in range", () => {
    expect(
      extrasSummary({
        plan: "club",
        interval: "month",
        uploadPacks: 2,
        livePacks: 0,
        payAsYouGo: true,
      }),
    ).toMatch(/^2 × 10 upload hours \(\$[\d.,]+ a month\), video beyond/);
    expect(
      extrasSummary({
        plan: "club",
        interval: "month",
        uploadPacks: 0,
        livePacks: 0,
        payAsYouGo: false,
      }),
    ).toBe("No extras");
    expect(clampPacks(-3)).toBe(0);
    expect(clampPacks(250)).toBe(100);
    expect(clampPacks(null)).toBe(0);
  });
});

describe("business details", () => {
  const address = {
    legalName: "Harbour Beach Club LLC",
    addressLine1: "1 Ocean Way",
    addressLine2: "",
    locality: "Santa Monica",
    administrativeArea: "CA",
    postalCode: "90401",
    countryCode: "US",
  };

  it("writes a complete address on one line and nothing for a partial one", () => {
    expect(addressLine(address)).toBe(
      "1 Ocean Way, Santa Monica, CA 90401, US",
    );
    expect(addressLine({ ...address, postalCode: "" })).toBeUndefined();
  });

  it("checks the address against the API's limits before sending", () => {
    expect(addressProblems(address)).toEqual({});
    expect(
      addressProblems({ ...address, countryCode: "USA", locality: "" }),
    ).toEqual({
      countryCode: "Use the two-letter country code, like US.",
      locality: "Add the city or town.",
    });
  });

  it("keeps an unusual time zone in the choices", () => {
    expect(timeZoneOptions("America/Chicago")[0]).toBe("America/New_York");
    expect(timeZoneOptions("Asia/Tokyo")[0]).toBe("Asia/Tokyo");
  });
});

describe("waiver drafts", () => {
  const valid = {
    ...emptyWaiverDraft,
    title: "Participation waiver",
    markdown: "# Release\n\nI accept the risks of beach volleyball.",
  };

  it("accepts a complete draft and names each missing answer", () => {
    expect(hasWaiverProblems(waiverProblems(valid))).toBe(false);
    const problems = waiverProblems({
      ...emptyWaiverDraft,
      signatureValidityDays: 0,
      keySections: [
        { id: "a", title: "", markdown: "x", acknowledgementRequired: true },
      ],
    });
    expect(problems.title).toBe("Give the waiver a name.");
    expect(problems.markdown).toBe("Add the full waiver text.");
    expect(problems.signatureValidityDays).toMatch(/between 1 and 3,650/);
    expect(problems.sections[0]).toBe("Give this section a short title.");
  });

  it("gives key sections unique ids the API accepts", () => {
    const sections = normalizedSections([
      {
        id: "x",
        title: "Release",
        markdown: " a ",
        acknowledgementRequired: true,
      },
      {
        id: "y",
        title: "Release",
        markdown: "b",
        acknowledgementRequired: false,
      },
      { id: "z", title: "!!!", markdown: "c", acknowledgementRequired: true },
    ]);
    expect(sections.map((section) => section.id)).toEqual([
      "release",
      "release-2",
      "section-3",
    ]);
    expect(sections[0]!.markdown).toBe("a");
  });

  it("starts a new version from the saved waiver", () => {
    const draft = draftFromWaiver({
      title: "Junior waiver",
      markdown: "Text that is long enough to keep.",
      signatureValidityDays: 365,
      requiresSignature: true,
      requiresParentForMinors: true,
      playerAcknowledgementMinimumAge: 14,
      assignments: [{ scope: "booking" }],
      keySections: [],
    });
    expect(draft.appliesToBookings).toBe(true);
    expect(draft.appliesToMembers).toBe(false);
    expect(draft.playerAcknowledgementMinimumAge).toBe(14);
  });

  it("says who signs, how long it lasts and where it is required", () => {
    expect(
      signerSentence({
        requiresParentForMinors: true,
        playerAcknowledgementMinimumAge: 15,
        requiresSignature: true,
      }),
    ).toBe(
      "Adults sign for themselves; a parent or guardian signs for anyone under 18, and players 15 and older also acknowledge the key sections with their typed full name.",
    );
    expect(validityLabel(365)).toBe("Valid for 1 year");
    expect(validityLabel(90)).toBe("Valid for 90 days");
    expect(whereRequired([])).toEqual(["Library only"]);
    expect(
      whereRequired([{ scope: "all-members" }, { scope: "catalog-item" }]),
    ).toEqual(["Every member", "Chosen offerings"]);
  });
});

describe("deleting an account", () => {
  it("names the clubs that stop a deletion", () => {
    expect(
      deletionBlockers({
        blockingReasons: ["owned-organization", "cash-balance"],
        ownedOrganizations: [{ organizationName: "Harbour Beach Club" }],
      }),
    ).toEqual([
      "You own Harbour Beach Club on Duna. Hand it to someone or close it first.",
      "You have money in your Duna balance. Withdraw it first.",
    ]);
  });

  it("finds the request that can still change", () => {
    expect(
      openDeletionRequest([
        { kind: "account-deletion", status: "cancelled" },
        { kind: "account-deletion", status: "identity-review" },
      ])?.status,
    ).toBe("identity-review");
    expect(
      openDeletionRequest([{ kind: "account-deletion", status: "completed" }]),
    ).toBeUndefined();
  });
});
