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
import { createApiContext, createDemoActor } from "./context";
import {
  recordSignUpAcceptance,
  recordSignUpAcceptanceSafely,
  termsStatus,
} from "./legal-acceptance";
import { appRouter } from "./router";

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

  it("asks a player who already had an account once, and saves the answer", async () => {
    const person = await pg.query<{ id: string }>(
      `INSERT INTO people (display_name, handle, email, workos_user_id, age_band)
       VALUES ('Olly Old', 'olly-old', 'olly@example.test', 'user_olly', 'adult') RETURNING id`,
    );
    const personId = person.rows[0]!.id;
    await pg.query(
      `INSERT INTO legal_acceptances (person_id, document_key, document_version, evidence)
       VALUES ($1, 'consumer-terms', '2026-08-04', '{"termsUrl":"/terms"}')`,
      [personId],
    );
    const { version } = legalDocument("terms");
    const context = createApiContext({
      actor: { ...createDemoActor(["player"]), personId, isDemo: false },
      ipAddress: "203.0.113.9",
      now,
    });
    vi.stubEnv("DUNA_DATA_SOURCE", "database");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "false");
    const { legal } = appRouter.createCaller(context).player;
    expect(await legal.terms()).toMatchObject({ accepted: false, version });
    await expect(
      legal.acceptTerms({ version: "2026-08-04", surface: "player-app" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await termsStatus(personId)).accepted).toBe(false);

    await legal.acceptTerms({ version, surface: "player-app" });
    await legal.acceptTerms({ version, surface: "player-app" });
    expect((await legal.terms()).accepted).toBe(true);
    const rows = await rowsFor("user_olly");
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.document_version === version)).toMatchObject({
      surface: "player-app",
      ip_address: "203.0.113.9",
    });

    const viewer = appRouter.createCaller({
      ...context,
      actor: { ...context.actor!, viewAs: { startedBy: "x" } as never },
    }).player.legal;
    expect((await viewer.terms()).accepted).toBe(true);
    await expect(
      viewer.acceptTerms({ version, surface: "web-settings" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    vi.unstubAllEnvs();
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
