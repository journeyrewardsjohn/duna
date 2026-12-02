/**
 * HQ-SPEED: signing a request in is on the path of every page and every API
 * call, and each statement is a round trip to the primary. This pins how many
 * of them wait for one another (a "wave" is a group of statements sent
 * together), and that reading them together changed nothing about who the
 * person is or what they may do.
 */
import type { User } from "@workos-inc/node";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "./catalog-booking.test-support";
import { createApiContextFromWorkOSSession } from "./context";
import { countRoundTrips } from "./round-trips.test-support";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const measured = countRoundTrips(pg);

const ids = {
  club: "41000000-0000-4000-8000-000000000001",
  otherClub: "41000000-0000-4000-8000-000000000002",
  newClub: "41000000-0000-4000-8000-000000000003",
  manager: "42000000-0000-4000-8000-000000000001",
  parent: "42000000-0000-4000-8000-000000000002",
  child: "42000000-0000-4000-8000-000000000003",
  newcomer: "42000000-0000-4000-8000-000000000004",
} as const;

function workosUser(id: string, email: string): User {
  return {
    id,
    email,
    firstName: "Test",
    lastName: "Person",
    metadata: {},
    externalId: null,
    profilePictureUrl: null,
  } as unknown as User;
}

beforeAll(async () => {
  await applyAllMigrations(pg);
  // Not credentials: sign-in only has to look configured for the service to
  // read the database, and no request leaves this process.
  vi.stubEnv("WORKOS_CLIENT_ID", "client_test_not_real");
  vi.stubEnv("WORKOS_API_KEY", "not-a-real-key");
  await pg.exec(`
    INSERT INTO organizations (id, slug, name, currency, timezone, workos_organization_id) VALUES
      ('${ids.club}', 'speed-club', 'Speed Club', 'USD', 'UTC', 'org_speed_club'),
      ('${ids.otherClub}', 'other-club', 'Other Club', 'USD', 'UTC', 'org_other_club'),
      ('${ids.newClub}', 'new-club', 'New Club', 'USD', 'UTC', 'org_new_club');
    INSERT INTO people (id, display_name, handle, email, workos_user_id, birth_date, is_minor, age_band) VALUES
      ('${ids.manager}', 'Morgan Manager', 'morgan-manager', 'morgan@example.test', 'user_manager', '1985-01-01', false, 'adult'),
      ('${ids.parent}', 'Pat Parent', 'pat-parent', 'pat@example.test', 'user_parent', '1982-01-01', false, 'adult'),
      ('${ids.child}', 'Casey Child', 'casey-child', NULL, NULL, '2014-01-01', true, 'under-13'),
      ('${ids.newcomer}', 'Nico Newcomer', 'nico-newcomer', 'nico@example.test', 'user_newcomer', '1990-01-01', false, 'adult');
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES
      ('${ids.club}', '${ids.manager}', 'accountant'),
      ('${ids.otherClub}', '${ids.manager}', 'front-desk');
    INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status)
      VALUES ('${ids.parent}', '${ids.child}', 'parent', true, 'verified');
  `);
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await pg.close();
});

describe("signing a request in (HQ-SPEED)", () => {
  it("resolves returning staff in three waves, and the stored role stays authoritative", async () => {
    const { value, waves } = await measured(() =>
      createApiContextFromWorkOSSession({
        user: workosUser("user_manager", "morgan@example.test"),
        organizationId: "org_speed_club",
        // The identity provider's default role must not add a second role.
        role: "member",
      }),
    );
    // The person; everything that needs only the person; the memberships.
    expect(waves).toBeLessThanOrEqual(3);
    expect(value.actor).toMatchObject({
      personId: ids.manager,
      organizationId: ids.club,
      isDemo: false,
    });
    expect([...value.actor!.roles].sort()).toEqual(["accountant", "player"]);
    expect(value.actor!.scopes).toContain("reports:read");
    expect(value.actor!.scopes).not.toContain("payments:write");
  });

  it("uses the club chosen in the switcher, with that club's role only", async () => {
    const { value, waves } = await measured(() =>
      createApiContextFromWorkOSSession({
        user: workosUser("user_manager", "morgan@example.test"),
        organizationId: "org_speed_club",
        role: "member",
        dunaOrganizationId: ids.otherClub,
      }),
    );
    expect(waves).toBeLessThanOrEqual(3);
    expect(value.actor!.organizationId).toBe(ids.otherClub);
    expect([...value.actor!.roles].sort()).toEqual(["front-desk", "player"]);
  });

  it("ignores a chosen club the person does not belong to", async () => {
    const { value } = await measured(() =>
      createApiContextFromWorkOSSession({
        user: workosUser("user_parent", "pat@example.test"),
        dunaOrganizationId: ids.club,
      }),
    );
    expect(value.actor!.organizationId).toBeUndefined();
    expect([...value.actor!.roles].sort()).toEqual(["guardian", "player"]);
  });

  it("gives a first sign-in its membership once, then reads it like any other", async () => {
    const first = await measured(() =>
      createApiContextFromWorkOSSession({
        user: workosUser("user_newcomer", "nico@example.test"),
        organizationId: "org_new_club",
        role: "member",
      }),
    );
    expect(first.value.actor!.organizationId).toBe(ids.newClub);
    expect([...first.value.actor!.roles].sort()).toEqual(["coach", "player"]);
    const again = await measured(() =>
      createApiContextFromWorkOSSession({
        user: workosUser("user_newcomer", "nico@example.test"),
        organizationId: "org_new_club",
        role: "admin",
      }),
    );
    expect(again.waves).toBeLessThanOrEqual(3);
    // The stored coach role stands; the provider's "admin" adds nothing.
    expect([...again.value.actor!.roles].sort()).toEqual(["coach", "player"]);
    const rows = await pg.query<{ role: string }>(
      `SELECT role FROM organization_memberships WHERE person_id = '${ids.newcomer}'`,
    );
    expect(rows.rows.map((row) => row.role)).toEqual(["coach"]);
  });
});
