/**
 * The platform secrets store against a real schema (every migration applied
 * to an in-memory Postgres): what is written, what is never written, the
 * audit rows, rotation, failing closed, and the order the video service's
 * settings resolve in. Every credential and key here is made up.
 */
import { randomBytes } from "node:crypto";
import {
  afterAll,
  afterEach,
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
  // A replica that must never be asked for a secret.
  getReadOnlyDatabase: () => {
    throw new Error("Platform secrets are read from the primary only.");
  },
  isDatabaseConfigured: () => true,
}));

import { resetObservability, setLogSink } from "@duna/observability";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import { isHiggsfieldConfigured } from "../../higgsfield";
import { isCardBackgroundServiceConfigured } from "../brand/video-provider";
import {
  clearPlatformSecretCache,
  describeVideoService,
  PLATFORM_SECRET_CACHE_MS,
  readPlatformIntegration,
  removePlatformIntegration,
  resolveVideoServiceSettings,
  savePlatformSecrets,
  testVideoServiceConnection,
  videoServiceModel,
  type PlatformSecretWriter,
  type VideoServiceChecker,
} from "./index";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const staff = "13000000-0000-4000-8000-0000000000b1";
const now = new Date("2026-12-01T18:00:00.000Z");
const reason = "Moving the video service off the server settings.";

const FAKE_TOKEN = "fake-token-NOT-REAL-aaaaaaaaaaaaaaaa-9f3c";
const FAKE_WORKSPACE = "fake-workspace-NOT-REAL-7b21";
const FAKE_TOKEN_2 = "fake-token-NOT-REAL-bbbbbbbbbbbbbbbb-51de";
const ENV_TOKEN = "fake-server-setting-token-NOT-REAL-0001";
const ENV_WORKSPACE = "fake-server-setting-workspace-0001";
const fakes = [FAKE_TOKEN, FAKE_WORKSPACE, FAKE_TOKEN_2];

const key = () => randomBytes(32).toString("base64");
const KEY_1 = key();
const KEY_2 = key();

const writer = (): PlatformSecretWriter => ({
  personId: staff,
  displayName: "Dana Staff",
  requestId: crypto.randomUUID(),
  ipAddress: "198.51.100.7",
  now,
});

const connect = () =>
  savePlatformSecrets(writer(), {
    integration: "videoService",
    values: {
      "videoService.apiToken": FAKE_TOKEN,
      "videoService.workspaceId": FAKE_WORKSPACE,
    },
    reason,
  });

/** Every stored byte of every table a secret could leak into. */
async function everythingStored(): Promise<string> {
  const tables = ["platform_secrets", "audit_log", "idempotency_records"];
  const dumps = await Promise.all(
    tables.map((table) => pg.query(`select * from ${table}`)),
  );
  return JSON.stringify(dumps.map((dump) => dump.rows));
}

function expectNoFake(text: string) {
  for (const fake of fakes) {
    expect(text).not.toContain(fake);
    expect(text).not.toContain(Buffer.from(fake).toString("base64"));
  }
}

let lines: string[];

beforeAll(async () => {
  vi.stubEnv("DUNA_DATA_SOURCE", "");
  await applyAllMigrations(pg);
  await pg.exec(
    `INSERT INTO people (id, display_name, handle, profile_claim_status) VALUES ('${staff}', 'Dana Staff', 'dana-staff-vault', 'claimed')`,
  );
}, 120_000);

beforeEach(async () => {
  await pg.exec(
    `delete from audit_log where entity_type = 'platform_secret'; delete from platform_secrets;`,
  );
  clearPlatformSecretCache();
  vi.stubEnv("PLATFORM_SECRETS_KEY", KEY_1);
  vi.stubEnv("PLATFORM_SECRETS_KEY_ID", "");
  vi.stubEnv("PLATFORM_SECRETS_OLD_KEYS", "");
  vi.stubEnv("HIGGSFIELD_API_TOKEN", "");
  vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "");
  vi.stubEnv("HIGGSFIELD_CARD_VIDEO_MODEL", "");
  resetObservability();
  lines = [];
  setLogSink((_level, line) => lines.push(JSON.stringify(line)));
});

afterEach(() => {
  expectNoFake(lines.join("\n"));
  resetObservability();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await pg.close();
});

describe("the platform secrets store on the database", () => {
  it("saves sealed values that read back, and stores no plaintext anywhere", async () => {
    expect(await connect()).toEqual({
      changed: ["videoService.apiToken", "videoService.workspaceId"],
    });
    expect(await readPlatformIntegration("videoService")).toEqual({
      state: "saved",
      values: {
        "videoService.apiToken": FAKE_TOKEN,
        "videoService.workspaceId": FAKE_WORKSPACE,
      },
    });
    const rows = await pg.query<{
      name: string;
      key_id: string;
      hint: string | null;
      version: number;
      nonce: string;
      set_by_person_id: string;
    }>(`select * from platform_secrets order by name`);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.map((row) => row.name)).toEqual([
      "videoService.apiToken",
      "videoService.workspaceId",
    ]);
    expect(rows.rows.every((row) => row.key_id === "k1")).toBe(true);
    expect(rows.rows.every((row) => row.version === 1)).toBe(true);
    expect(rows.rows.every((row) => row.set_by_person_id === staff)).toBe(true);
    expect(rows.rows[0]!.nonce).not.toBe(rows.rows[1]!.nonce);
    // Only the last four characters are kept in the clear.
    expect(rows.rows.map((row) => row.hint)).toEqual(["9f3c", "7b21"]);
    expectNoFake(await everythingStored());
  });

  it("audits who, when, which value and why, never the value", async () => {
    await connect();
    const audits = await pg.query<Record<string, unknown>>(
      `select * from audit_log where entity_type = 'platform_secret' order by entity_id`,
    );
    expect(
      audits.rows.map((row) => ({
        action: row.action,
        entity: row.entity_id,
        actor: row.actor_person_id,
        reason: row.reason,
        before: row.before_hash,
      })),
    ).toEqual([
      {
        action: "platform_secret.saved",
        entity: "videoService.apiToken",
        actor: staff,
        reason,
        before: null,
      },
      {
        action: "platform_secret.saved",
        entity: "videoService.workspaceId",
        actor: staff,
        reason,
        before: null,
      },
    ]);
    expect(new Date(String(audits.rows[0]!.created_at)).toISOString()).toBe(
      now.toISOString(),
    );
    expectNoFake(JSON.stringify(audits.rows));
  });

  it("replaces one value, logs only real changes, and can clear the optional model", async () => {
    await connect();
    // The same values again: nothing written, nothing logged.
    expect(await connect()).toEqual({ changed: [] });
    expect(
      await savePlatformSecrets(writer(), {
        integration: "videoService",
        values: {
          "videoService.apiToken": FAKE_TOKEN_2,
          "videoService.model": "seedance_2_0",
        },
        reason,
      }),
    ).toEqual({ changed: ["videoService.apiToken", "videoService.model"] });
    expect(await resolveVideoServiceSettings()).toMatchObject({
      token: FAKE_TOKEN_2,
      workspaceId: FAKE_WORKSPACE,
      model: "seedance_2_0",
      source: "saved",
    });
    expect(await videoServiceModel()).toBe("seedance_2_0");
    expect(
      await savePlatformSecrets(writer(), {
        integration: "videoService",
        values: { "videoService.model": null },
        reason,
      }),
    ).toEqual({ changed: ["videoService.model"] });
    expect(await videoServiceModel()).toBe("seedance1_5");
    const actions = await pg.query<{ action: string; entity_id: string }>(
      `select action, entity_id from audit_log where entity_type = 'platform_secret' order by created_at, action, entity_id`,
    );
    expect(
      actions.rows.map((row) => `${row.action} ${row.entity_id}`).sort(),
    ).toEqual(
      [
        "platform_secret.saved videoService.apiToken",
        "platform_secret.saved videoService.workspaceId",
        "platform_secret.replaced videoService.apiToken",
        "platform_secret.saved videoService.model",
        "platform_secret.removed videoService.model",
      ].sort(),
    );
    const token = await pg.query<{ version: number; hint: string }>(
      `select version, hint from platform_secrets where name = 'videoService.apiToken'`,
    );
    expect(token.rows[0]).toEqual({ version: 2, hint: "51de" });
    expectNoFake(await everythingStored());
  });

  it("refuses a half connection, an unknown shape and a missing key, without echoing a value", async () => {
    await expect(
      savePlatformSecrets(writer(), {
        integration: "videoService",
        values: { "videoService.apiToken": FAKE_TOKEN },
        reason,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const spaced = "fake token NOT REAL with spaces 0000";
    const refusal = await savePlatformSecrets(writer(), {
      integration: "videoService",
      values: {
        "videoService.apiToken": spaced,
        "videoService.workspaceId": FAKE_WORKSPACE,
      },
      reason,
    }).catch((error: Error) => error);
    expect(refusal).toMatchObject({ code: "BAD_REQUEST" });
    expect(String((refusal as Error).message)).not.toContain(spaced);
    await expect(
      savePlatformSecrets(writer(), {
        integration: "videoService",
        values: { "videoService.apiToken": null },
        reason,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    vi.stubEnv("PLATFORM_SECRETS_KEY", "");
    await expect(connect()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    expect((await pg.query(`select 1 from platform_secrets`)).rows).toEqual([]);
    expect((await describeVideoService()).saving).toEqual({
      available: false,
      reason: "key-not-configured",
      setting: "PLATFORM_SECRETS_KEY",
    });
  });

  it("the database refuses a row that is not sealed or not a registered-looking name", async () => {
    await expect(
      pg.exec(
        `insert into platform_secrets (name, ciphertext, nonce, auth_tag, key_id) values ('videoService.apiToken', '', 'short', 'short', 'k1')`,
      ),
    ).rejects.toThrow();
    await expect(
      pg.exec(
        `insert into platform_secrets (name, ciphertext, nonce, auth_tag, key_id) values ('Not A Name', 'eA==', 'AAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAAAA', 'k1')`,
      ),
    ).rejects.toThrow();
  });
});

describe("resolution order for the video service", () => {
  it("is not connected with nothing saved and no server settings", async () => {
    expect(await resolveVideoServiceSettings()).toBeUndefined();
    expect(await isHiggsfieldConfigured()).toBe(false);
    expect(await isCardBackgroundServiceConfigured()).toBe(false);
    expect(await describeVideoService()).toMatchObject({
      connected: false,
      source: null,
      serverSettingPresent: false,
      saving: { available: true },
    });
  });

  it("uses the server settings when nothing is saved, even without a key", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", ENV_TOKEN);
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", ENV_WORKSPACE);
    vi.stubEnv("HIGGSFIELD_CARD_VIDEO_MODEL", "seedance_9");
    vi.stubEnv("PLATFORM_SECRETS_KEY", "");
    expect(await resolveVideoServiceSettings()).toEqual({
      apiUrl: "https://fnf-api-gw.higgsfield.ai/fnf",
      token: ENV_TOKEN,
      workspaceId: ENV_WORKSPACE,
      model: "seedance_9",
      source: "server-setting",
    });
    expect(await isHiggsfieldConfigured()).toBe(true);
    expect(await isCardBackgroundServiceConfigured()).toBe(true);
    const detail = await describeVideoService();
    expect(detail).toMatchObject({
      connected: true,
      source: "server-setting",
      serverSettingPresent: true,
      connectedSince: null,
      apiToken: { saved: false, endingIn: null },
    });
    // The page never learns a server setting's value, not even its ending.
    expect(JSON.stringify(detail)).not.toContain(ENV_TOKEN.slice(-4));
  });

  it("prefers what was saved, and falls back to the server settings on disconnect", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", ENV_TOKEN);
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", ENV_WORKSPACE);
    await connect();
    expect(await resolveVideoServiceSettings()).toMatchObject({
      token: FAKE_TOKEN,
      workspaceId: FAKE_WORKSPACE,
      source: "saved",
    });
    const detail = await describeVideoService();
    expect(detail).toMatchObject({
      connected: true,
      source: "saved",
      connectedSince: now.toISOString(),
      changedByName: "Dana Staff",
      changedAt: now.toISOString(),
      lastVerifiedAt: null,
      apiToken: { saved: true, endingIn: "9f3c" },
      workspaceId: { saved: true, endingIn: "7b21" },
    });
    expectNoFake(JSON.stringify(detail));

    expect(
      await removePlatformIntegration(writer(), {
        integration: "videoService",
        reason,
      }),
    ).toEqual({
      removed: expect.arrayContaining([
        "videoService.apiToken",
        "videoService.workspaceId",
      ]),
    });
    expect((await pg.query(`select 1 from platform_secrets`)).rows).toEqual([]);
    expect(await resolveVideoServiceSettings()).toMatchObject({
      token: ENV_TOKEN,
      source: "server-setting",
    });
    const removals = await pg.query<{ entity_id: string; reason: string }>(
      `select entity_id, reason from audit_log where action = 'platform_secret.removed' order by entity_id`,
    );
    expect(removals.rows).toEqual([
      { entity_id: "videoService.apiToken", reason },
      { entity_id: "videoService.workspaceId", reason },
    ]);
    // Disconnecting again changes and logs nothing.
    expect(
      await removePlatformIntegration(writer(), {
        integration: "videoService",
        reason,
      }),
    ).toEqual({ removed: [] });
    // Without server settings, disconnecting means not connected.
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "");
    expect(await resolveVideoServiceSettings()).toBeUndefined();
  });

  it("fails closed: unreadable saved values are not replaced by the server settings", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", ENV_TOKEN);
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", ENV_WORKSPACE);
    await connect();

    // The wrong key.
    vi.stubEnv("PLATFORM_SECRETS_KEY", KEY_2);
    clearPlatformSecretCache();
    expect(await readPlatformIntegration("videoService")).toEqual({
      state: "unreadable",
      reason: "tampered",
    });
    expect(await resolveVideoServiceSettings()).toBeUndefined();
    expect(await isHiggsfieldConfigured()).toBe(false);
    expect(await isCardBackgroundServiceConfigured()).toBe(false);
    expect(await describeVideoService()).toMatchObject({
      connected: false,
      source: null,
      problem: "tampered",
      serverSettingPresent: true,
    });
    expect(lines.join("\n")).toContain("platform_secrets.unreadable");

    // No key at all.
    vi.stubEnv("PLATFORM_SECRETS_KEY", "");
    clearPlatformSecretCache();
    expect(await readPlatformIntegration("videoService")).toEqual({
      state: "unreadable",
      reason: "key-not-configured",
    });
    expect(await resolveVideoServiceSettings()).toBeUndefined();

    // The right key, a changed row.
    vi.stubEnv("PLATFORM_SECRETS_KEY", KEY_1);
    clearPlatformSecretCache();
    expect(await resolveVideoServiceSettings()).toMatchObject({
      source: "saved",
    });
    await pg.exec(
      `update platform_secrets set ciphertext = (select ciphertext from platform_secrets where name = 'videoService.workspaceId') where name = 'videoService.apiToken'`,
    );
    clearPlatformSecretCache();
    expect(await readPlatformIntegration("videoService")).toEqual({
      state: "unreadable",
      reason: "tampered",
    });
    expect(await resolveVideoServiceSettings()).toBeUndefined();

    // One of the two required rows gone.
    await pg.exec(
      `delete from platform_secrets where name = 'videoService.apiToken'`,
    );
    clearPlatformSecretCache();
    expect(await readPlatformIntegration("videoService")).toEqual({
      state: "unreadable",
      reason: "incomplete",
    });
    expect(await resolveVideoServiceSettings()).toBeUndefined();
  });

  it("fails closed when the database does not answer", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", ENV_TOKEN);
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", ENV_WORKSPACE);
    const real = state.db;
    state.db = {
      select: () => {
        throw new Error("connection refused");
      },
    };
    try {
      expect(await readPlatformIntegration("videoService")).toEqual({
        state: "unreadable",
        reason: "database",
      });
      expect(await resolveVideoServiceSettings()).toBeUndefined();
    } finally {
      state.db = real;
    }
  });

  it("rotates the key by id: old rows read, a replace re-seals, the old key can go", async () => {
    await connect();
    vi.stubEnv("PLATFORM_SECRETS_KEY", KEY_2);
    vi.stubEnv("PLATFORM_SECRETS_KEY_ID", "k2");
    vi.stubEnv("PLATFORM_SECRETS_OLD_KEYS", `k1:${KEY_1}`);
    clearPlatformSecretCache();
    expect(await resolveVideoServiceSettings()).toMatchObject({
      token: FAKE_TOKEN,
      source: "saved",
    });
    await savePlatformSecrets(writer(), {
      integration: "videoService",
      values: {
        "videoService.apiToken": FAKE_TOKEN_2,
        "videoService.workspaceId": "fake-workspace-NOT-REAL-0002",
      },
      reason,
    });
    const ids = await pg.query<{ key_id: string }>(
      `select key_id from platform_secrets`,
    );
    expect(ids.rows.every((row) => row.key_id === "k2")).toBe(true);
    vi.stubEnv("PLATFORM_SECRETS_OLD_KEYS", "");
    clearPlatformSecretCache();
    expect(await resolveVideoServiceSettings()).toMatchObject({
      token: FAKE_TOKEN_2,
      source: "saved",
    });
  });

  it("keeps opened values in memory for thirty seconds and no longer", async () => {
    await connect();
    const start = Date.now();
    expect(
      (await readPlatformIntegration("videoService", { now: start })).state,
    ).toBe("saved");
    // Changed behind the store's back: the cache answers until it expires.
    await pg.exec(`delete from platform_secrets`);
    expect(
      (
        await readPlatformIntegration("videoService", {
          now: start + PLATFORM_SECRET_CACHE_MS - 1,
        })
      ).state,
    ).toBe("saved");
    expect(
      (
        await readPlatformIntegration("videoService", {
          now: start + PLATFORM_SECRET_CACHE_MS + 1,
        })
      ).state,
    ).toBe("none");
    expect(PLATFORM_SECRET_CACHE_MS).toBe(30_000);
    // A change through the store drops the cache at once.
    await connect();
    expect((await readPlatformIntegration("videoService")).state).toBe("saved");
    await removePlatformIntegration(writer(), {
      integration: "videoService",
      reason,
    });
    expect((await readPlatformIntegration("videoService")).state).toBe("none");
  });
});

describe("testing the connection (the fake at the seam, no network)", () => {
  const fetchGuard = vi.fn(() => {
    throw new Error("No test may call the real service.");
  });
  beforeEach(() => {
    fetchGuard.mockClear();
    vi.stubGlobal("fetch", fetchGuard);
  });
  afterEach(() => {
    expect(fetchGuard).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("tries pasted values without saving them or recording a check", async () => {
    const seen: unknown[] = [];
    const checker: VideoServiceChecker = async (credentials) => {
      seen.push(credentials);
      return "accepted";
    };
    expect(
      await testVideoServiceConnection({
        pasted: { apiToken: FAKE_TOKEN, workspaceId: FAKE_WORKSPACE },
        checker,
        now,
      }),
    ).toEqual({ outcome: "accepted", tested: "pasted" });
    expect(seen).toEqual([
      {
        apiUrl: "https://fnf-api-gw.higgsfield.ai/fnf",
        token: FAKE_TOKEN,
        workspaceId: FAKE_WORKSPACE,
      },
    ]);
    expect((await pg.query(`select 1 from platform_secrets`)).rows).toEqual([]);
  });

  it("records a pass on the saved values as the last successful check, and nothing else", async () => {
    await connect();
    expect(
      await testVideoServiceConnection({
        checker: async () => "rejected",
        now,
      }),
    ).toEqual({ outcome: "rejected", tested: "saved" });
    expect((await describeVideoService()).lastVerifiedAt).toBeNull();
    expect(
      await testVideoServiceConnection({
        checker: async () => {
          throw new Error(`boom ${FAKE_TOKEN}`);
        },
        now,
      }),
    ).toEqual({ outcome: "unreachable", tested: "saved" });
    expect((await describeVideoService()).lastVerifiedAt).toBeNull();
    const later = new Date("2026-12-01T19:30:00.000Z");
    expect(
      await testVideoServiceConnection({
        checker: async ({ token }) =>
          token === FAKE_TOKEN ? "accepted" : "rejected",
        now: later,
      }),
    ).toEqual({ outcome: "accepted", tested: "saved" });
    expect((await describeVideoService()).lastVerifiedAt).toBe(
      later.toISOString(),
    );
    // Replacing a value forgets the check made with the old one.
    await savePlatformSecrets(writer(), {
      integration: "videoService",
      values: { "videoService.apiToken": FAKE_TOKEN_2 },
      reason,
    });
    expect((await describeVideoService()).lastVerifiedAt).toBeNull();
  });

  it("says so when there is nothing to test", async () => {
    const checker = vi.fn<VideoServiceChecker>(async () => "accepted");
    expect(await testVideoServiceConnection({ checker, now })).toEqual({
      outcome: "nothing-to-test",
      tested: null,
    });
    expect(
      await testVideoServiceConnection({
        pasted: { apiToken: FAKE_TOKEN },
        checker,
        now,
      }),
    ).toEqual({ outcome: "nothing-to-test", tested: null });
    expect(checker).not.toHaveBeenCalled();
  });
});
