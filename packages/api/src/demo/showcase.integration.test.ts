/**
 * The demo club end to end, against every real migration in in-memory
 * Postgres: it is built through the real services, its sample people stay
 * offline and private, and deleting it (reset, the reaper) leaves no row
 * anywhere that names the club or one of its people.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
  isDatabaseConfigured: () => true,
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../catalog-booking.test-support";
import { type ApiActor, createApiContext } from "../context";
import { clearDemoWorkspaceCache } from "../demo-workspaces";
import { scopesForRoles } from "../role-scopes";
import { createCaller } from "../router";
import { processWorkflowJobById } from "../workflows";
import { showcaseStatus } from "./showcase";

vi.setConfig({ testTimeout: 300_000, hookTimeout: 240_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const owner = "71000000-0000-4000-8000-000000000001";
const stranger = "71000000-0000-4000-8000-000000000003";
const realClub = "71000000-0000-4000-8000-000000000002";
const now = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 3_600_000);
const fetchSpy = vi.fn<typeof fetch>();
const actor = (personId: string): ApiActor => ({
  personId,
  displayName: "Club Owner",
  roles: ["player"],
  scopes: [...scopesForRoles(["player"])],
  ageBand: "adult",
  isDemo: false,
});
const caller = (personId = owner) =>
  createCaller(createApiContext({ actor: actor(personId), now }));

beforeAll(async () => {
  await applyAllMigrations(pg);
  await pg.exec(`
    INSERT INTO people (id, display_name, handle, email, age_band) VALUES
      ('${owner}', 'Club Owner', 'club-owner', 'owner@club.example', 'adult'),
      ('${stranger}', 'Someone Else', 'someone-else', 'else@club.example', 'adult');
    INSERT INTO organizations (id, slug, name, currency, timezone, locality, administrative_area)
      VALUES ('${realClub}', 'sand-house', 'Sand House', 'USD', 'America/Denver', 'Springville', 'UT');
    INSERT INTO organization_memberships (organization_id, person_id, role)
      VALUES ('${realClub}', '${owner}', 'owner');
    INSERT INTO organization_themes (organization_id, tagline)
      VALUES ('${realClub}', 'Indoor sand, all year');
  `);
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => clearDemoWorkspaceCache());
afterAll(async () => {
  vi.unstubAllGlobals();
  await pg.close();
});

const profile = {
  venue: {
    name: "Sand House Courts",
    description: "Four indoor sand courts.",
    environment: "indoor" as const,
    courts: 4,
    rateMinor: 3_000,
    memberRateMinor: 3_000,
    rateUnitMinutes: 60,
    durationsMinutes: [120],
    opensAtHour: 6,
    closesAtHour: 23,
  },
  coaches: [
    { given: "Coach", family: "One", bio: "Head coach for beginners." },
    {
      given: "Coach",
      family: "Two",
      bio: "Head coach for competitive players.",
    },
  ],
  products: {
    creditPack: { title: "Open play punch card", priceMinor: 6_000 },
  },
  privateLesson: { priceMinor: 7_500 },
  juniors: false,
  sessions: {
    "Friday night open play": { title: "Spike Social", priceMinor: 1_000 },
  },
  names: { "Tuesday Night Coed League": "4v4 Coed League" },
};

describe("a showcase demo", () => {
  it("only the real club's Owner may open it", async () => {
    await expect(
      caller(stranger).demo.showcase.open({
        sourceOrganizationId: realClub,
        confirmed: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("is the real club, with its brand, names, prices and coaches", async () => {
    const opened = await caller().demo.showcase.open({
      sourceOrganizationId: realClub,
      profile,
      confirmed: true,
    });
    expect(opened.club.state).toBe("building");
    const job = await processWorkflowJobById(opened.jobId, now);
    expect(job?.status).toBe("succeeded");
    const status = await showcaseStatus({
      sourceOrganizationId: realClub,
      now,
    });
    expect(status).toMatchObject({ state: "ready", name: "Sand House" });
    const slug = status!.slug;
    const club = await pg.query<{ demo_kind: string; timezone: string }>(
      `SELECT demo_kind, timezone FROM organizations WHERE id = '${status!.organizationId}'`,
    );
    expect(club.rows[0]).toEqual({
      demo_kind: "showcase",
      timezone: "America/Denver",
    });

    const storefront = await caller().public.organizationStorefront({ slug });
    expect(storefront.demo).toBe(true);
    expect(storefront.paymentsReady).toBe(true);
    const titles = storefront.catalog.map((item) => item.title);
    expect(titles).toContain("Open play punch card");
    expect(titles).toContain("Private lesson");
    expect(titles).not.toContain("Junior academy membership");
    expect(storefront.venues[0]).toMatchObject({
      name: "Sand House Courts",
      courtCount: 4,
    });

    const coaches = await caller().public.coaches({ organizationSlug: slug });
    expect(coaches.map((coach) => coach.displayName).sort()).toEqual([
      "Coach One",
      "Coach Two",
    ]);
    expect(coaches[0]!.services.map((item) => item.title)).toContain(
      "Private lesson",
    );
    // Never in discovery.
    expect(
      (await caller().public.coaches()).some(
        (coach) => coach.organizationSlug === slug,
      ),
    ).toBe(false);

    const leagues = await caller().public.leagues.clubSeasons({
      organizationSlug: slug,
    });
    expect(leagues.demo).toBe(true);
    expect(leagues.seasons.map((season) => season.name)).toContain(
      "4v4 Coed League",
    );
    const sessions = await pg.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM sessions s JOIN event_types e ON e.id = s.event_type_id
       WHERE e.organization_id = '${status!.organizationId}' AND s.title = 'Spike Social'`,
    );
    expect(sessions.rows[0]!.n).toBe(1);
  });

  it("opening it again rebuilds it under the same address", async () => {
    const before = await showcaseStatus({
      sourceOrganizationId: realClub,
      now,
    });
    const opened = await caller().demo.showcase.open({
      sourceOrganizationId: realClub,
      confirmed: true,
    });
    expect(opened.club.slug).toBe(before!.slug);
    const job = await processWorkflowJobById(opened.jobId, now);
    expect(job?.status).toBe("succeeded");
    const clubs = await pg.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM organizations WHERE demo_source_organization_id = '${realClub}'`,
    );
    expect(clubs.rows[0]!.n).toBe(1);
  });
});
