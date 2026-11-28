import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Settings' guards (H-SETTINGS):
 * - a capability switch turns on by itself when its procedures appear in
 *   the API router, and every switch Settings offers is on today, so no
 *   control leads to a dead end;
 * - the plan's figures never leave the server for a person without
 *   `payments:read` (the read is refused before the API is called);
 * - each action sends exactly what the person confirmed, refuses an
 *   invalid answer before calling the API, and turns a refusal into
 *   "nothing was changed".
 */
const logged: string[] = [];
const calls: { procedure: string; input: unknown }[] = [];
let scopes: string[] = ["*"];
let refuse = false;

vi.mock("@duna/observability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@duna/observability")>()),
  log: {
    info: (event: string) => logged.push(event),
    warn: (event: string) => logged.push(event),
    error: (event: string) => logged.push(event),
  },
  report: () => "reference",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "hq.duna.coach" }),
}));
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
      throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN" });
    return answer;
  };
}

const organization = {
  name: "Harbour Beach Club",
  timezone: "America/Los_Angeles",
  volleyballTypes: ["beach"],
  stripeTaxEnabled: true,
  plan: "small-club",
  effectivePlan: "small-club",
  planSubscriptionStatus: "active",
  planCancelAtPeriodEnd: false,
  billingPortalAvailable: true,
  commission: { rateBps: 250, source: "plan-default" },
  currency: "USD",
  legalName: "Harbour Beach Club LLC",
  addressLine1: "1 Ocean Way",
  locality: "Santa Monica",
  administrativeArea: "CA",
  postalCode: "90401",
  countryCode: "US",
};

vi.mock("@/lib/api", () => ({
  getServerContext: async () => ({ requestId: "request-1" }),
  getServerCaller: async () => ({
    operator: {
      workspace: record("operator.workspace", {
        organization,
        venues: [],
        staff: [],
      }),
      updateOrganizationProfile: record("operator.updateOrganizationProfile", {
        ok: true,
      }),
      updateCommerceSettings: record("operator.updateCommerceSettings", {
        ok: true,
      }),
      startPlanCheckout: record("operator.startPlanCheckout", {
        id: "cs_1",
        url: "https://pay.example/checkout",
      }),
      openPlanBillingPortal: record("operator.openPlanBillingPortal", {
        url: "https://pay.example/portal",
      }),
      createWaiver: record("operator.createWaiver", {
        id: "00000000-0000-4000-8000-000000000001",
        versionId: "00000000-0000-4000-8000-000000000002",
      }),
    },
  }),
}));

beforeEach(() => {
  calls.length = 0;
  logged.length = 0;
  scopes = ["*"];
  refuse = false;
});

describe("Settings capability switches never lead to a dead end", () => {
  let paths: string[] = [];
  beforeAll(async () => {
    const { appRouter } = await import("@duna/api");
    paths = Object.keys(
      (appRouter as unknown as { _def: { procedures: object } })._def
        .procedures,
    );
  }, 120_000);

  it("every switch is on with the API served today", async () => {
    const { capabilitiesFrom } = await import("./settings-capabilities");
    expect(capabilitiesFrom(paths)).toEqual({
      planCheckout: true,
      billingPortal: true,
      timeZone: true,
      legalAddress: true,
      waivers: true,
      accountDeletion: true,
      dataExport: true,
    });
  });

  it("turns a switch off when a procedure it needs is missing", async () => {
    const { capabilitiesFrom } = await import("./settings-capabilities");
    const without = paths.filter((path) => path !== "operator.createWaiver");
    expect(capabilitiesFrom(without).waivers).toBe(false);
    expect(capabilitiesFrom(without).timeZone).toBe(true);
  });
});

describe("the plan stays on the server for people who may not see money", () => {
  it("refuses a coach before the API is asked", async () => {
    scopes = ["members:read", "sessions:read", "payments:collect"];
    vi.resetModules();
    const { loadPlan } = await import("./settings-data");
    expect(await loadPlan()).toEqual({ state: "denied" });
    expect(calls).toEqual([]);
    expect(logged).toContain("hq.settings.plan_refused");
  });

  it("gives an accountant only the plan's own fields", async () => {
    scopes = ["sessions:read", "payments:read", "reports:read"];
    vi.resetModules();
    const { loadPlan } = await import("./settings-data");
    const plan = await loadPlan();
    expect(plan.state).toBe("ok");
    expect(Object.keys(plan.state === "ok" ? plan.data : {}).sort()).toEqual([
      "billingPortalAvailable",
      "commissionRateBps",
      "currency",
      "effectivePlan",
      "plan",
      "planCancelAtPeriodEnd",
      "planCurrentPeriodEndsAt",
      "planSubscriptionStatus",
    ]);
  });
});

describe("Settings actions send what was confirmed", () => {
  it("changes only the time zone, keeping the name and sports", async () => {
    const { updateTimeZoneAction } =
      await import("@/app/(next)/(hq)/settings/actions");
    const result = await updateTimeZoneAction({ timeZone: "America/Denver" });
    expect(result).toEqual({ ok: true, data: { timeZone: "America/Denver" } });
    const update = calls.find(
      (call) => call.procedure === "operator.updateOrganizationProfile",
    );
    expect(update?.input).toMatchObject({
      name: "Harbour Beach Club",
      timezone: "America/Denver",
      volleyballTypes: ["beach"],
    });
  });

  it("refuses a time zone that doesn't exist without calling the API", async () => {
    const { updateTimeZoneAction } =
      await import("@/app/(next)/(hq)/settings/actions");
    const result = await updateTimeZoneAction({ timeZone: "Mars/Olympus" });
    expect(result).toMatchObject({ ok: false, code: "invalid" });
    expect(calls).toEqual([]);
  });

  it("saves the legal address without touching sales tax", async () => {
    const { updateLegalAddressAction } =
      await import("@/app/(next)/(hq)/settings/actions");
    const result = await updateLegalAddressAction({
      address: {
        legalName: "",
        addressLine1: "2 Pier Ave",
        addressLine2: "",
        locality: "Hermosa Beach",
        administrativeArea: "CA",
        postalCode: "90254",
        countryCode: "us",
      },
    });
    expect(result.ok).toBe(true);
    const saved = calls.find(
      (call) => call.procedure === "operator.updateCommerceSettings",
    );
    expect(saved?.input).toMatchObject({
      legalName: undefined,
      countryCode: "US",
      stripeTaxEnabled: true,
      confirmed: true,
    });
  });

  it("starts checkout for a paid plan and returns to the plan page", async () => {
    const { startPlanCheckoutAction } =
      await import("@/app/(next)/(hq)/settings/actions");
    const result = await startPlanCheckoutAction({
      choice: {
        plan: "club",
        interval: "year",
        uploadPacks: 500,
        livePacks: 1,
        payAsYouGo: false,
      },
    });
    expect(result).toEqual({
      ok: true,
      data: { url: "https://pay.example/checkout" },
    });
    expect(
      calls.find((call) => call.procedure === "operator.startPlanCheckout")
        ?.input,
    ).toMatchObject({
      plan: "club",
      interval: "year",
      uploadPackQuantity: 100,
      livePackQuantity: 1,
      successUrl: "https://hq.duna.coach/settings/plan?billing=success",
      cancelUrl: "https://hq.duna.coach/settings/plan?billing=cancelled",
    });
  });

  it("never starts checkout for the free plan", async () => {
    const { startPlanCheckoutAction } =
      await import("@/app/(next)/(hq)/settings/actions");
    const result = await startPlanCheckoutAction({
      choice: {
        plan: "coach" as never,
        interval: "month",
        uploadPacks: 0,
        livePacks: 0,
        payAsYouGo: false,
      },
    });
    expect(result).toMatchObject({ ok: false, code: "invalid" });
    expect(calls).toEqual([]);
  });

  it("says nothing changed when the API refuses the person", async () => {
    refuse = true;
    const { openBillingAction } =
      await import("@/app/(next)/(hq)/settings/actions");
    const result = await openBillingAction();
    expect(result).toMatchObject({
      ok: false,
      code: "denied",
      reference: "request-1",
    });
    expect(result.ok === false && result.message).toMatch(
      /Nothing was changed/,
    );
    expect(logged).toContain("hq.settings.action_denied");
  });

  it("saves a waiver with section ids the API accepts, and refuses an empty one", async () => {
    const { saveWaiverAction } =
      await import("@/app/(next)/(hq)/settings/actions");
    const empty = await saveWaiverAction({
      draft: {
        title: "",
        markdown: "",
        signatureValidityDays: 365,
        requiresSignature: true,
        requiresParentForMinors: true,
        appliesToMembers: false,
        appliesToBookings: false,
        keySections: [],
      },
    });
    expect(empty).toMatchObject({ ok: false, code: "invalid" });
    expect(calls).toEqual([]);

    const saved = await saveWaiverAction({
      draft: {
        title: "Participation waiver",
        markdown: "I accept the risks of playing beach volleyball.",
        signatureValidityDays: 365,
        requiresSignature: true,
        requiresParentForMinors: true,
        playerAcknowledgementMinimumAge: 15,
        appliesToMembers: true,
        appliesToBookings: false,
        keySections: [
          {
            id: "tmp",
            title: "Release of liability",
            markdown: "I release the club.",
            acknowledgementRequired: true,
          },
        ],
      },
    });
    expect(saved.ok).toBe(true);
    expect(
      calls.find((call) => call.procedure === "operator.createWaiver")?.input,
    ).toMatchObject({
      title: "Participation waiver",
      appliesToMembers: true,
      playerAcknowledgementMinimumAge: 15,
      keySections: [
        {
          id: "release-of-liability",
          title: "Release of liability",
          markdown: "I release the club.",
          acknowledgementRequired: true,
        },
      ],
    });
  });
});
