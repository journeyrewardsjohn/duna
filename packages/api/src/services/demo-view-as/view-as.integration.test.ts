/**
 * View as a demo member against every real migration in in-memory Postgres:
 * who may start a grant, how long it lives, that a forged one is nothing,
 * and that a view-as call can never reach a real club or a real person.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
} from "../../catalog-booking.test-support";
import { createApiContext } from "../../context";
import { clearDemoWorkspaceCache } from "../../demo-workspaces";
import { appRouter } from "../../router";
import { viewAsDecision, VIEW_AS_REFUSAL } from "./gate";
import { resolveViewAsGrant, startViewAs } from "./grant";
import { viewAsActor } from "./index";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org: demoClub, owner, coach, players, item: demoItem, now } = academy;
const realClub = "11000000-0000-4000-8000-000000000001";
const realItem = "41000000-0000-4000-8000-000000000001";
const otherDemoClub = "12000000-0000-4000-8000-000000000001";
const sample = "60000000-0000-4000-8000-000000000001";
const sampleJunior = "60000000-0000-4000-8000-000000000002";
const otherSample = "60000000-0000-4000-8000-000000000003";
const signedInSample = "60000000-0000-4000-8000-000000000004";

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  await seedAcademy(pg);
  // The academy becomes the owner's demo club; the coach owns another one.
  await pg.exec(`
    UPDATE organizations SET demo_kind = 'instance', demo_owner_person_id = '${owner}' WHERE id = '${demoClub}';
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${realClub}', 'real-club', 'Real Club', 'USD', 'UTC');
    INSERT INTO organizations (id, slug, name, currency, timezone, demo_kind, demo_owner_person_id)
      VALUES ('${otherDemoClub}', 'coach-demo', 'Coach demo', 'USD', 'UTC', 'instance', '${coach}');
    INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, configuration)
      VALUES ('${realItem}', '${realClub}', 'service', 'group-lesson', 'real-training', 'Real training', 'active', '{}'::jsonb);
    INSERT INTO people (id, display_name, handle, demo_organization_id) VALUES
      ('${sample}', 'Sam Parent', 'sample-parent', '${demoClub}'),
      ('${sampleJunior}', 'Jo Junior', 'sample-junior', '${demoClub}'),
      ('${otherSample}', 'Other Sample', 'other-sample', '${otherDemoClub}');
    INSERT INTO people (id, display_name, handle, demo_organization_id, workos_user_id)
      VALUES ('${signedInSample}', 'Signed In', 'signed-in-sample', '${demoClub}', 'user_123');
  `);
  clearDemoWorkspaceCache();
});

afterAll(async () => {
  await pg.close();
});

const start = (realPersonId: string, targetPersonId: string, at = now) =>
  startViewAs({ realPersonId, targetPersonId, now: at });

describe("starting a view-as grant", () => {
  it("works only for a sample person of the caller's own demo club, and is audited", async () => {
    const grant = await start(owner, sample);
    expect(grant.organizationId).toBe(demoClub);
    const audit = await pg.query<{
      actor_person_id: string;
      entity_id: string;
    }>(
      `SELECT actor_person_id, entity_id FROM audit_log WHERE action = 'demo.view_as.start'`,
    );
    expect(audit.rows).toEqual([{ actor_person_id: owner, entity_id: sample }]);

    // Someone else's demo club, a real member, a sample person with a sign-in.
    await expect(start(owner, otherSample)).rejects.toThrow(/your own demo/);
    await expect(start(owner, players[0]!)).rejects.toThrow(/your own demo/);
    await expect(start(owner, signedInSample)).rejects.toThrow(/your own demo/);
    // A real club's staff member cannot mint for the owner's demo club.
    await expect(start(coach, sample)).rejects.toThrow(/your own demo/);
  });
});

describe("a view-as token", () => {
  it("lasts two hours", async () => {
    const { token } = await start(owner, sample);
    const resolved = await resolveViewAsGrant(
      token,
      new Date(now.getTime() + 60_000),
    );
    expect(resolved?.person.id).toBe(sample);
    expect(resolved?.realPersonId).toBe(owner);
    expect(
      await resolveViewAsGrant(
        token,
        new Date(now.getTime() + 2 * 60 * 60_000),
      ),
    ).toBeUndefined();
  });

  it("is nothing once tampered with", async () => {
    const { token } = await start(owner, sample);
    const [grantId, secret] = token.split(".") as [string, string];
    const flipped = `${secret.slice(0, -1)}${secret.endsWith("A") ? "B" : "A"}`;
    const other = await start(owner, sampleJunior);
    const [otherId] = other.token.split(".") as [string];
    for (const forged of [
      `${grantId}.${flipped}`,
      `${otherId}.${secret}`,
      `${grantId}.`,
      "not-a-token",
    ]) {
      expect(await resolveViewAsGrant(forged, now)).toBeUndefined();
    }
  });

  it("ends when the club stops being the owner's demo club", async () => {
    const { token } = await start(owner, sample);
    await pg.exec(
      `UPDATE organizations SET demo_owner_person_id = '${players[0]}' WHERE id = '${demoClub}'`,
    );
    expect(await resolveViewAsGrant(token, now)).toBeUndefined();
  });
});

describe("what a view-as call may do", () => {
  async function actor() {
    const grant = await resolveViewAsGrant(
      (await start(owner, sample)).token,
      now,
    );
    return viewAsActor(grant!, now);
  }
  const decide = async (
    path: string,
    input: unknown,
    type: "query" | "mutation" = "mutation",
  ) =>
    (await viewAsDecision({ actor: await actor(), path, type, input })).allowed;

  it("never touches a real club", async () => {
    const checkout = (catalogItemId: string) => ({
      catalogItemId,
      catalogVariantId: academy.variant,
      quantity: 1,
      idempotencyKey: "70000000-0000-4000-8000-000000000001",
    });
    expect(
      await decide("player.startCatalogCheckout", checkout(demoItem)),
    ).toBe(true);
    expect(
      await decide("player.startCatalogCheckout", checkout(realItem)),
    ).toBe(false);
    expect(
      await decide(
        "player.lessons.unscheduled",
        { organizationId: realClub },
        "query",
      ),
    ).toBe(false);
    expect(await decide("operator.people.list", {}, "query")).toBe(false);
  });

  it("never reads, follows or messages a real person", async () => {
    expect(
      await decide(
        "player.trainingTeams.teamPage",
        { teamId: sample, personId: sampleJunior },
        "query",
      ),
    ).toBe(true);
    expect(
      await decide(
        "player.trainingTeams.teamPage",
        { teamId: sample, personId: players[0] },
        "query",
      ),
    ).toBe(false);
    expect(
      await decide("player.setPlayerFollow", {
        personId: players[0],
        following: true,
      }),
    ).toBe(false);
    expect(
      await decide("messaging.send", { conversationId: sample, body: "Hi" }),
    ).toBe(false);
    expect(
      await decide("player.startCourtCheckout", {
        courtId: sample,
        participants: [{ name: "Friend", email: "friend@example.com" }],
      }),
    ).toBe(false);
  });

  it("refuses account, sign-in and real-money procedures through the router", async () => {
    const caller = appRouter.createCaller(
      createApiContext({ actor: await actor(), now, useDemoActor: false }),
    );
    for (const call of [
      () => caller.player.updateProfile({} as never),
      () => caller.player.premium.verify({} as never),
      () => caller.player.startDunaPlusCheckout({} as never),
      () => caller.messaging.registerPushDevice({} as never),
      () => caller.demoViewAs.start({ personId: sampleJunior }),
    ]) {
      await expect(call()).rejects.toThrow(VIEW_AS_REFUSAL);
    }
  });
});
