import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  capabilitiesFrom,
  procedureNames,
  WEBSITE_CAPABILITY_PROCEDURES,
  type WebsiteCapabilities,
} from "./website-capabilities";
import { starterDocument } from "./website-model";

/**
 * Website's server actions against its rules (H-WEBSITE):
 * - the guard: a switch turns on by itself when its procedures are served,
 *   so a switch that is on must never answer "isn't switched on yet";
 * - Publish refuses without the person's confirmation;
 * - asking Duna proposes and never publishes;
 * - the role table: a manager edits but cannot publish, a coach does neither.
 */
const state = vi.hoisted(() => ({
  logged: [] as string[],
  demo: false,
  roles: ["owner"] as string[],
  capabilities: undefined as WebsiteCapabilities | undefined,
  cookies: new Map<string, string>(),
  service: {
    saveWebsiteEdit: vi.fn(),
    requestWebsiteRevision: vi.fn(),
    processWebsiteRevision: vi.fn(),
    discardWebsiteChanges: vi.fn(),
    getClubWebsite: vi.fn(),
    websitePublishPages: vi.fn(),
    createClubWebsite: vi.fn(),
    updateWebsiteBrief: vi.fn(),
  },
  provisioning: {
    publishWebsiteRevision: vi.fn(),
    connectWebsiteDomain: vi.fn(),
    websiteHostingReadiness: vi.fn(() => ({ configured: true, missing: [] })),
  },
  billing: {
    startWebsiteCheckout: vi.fn(),
    openWebsiteBillingPortal: vi.fn(),
    cancelWebsiteSubscription: vi.fn(),
  },
}));

vi.mock("@duna/observability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@duna/observability")>()),
  log: {
    info: (event: string) => state.logged.push(event),
    warn: (event: string) => state.logged.push(event),
    error: (event: string) => state.logged.push(event),
  },
  report: () => "reference",
}));
vi.mock("@duna/api", () => ({
  hasDunaAiGatewayCredential: () => true,
  usesDemoData: () => state.demo,
}));
vi.mock("@duna/api/website-service", () => state.service);
vi.mock("@duna/api/website-provisioning", () => state.provisioning);
vi.mock("@duna/api/website-billing", () => state.billing);
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      state.cookies.has(name) ? { value: state.cookies.get(name) } : undefined,
    set: (name: string, value: string) => state.cookies.set(name, value),
  }),
}));
vi.mock("@/lib/api", () => ({
  getServerContext: async () => ({
    requestId: "request-1",
    actor: {
      personId: "p",
      displayName: "Owner",
      roles: state.roles,
      organizationId: "o",
      scopes: [],
      ageBand: "adult",
      isDemo: state.demo,
    },
  }),
}));
vi.mock("@/components/website/website-data", async () => {
  const roles = (r: string[]) => ({
    edit: r.some((x) => ["owner", "manager", "super-admin"].includes(x)),
    publish: r.some((x) => ["owner", "super-admin"].includes(x)),
  });
  return {
    websiteContext: async () => ({
      organization: "Harbor Sands",
      demo: state.demo,
      permissions: roles(state.roles),
      capabilities: state.capabilities,
    }),
  };
});

const site = "10000000-0000-4000-8000-000000000001";
const version = "20000000-0000-4000-8000-000000000001";
const doc = starterDocument("Harbor Sands");

async function servedNames() {
  const [service, provisioning, billing] = await Promise.all([
    vi.importActual<Record<string, unknown>>("@duna/api/website-service"),
    vi.importActual<Record<string, unknown>>("@duna/api/website-provisioning"),
    vi.importActual<Record<string, unknown>>("@duna/api/website-billing"),
  ]);
  return procedureNames({
    "website-service": service,
    "website-provisioning": provisioning,
    "website-billing": billing,
  });
}

let served: WebsiteCapabilities;

beforeEach(async () => {
  state.logged.length = 0;
  state.demo = false;
  state.roles = ["owner"];
  state.cookies.clear();
  served ??= capabilitiesFrom(await servedNames());
  state.capabilities = served;
  for (const group of [state.service, state.provisioning, state.billing])
    for (const fn of Object.values(group))
      (fn as ReturnType<typeof vi.fn>).mockClear();
  state.service.getClubWebsite.mockResolvedValue({
    revisions: [{ id: version, status: "draft", document: doc }],
  });
  state.service.saveWebsiteEdit.mockResolvedValue({ id: version });
  state.service.requestWebsiteRevision.mockResolvedValue({ id: version });
  state.service.discardWebsiteChanges.mockResolvedValue({ discarded: 1 });
  state.service.websitePublishPages.mockResolvedValue([]);
  state.service.createClubWebsite.mockResolvedValue({ id: site });
  state.service.updateWebsiteBrief.mockResolvedValue({});
  state.provisioning.publishWebsiteRevision.mockResolvedValue({});
  state.provisioning.connectWebsiteDomain.mockResolvedValue({
    domain: "www.club.example",
    ready: false,
    verified: false,
    instructions: "Update DNS",
    dnsRecords: [],
    verification: [],
  });
  state.billing.startWebsiteCheckout.mockResolvedValue({
    url: "https://pay.example",
  });
  state.billing.openWebsiteBillingPortal.mockResolvedValue({
    url: "https://pay.example",
  });
  state.billing.cancelWebsiteSubscription.mockResolvedValue({});
}, 120_000);

const actions = () => import("@/app/(next)/(hq)/website/actions");

describe("Website capability switches never lead to a dead end", () => {
  it("matches what the website service serves today", () => {
    expect(served).toEqual(
      Object.fromEntries(
        Object.keys(WEBSITE_CAPABILITY_PROCEDURES).map((key) => [key, true]),
      ),
    );
  });

  it("every switch that is on reaches its service and never answers 'needs API'", async () => {
    const a = await actions();
    const results = [
      await a.saveSectionAction(
        {
          siteId: site,
          section: "top",
          baseVersionId: version,
          fields: { headline: "New" },
        },
        crypto.randomUUID(),
      ),
      await a.askAction(
        { siteId: site, request: "Change the headline to: New" },
        crypto.randomUUID(),
      ),
      await a.discardAction({ siteId: site }),
      await a.publishAction({
        siteId: site,
        versionId: version,
        confirmed: true,
      }),
      await a.domainAction({ siteId: site, domain: "www.club.example" }),
      await a.checkoutAction({ siteId: site }, crypto.randomUUID()),
      await a.billingAction({ siteId: site }),
      await a.cancelPlanAction({ siteId: site, confirmed: true }),
      await a.createSiteAction(
        { name: "Harbor Sands", brief: "Lead with juniors" },
        crypto.randomUUID(),
      ),
      await a.referencesAction({
        siteId: site,
        brief: "Lead with juniors",
        sourceUrl: "",
        inspirationUrls: [],
      }),
    ];
    expect(state.logged).not.toContain("hq.website.action_needs_api");
    expect(results.filter((result) => !result.ok)).toEqual([]);
  });

  it("a switch that is off answers honestly and calls nothing", async () => {
    state.capabilities = { ...served, ask: false, publish: false };
    const a = await actions();
    expect(
      await a.askAction(
        { siteId: site, request: "Change the headline to: New" },
        crypto.randomUUID(),
      ),
    ).toMatchObject({ ok: false, code: "not-configured" });
    expect(
      await a.publishAction({
        siteId: site,
        versionId: version,
        confirmed: true,
      }),
    ).toMatchObject({ ok: false, code: "not-configured" });
    expect(state.service.requestWebsiteRevision).not.toHaveBeenCalled();
    expect(state.provisioning.publishWebsiteRevision).not.toHaveBeenCalled();
  });
});

describe("Nothing is published until a person confirms Publish", () => {
  it("refuses to publish without the confirmation", async () => {
    const a = await actions();
    const result = await a.publishAction({
      siteId: site,
      versionId: version,
      confirmed: false,
    });
    expect(result).toMatchObject({ ok: false, code: "unconfirmed" });
    expect(state.provisioning.publishWebsiteRevision).not.toHaveBeenCalled();
    expect(state.service.websitePublishPages).not.toHaveBeenCalled();
  });

  it("asking Duna proposes an unpublished version and never publishes", async () => {
    const a = await actions();
    const result = await a.askAction(
      {
        siteId: site,
        request: "Change the headline to: Winter leagues start 6 January",
      },
      crypto.randomUUID(),
    );
    expect(result).toEqual({ ok: true, data: { state: "working" } });
    expect(state.service.requestWebsiteRevision).toHaveBeenCalledTimes(1);
    expect(state.service.processWebsiteRevision).toHaveBeenCalledWith(version);
    expect(state.provisioning.publishWebsiteRevision).not.toHaveBeenCalled();
  });

  it("a hand edit is saved unpublished and never published", async () => {
    const a = await actions();
    await a.saveSectionAction(
      {
        siteId: site,
        section: "home:0",
        baseVersionId: version,
        fields: { body: "We play all year." },
      },
      crypto.randomUUID(),
    );
    expect(state.service.saveWebsiteEdit).toHaveBeenCalledTimes(1);
    expect(state.service.saveWebsiteEdit.mock.calls[0]![1]).toMatchObject({
      summary: "Edited “About the club” text",
    });
    expect(state.provisioning.publishWebsiteRevision).not.toHaveBeenCalled();
  });

  it("refuses an edit made on a version that is no longer the newest", async () => {
    const a = await actions();
    const result = await a.saveSectionAction(
      {
        siteId: site,
        section: "top",
        baseVersionId: "stale",
        fields: { headline: "New" },
      },
      crypto.randomUUID(),
    );
    expect(result).toMatchObject({ ok: false, code: "conflict" });
    expect(state.service.saveWebsiteEdit).not.toHaveBeenCalled();
  });

  it("on the demo club, a proposal is saved and the live version stays", async () => {
    state.demo = true;
    const a = await actions();
    const asked = await a.askAction(
      {
        siteId: site,
        request: "Change the headline to: Winter leagues start 6 January",
      },
      crypto.randomUUID(),
    );
    expect(asked).toMatchObject({ ok: true, data: { state: "proposed" } });
    const saved = JSON.parse(state.cookies.get("duna-demo-website")!);
    expect(saved.liveId).toBe("base");
    expect(saved.changes).toHaveLength(1);
    expect(saved.changes[0].edits).toEqual({
      headline: "Winter leagues start 6 January",
    });
    expect(
      await a.askAction(
        { siteId: site, request: "Make it pop" },
        crypto.randomUUID(),
      ),
    ).toMatchObject({ ok: false, code: "invalid" });
  });
});

describe("Who may edit and who may publish follows the role table", () => {
  it("a manager edits and asks but cannot publish, connect a domain or touch the plan", async () => {
    state.roles = ["manager"];
    const a = await actions();
    expect(
      await a.saveSectionAction(
        {
          siteId: site,
          section: "top",
          baseVersionId: version,
          fields: { headline: "New" },
        },
        crypto.randomUUID(),
      ),
    ).toMatchObject({ ok: true });
    for (const result of [
      await a.publishAction({
        siteId: site,
        versionId: version,
        confirmed: true,
      }),
      await a.domainAction({ siteId: site, domain: "www.club.example" }),
      await a.checkoutAction({ siteId: site }, crypto.randomUUID()),
      await a.cancelPlanAction({ siteId: site, confirmed: true }),
    ])
      expect(result).toMatchObject({ ok: false, code: "denied" });
    expect(state.provisioning.publishWebsiteRevision).not.toHaveBeenCalled();
    expect(state.billing.startWebsiteCheckout).not.toHaveBeenCalled();
  });

  it("a coach can neither edit, ask nor publish", async () => {
    state.roles = ["coach"];
    const a = await actions();
    for (const result of [
      await a.saveSectionAction(
        {
          siteId: site,
          section: "top",
          baseVersionId: version,
          fields: { headline: "New" },
        },
        crypto.randomUUID(),
      ),
      await a.askAction(
        { siteId: site, request: "Change the headline to: New" },
        crypto.randomUUID(),
      ),
      await a.discardAction({ siteId: site }),
      await a.publishAction({
        siteId: site,
        versionId: version,
        confirmed: true,
      }),
    ])
      expect(result).toMatchObject({ ok: false, code: "denied" });
    expect(state.service.saveWebsiteEdit).not.toHaveBeenCalled();
    expect(state.service.requestWebsiteRevision).not.toHaveBeenCalled();
    expect(state.provisioning.publishWebsiteRevision).not.toHaveBeenCalled();
  });
});
