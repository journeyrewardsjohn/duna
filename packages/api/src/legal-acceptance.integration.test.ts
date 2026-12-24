/** A new player's agreement to the terms is saved once, with what they saw. */
import { legalDocument } from "@duna/core/legal-documents";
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
import {
  recordSignUpAcceptance,
  recordSignUpAcceptanceSafely,
} from "./legal-acceptance";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const now = new Date("2027-01-05T15:00:00Z");

function account(id: string, createdAt: string): User {
  return {
    id,
    email: `${id}@example.test`,
    firstName: "Nico",
    lastName: "Newcomer",
    createdAt,
    metadata: {},
    externalId: null,
    profilePictureUrl: null,
  } as unknown as User;
}

const rowsFor = async (userId: string) =>
  (
    await pg.query<Record<string, unknown>>(
      `SELECT a.* FROM legal_acceptances a
       JOIN people p ON p.id = a.person_id WHERE p.workos_user_id = $1`,
      [userId],
    )
  ).rows;

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

afterAll(async () => {
  await pg.close();
});

describe("agreeing to the terms at sign-up", () => {
  const user = account("user_new", "2027-01-05T14:58:00Z");
  const input = {
    user,
    surface: "web-sign-up",
    siteUrl: "https://duna.coach",
    ipAddress: "203.0.113.7",
    userAgent: "Test browser",
    now,
  } as const;

  it("saves the version, the addresses and where it happened", async () => {
    expect(await recordSignUpAcceptance(input)).toBe(true);
    const rows = await rowsFor("user_new");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      document_key: "consumer-terms",
      document_version: legalDocument("terms").version,
      acceptance_method: "clickwrap",
      accepted_as: "self",
      surface: "web-sign-up",
      ip_address: "203.0.113.7",
      user_agent: "Test browser",
      evidence: {
        termsUrl: "https://duna.coach/terms",
        privacyUrl: "https://duna.coach/privacy",
        privacyVersion: legalDocument("privacy").version,
      },
    });
  });

  it("writes nothing the second time", async () => {
    expect(await recordSignUpAcceptance(input)).toBe(false);
    expect(await rowsFor("user_new")).toHaveLength(1);
  });

  it("saves a sign-up in the Player app", async () => {
    await recordSignUpAcceptance({
      ...input,
      user: account("user_app", "2027-01-05T14:59:00Z"),
      surface: "player-app",
    });
    expect((await rowsFor("user_app"))[0]).toMatchObject({
      surface: "player-app",
    });
  });

  it("never says a player who already had an account agreed", async () => {
    expect(
      await recordSignUpAcceptance({
        ...input,
        user: account("user_old", "2026-06-01T12:00:00Z"),
      }),
    ).toBe(false);
    expect(await rowsFor("user_old")).toHaveLength(0);
  });

  it("lets the sign-in finish when the record can't be saved", async () => {
    state.db = null;
    await expect(
      recordSignUpAcceptanceSafely({
        ...input,
        user: account("user_down", "2027-01-05T14:59:00Z"),
      }),
    ).resolves.toBeUndefined();
    state.db = db;
  });
});
