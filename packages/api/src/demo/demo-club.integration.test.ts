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
import { demoPersonaKeys } from "./roster";
import {
  deleteDemoClub,
  ensureDemoClub,
  listDemoPersonas,
  reapExpiredDemoClubs,
} from "./workspace";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 240_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const owner = "70000000-0000-4000-8000-000000000001";
const realClub = "70000000-0000-4000-8000-000000000002";
// Relative to the real clock, as in production: some checks compare with the
// database's own now() (a session that has ended takes no booking).
const now = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 3_600_000);
const fetchSpy = vi.fn<typeof fetch>();
const ownerActor: ApiActor = {
  personId: owner,
  displayName: "Olivia Owner",
  roles: ["player"],
  scopes: [...scopesForRoles(["player"])],
  ageBand: "adult",
  isDemo: false,
};
const demo = (at = now) =>
  createCaller(createApiContext({ actor: ownerActor, now: at })).demo;

/** Runs the build job the way the workflows cron does; counts statements. */
async function build(jobId: string | undefined, at = now) {
  expect(jobId).toBeDefined();
  let queries = 0;
  const original = pg.query.bind(pg);
  const spy = vi
    .spyOn(pg, "query")
    .mockImplementation((...args: Parameters<typeof pg.query>) => {
      queries += 1;
      return original(...args) as ReturnType<typeof pg.query>;
    });
  const started = Date.now();
  const job = await processWorkflowJobById(jobId!, at).finally(() =>
    spy.mockRestore(),
  );
  expect(job?.status).toBe("succeeded");
  return { queries, milliseconds: Date.now() - started };
}

async function demoPeopleOf(organizationId: string) {
  const rows = await pg.query<{ id: string }>(
    `SELECT id FROM people WHERE demo_organization_id = '${organizationId}'`,
  );
  return rows.rows.map((row) => row.id);
}

beforeAll(async () => {
  await applyAllMigrations(pg);
  await pg.exec(`
    INSERT INTO people (id, display_name, handle, email, age_band)
      VALUES ('${owner}', 'Olivia Owner', 'olivia-owner', 'olivia@club.example', 'adult');
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${realClub}', 'real-club', 'Real Club', 'USD', 'America/Los_Angeles');
    INSERT INTO organization_memberships (organization_id, person_id, role)
      VALUES ('${realClub}', '${owner}', 'owner');
  `);
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => clearDemoWorkspaceCache());
afterAll(async () => {
  vi.unstubAllGlobals();
  await pg.close();
});

/** Every row, in every table, with a uuid column holding one of `ids`. */
async function rowsNaming(ids: readonly string[]) {
  const columns = await pg.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND data_type = 'uuid'`,
  );
  const list = ids.map((id) => `'${id}'`).join(",");
  const found: string[] = [];
  for (const { table_name, column_name } of columns.rows) {
    const result = await pg.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM "${table_name}" WHERE "${column_name}" IN (${list})`,
    );
    if (result.rows[0]!.n > 0) {
      found.push(`${table_name}.${column_name}: ${result.rows[0]!.n}`);
    }
  }
  return found;
}

describe("the demo club", () => {
  let organizationId = "";
  let demoPeople: string[] = [];

  it("is built through the real services, with its people offline", async () => {
    const opened = await demo().open();
    expect(opened.club.state).toBe("building");
    organizationId = opened.club.organizationId;
    const cost = await build(opened.jobId);
    console.info(
      `demo seed: ${cost.milliseconds} ms, ${cost.queries} statements`,
    );
    expect(await demo().status()).toMatchObject({
      organizationId,
      state: "ready",
    });
    // A tournament (and league) in every lifecycle state.
    const events = await pg.query<{
      title: string;
      status: string;
      waitlisted: number;
      refunded: number;
      complete: number;
      paid_prizes: number;
    }>(`SELECT s.title, s.status,
        (SELECT count(*)::int FROM registrations r WHERE r.session_id = s.id AND r.status = 'waitlisted') AS waitlisted,
        (SELECT count(*)::int FROM registrations r WHERE r.session_id = s.id AND r.status = 'refunded') AS refunded,
        (SELECT count(*)::int FROM matches m WHERE m.division_id = d.id AND m.status = 'complete') AS complete,
        (SELECT count(*)::int FROM live_prize_awards a WHERE a.division_id = d.id AND a.status = 'marked_paid') AS paid_prizes
      FROM sessions s JOIN divisions d ON d.session_id = s.id`);
    const byTitle = Object.fromEntries(
      events.rows.map((row) => [row.title, row]),
    );
    expect(
      Object.fromEntries(events.rows.map((row) => [row.title, row.status])),
    ).toEqual({
      "Spring Sand Open": "draft",
      "Harbor Sands Winter Classic": "registration-open",
      "Holiday Doubles": "published",
      "Sunday Coed Cup": "published",
      "Pier Open": "live",
      "Sunset Shootout": "completed",
      "Harbor Sands King of the Beach": "completed",
      "Storm Watch Doubles": "cancelled",
    });
    expect(byTitle["Holiday Doubles"]!.waitlisted).toBe(2);
    expect(byTitle["Storm Watch Doubles"]!.refunded).toBe(3);
    expect(byTitle["Pier Open"]!.complete).toBe(2);
    expect(byTitle["Harbor Sands King of the Beach"]!.paid_prizes).toBe(2);
    // A league season in each state, built through the real transitions.
    const seasons = await pg.query<{
      name: string;
      status: string;
      current_week: number;
      finals: number;
    }>(`SELECT s.name, s.status, s.current_week,
        (SELECT count(*)::int FROM league_fixtures f WHERE f.season_id = s.id AND f.status = 'final') AS finals
      FROM league_seasons s WHERE s.organization_id = '${organizationId}'`);
    expect(
      Object.fromEntries(seasons.rows.map((row) => [row.name, row.status])),
    ).toEqual({
      "Thursday Winter League": "registration-open",
      "Tuesday Night Coed League": "in-season",
      "Fall Doubles League": "playoffs",
      "Summer Sand League": "completed",
    });
    const running = seasons.rows.find(
      (row) => row.name === "Tuesday Night Coed League",
    )!;
    expect(running.current_week).toBe(4);
    // Eight teams, four matches a week, weeks 1–3 played.
    expect(running.finals).toBe(12);
    // Opening again reuses it.
    expect(await demo().open()).toEqual({
      club: expect.objectContaining({ organizationId, state: "ready" }),
    });
    expect((await demo().personas()).map((persona) => persona.key)).toEqual([
      ...demoPersonaKeys,
    ]);
    expect((await listDemoPersonas(organizationId)).length).toBe(6);
    // Nothing reached a provider.
    expect(fetchSpy).not.toHaveBeenCalled();

    const people = await pg.query<{
      id: string;
      email: string | null;
      phone_e164: string | null;
      profile_visibility: string;
      stripe_customer_id: string | null;
    }>(
      `SELECT id, email, phone_e164, profile_visibility, stripe_customer_id
       FROM people WHERE demo_organization_id = '${organizationId}'`,
    );
    demoPeople = people.rows.map((row) => row.id);
    expect(people.rows.length).toBeGreaterThan(40);
    for (const row of people.rows) {
      expect(row.email).toMatch(/@example\.invalid$/);
      expect(row.phone_e164).toBeNull();
      expect(row.stripe_customer_id).toBeNull();
      expect(row.profile_visibility).not.toBe("public");
    }
    // The database refuses to make one public or give one a phone.
    await expect(
      pg.exec(
        `UPDATE people SET profile_visibility = 'public' WHERE id = '${demoPeople[0]}'`,
      ),
    ).rejects.toThrow(/people_demo_offline/);
    await expect(
      pg.exec(
        `UPDATE people SET phone_e164 = '+13105550100' WHERE id = '${demoPeople[0]}'`,
      ),
    ).rejects.toThrow(/people_demo_offline/);
  });

  it("resets to a fresh club under the same id, leaving no old row behind", async () => {
    const before = await demoPeopleOf(organizationId);
    expect(before.length).toBeGreaterThan(40);
    const reset = await demo().reset({ confirmed: true });
    expect(reset.club).toMatchObject({ organizationId, state: "building" });
    await build(reset.jobId);
    expect(await demo().status()).toMatchObject({
      organizationId,
      state: "ready",
    });
    expect(await rowsNaming(before)).toEqual([]);
    demoPeople = await demoPeopleOf(organizationId);
    expect(demoPeople.length).toBe(before.length);
  });

  it("deletes without leaving a row behind, and never a real club's", async () => {
    expect(organizationId).not.toBe("");
    await expect(deleteDemoClub(realClub)).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/not a demo club/) },
    });
    expect(await rowsNaming([organizationId, ...demoPeople])).not.toEqual([]);
    expect(await deleteDemoClub(organizationId)).toBe(true);
    expect(await rowsNaming([organizationId, ...demoPeople])).toEqual([]);
    const survivors = await pg.query<{ n: number }>(
      `SELECT (SELECT count(*) FROM people WHERE id = '${owner}')
            + (SELECT count(*) FROM organizations WHERE id = '${realClub}')
            + (SELECT count(*) FROM organization_memberships WHERE organization_id = '${realClub}') AS n`,
    );
    expect(survivors.rows[0]!.n).toBe(3);
  });

  it("is reaped once nobody has opened it for 30 days", async () => {
    const { club } = await ensureDemoClub({ personId: owner, now });
    const later = new Date(now.getTime() + 31 * 86_400_000);
    expect(await reapExpiredDemoClubs({ now: now })).toEqual({ deleted: 0 });
    expect(await reapExpiredDemoClubs({ now: later })).toEqual({ deleted: 1 });
    expect(await rowsNaming([club.organizationId])).toEqual([]);
  });
});
