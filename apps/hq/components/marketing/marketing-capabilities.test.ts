import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Marketing's guards (H-MARKETING):
 * - a capability switch turns on by itself when its procedures appear in
 *   the API router; every switch Marketing offers is on today except
 *   automatic journeys (nothing sends without a person);
 * - promo codes (sales and discounts) never leave the server for a person
 *   without payment access: the read is refused before the API is called;
 * - a campaign is sent only by the confirm action, with the reviewed hash,
 *   and an invalid review or send never reaches the API.
 */
const calls: { procedure: string; input: unknown }[] = [];
let scopes: string[] = ["*"];
let refuse: string | undefined;

vi.mock("@duna/observability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@duna/observability")>()),
  log: { info: () => undefined, warn: () => undefined, error: () => undefined },
  report: () => "reference",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/components/shell/hq-session", () => ({
  getHqSession: async () => ({
    access: "operator",
    scopes,
    organization: { name: "Harbour Beach Club", timezone: "UTC" },
  }),
  hasScope: (session: { scopes: string[] }, scope: string) =>
    session.scopes.includes("*") || session.scopes.includes(scope),
}));

function record(procedure: string, answer: unknown) {
  return async (input?: unknown) => {
    calls.push({ procedure, input });
    if (refuse)
      throw Object.assign(new Error(refuse), {
        code: refuse === "changed" ? "CONFLICT" : "FORBIDDEN",
      });
    return answer;
  };
}

const review = {
  campaignId: "00000000-0000-4000-8000-0000000000c1",
  reviewHash: "a".repeat(64),
};

vi.mock("@/lib/api", () => ({
  getServerContext: async () => ({ requestId: "request-1" }),
  getServerCaller: async () => ({
    operator: {
      promoCodeWorkspace: record("operator.promoCodeWorkspace", {
        organization: { id: "o", name: "Harbour", currency: "USD" },
        catalog: [],
        members: [],
        promoCodes: [],
      }),
      createPromoCode: record("operator.createPromoCode", {
        id: "00000000-0000-4000-8000-0000000000b1",
        code: "SPRING20",
        stripeSyncStatus: "not-applicable",
      }),
      marketing: {
        reviewCampaign: record("operator.marketing.reviewCampaign", review),
        confirmCampaign: record("operator.marketing.confirmCampaign", {
          ...review,
          status: "sent",
        }),
      },
    },
  }),
}));

beforeEach(() => {
  calls.length = 0;
  scopes = ["*"];
  refuse = undefined;
});

describe("Marketing capability switches never lead to a dead end", () => {
  let paths: string[] = [];
  beforeAll(async () => {
    const { appRouter } = await import("@duna/api");
    paths = Object.keys(
      (appRouter as unknown as { _def: { procedures: object } })._def
        .procedures,
    );
  }, 120_000);

  it("every switch but automatic journeys is on with the API served today", async () => {
    const { capabilitiesFrom } = await import("./marketing-capabilities");
    expect(capabilitiesFrom(paths)).toEqual({
      campaigns: true,
      channels: true,
      audiences: true,
      promoCodes: true,
      automations: false,
    });
  });

  it("turns a switch off when a procedure it needs is missing", async () => {
    const { capabilitiesFrom } = await import("./marketing-capabilities");
    const without = paths.filter(
      (path) => path !== "operator.marketing.confirmCampaign",
    );
    expect(capabilitiesFrom(without).campaigns).toBe(false);
    expect(capabilitiesFrom(without).audiences).toBe(true);
  });
});

describe("promo codes stay on the server for people who may not see money", () => {
  it("refuses a coach before the API is asked", async () => {
    scopes = ["messages:read", "audiences:read", "payments:collect"];
    vi.resetModules();
    const { loadPromoCodes } = await import("./marketing-data");
    expect(await loadPromoCodes()).toEqual({ state: "denied" });
    expect(calls).toEqual([]);
  });

  it("reads them for an accountant", async () => {
    scopes = ["payments:read", "reports:read"];
    vi.resetModules();
    const { loadPromoCodes } = await import("./marketing-data");
    expect((await loadPromoCodes()).state).toBe("ok");
    expect(calls.map((call) => call.procedure)).toEqual([
      "operator.promoCodeWorkspace",
    ]);
  });
});

describe("a campaign is sent only by a person's confirm, as reviewed", () => {
  it("refuses an empty message or no audience without calling the API", async () => {
    const { reviewCampaignAction } =
      await import("@/app/(next)/(hq)/marketing/actions");
    expect(
      await reviewCampaignAction({
        name: "Spring",
        audienceId: "",
        body: "Hi",
      }),
    ).toMatchObject({ ok: false, code: "invalid" });
    expect(
      await reviewCampaignAction({
        name: "Spring",
        audienceId: "everyone",
        body: "  ",
      }),
    ).toMatchObject({ ok: false, code: "invalid" });
    expect(calls).toEqual([]);
  });

  it("reviews without sending, and sends only the reviewed hash", async () => {
    const { reviewCampaignAction, confirmCampaignAction } =
      await import("@/app/(next)/(hq)/marketing/actions");
    const reviewed = await reviewCampaignAction({
      name: "Spring",
      audienceId: "everyone",
      body: "Spring clinics start Monday.",
    });
    expect(reviewed.ok).toBe(true);
    expect(calls.map((call) => call.procedure)).toEqual([
      "operator.marketing.reviewCampaign",
    ]);
    expect(
      await confirmCampaignAction({
        campaignId: review.campaignId,
        reviewHash: "not-a-hash",
      }),
    ).toMatchObject({ ok: false, code: "invalid" });
    expect(calls).toHaveLength(1);
    const sent = await confirmCampaignAction({
      campaignId: review.campaignId,
      reviewHash: review.reviewHash,
      idempotencyKey: "00000000-0000-4000-8000-0000000000a1",
    });
    expect(sent.ok).toBe(true);
    expect(calls[1]).toEqual({
      procedure: "operator.marketing.confirmCampaign",
      input: {
        campaignId: review.campaignId,
        reviewHash: review.reviewHash,
        idempotencyKey: "00000000-0000-4000-8000-0000000000a1",
      },
    });
  });

  it("says nothing was sent when the review changed or the role can't send", async () => {
    const { confirmCampaignAction } =
      await import("@/app/(next)/(hq)/marketing/actions");
    refuse = "changed";
    const changed = await confirmCampaignAction(review);
    expect(changed).toMatchObject({ ok: false, code: "conflict" });
    expect(changed.ok ? "" : changed.message).toMatch(/Nothing was sent/);
    refuse = "Forbidden";
    const denied = await confirmCampaignAction(review);
    expect(denied).toMatchObject({ ok: false, code: "denied" });
    expect(denied.ok ? "" : denied.message).toMatch(/Nothing was sent/);
  });
});

describe("promo codes are turned on only with a valid draft", () => {
  it("refuses an invalid draft without calling the API", async () => {
    const { savePromoCodeAction } =
      await import("@/app/(next)/(hq)/marketing/actions");
    const { emptyPromoDraft } = await import("./marketing-model");
    expect(
      await savePromoCodeAction({ draft: emptyPromoDraft, currency: "USD" }),
    ).toMatchObject({ ok: false, code: "invalid" });
    expect(calls).toEqual([]);
  });

  it("says checkout isn't set up instead of claiming it works there", async () => {
    const { savePromoCodeAction } =
      await import("@/app/(next)/(hq)/marketing/actions");
    const { emptyPromoDraft } = await import("./marketing-model");
    const saved = await savePromoCodeAction({
      draft: {
        ...emptyPromoDraft,
        name: "Spring",
        code: "SPRING20",
        discountValue: "20",
      },
      currency: "USD",
    });
    expect(saved).toMatchObject({
      ok: true,
      data: { code: "SPRING20", checkout: "not-applicable" },
    });
    expect(calls[0]).toMatchObject({
      procedure: "operator.createPromoCode",
      input: { discountValue: 2000, appliesToAllPlans: true },
    });
  });
});
