/**
 * The video service connection through its procedures, in demo mode (no
 * database, the fake check, no network): who may do what, what an answer
 * may hold, and that a pasted value never comes back or reaches a log.
 * Every credential here is made up.
 */
import type { PersonRole } from "@duna/core";
import { demoOrganization } from "@duna/core/demo";
import { resetObservability, setLogSink } from "@duna/observability";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, type ApiActor } from "../context";
import { isHiggsfieldConfigured } from "../higgsfield";
import { scopesForRoles } from "../role-scopes";
import { createCaller } from "../router";
import {
  resetDemoPlatformSecrets,
  resolveVideoServiceSettings,
} from "../services/platform-secrets";

const now = new Date("2026-12-01T20:00:00.000Z");
const key = () => crypto.randomUUID();
const reason = "Connecting the video service from Duna Admin.";

const FAKE_TOKEN = "fake-token-NOT-REAL-cccccccccccccccc-4e7a";
const FAKE_WORKSPACE = "fake-workspace-NOT-REAL-88d0";
const fakes = [FAKE_TOKEN, FAKE_WORKSPACE];

/** A new person per test: the change limits are counted per person. */
let personId = crypto.randomUUID();
let lines: string[];
let answers: unknown[];

function actor(roles: PersonRole[]): ApiActor {
  return {
    personId,
    displayName: "Test person",
    roles,
    organizationId: demoOrganization.id,
    scopes: [...scopesForRoles(roles)],
    ageBand: "adult",
    isDemo: true,
  };
}
const api = (roles?: PersonRole[]) =>
  createCaller(
    createApiContext({
      actor: roles ? actor(roles) : undefined,
      now,
      useDemoActor: roles !== undefined,
    }),
  );
const staff = () => api(["super-admin"]).admin.videoService;
/** Keeps every answer so the test can prove none holds a pasted value. */
async function answer<T>(call: Promise<T>): Promise<T> {
  const value = await call;
  answers.push(value);
  return value;
}
const base = () => ({
  reason,
  confirmed: true as const,
  idempotencyKey: key(),
});
const connect = () =>
  answer(
    staff().save({
      ...base(),
      apiToken: FAKE_TOKEN,
      workspaceId: FAKE_WORKSPACE,
    }),
  );

const fetchGuard = vi.fn(() => {
  throw new Error("No test may call the real service.");
});

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
  vi.stubEnv("HIGGSFIELD_API_TOKEN", "");
  vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "");
  vi.stubGlobal("fetch", fetchGuard);
  fetchGuard.mockClear();
  resetDemoPlatformSecrets();
  personId = crypto.randomUUID();
  resetObservability();
  lines = [];
  answers = [];
  setLogSink((_level, line) => lines.push(JSON.stringify(line)));
});

afterEach(() => {
  const written = `${lines.join("\n")}\n${JSON.stringify(answers)}`;
  for (const fake of fakes) expect(written).not.toContain(fake);
  expect(fetchGuard).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetObservability();
});

describe("admin.videoService: who may do what", () => {
  it.each([
    ["a signed-out visitor", undefined, "UNAUTHORIZED"],
    ["a player", ["player"], "FORBIDDEN"],
    ["a coach", ["coach"], "FORBIDDEN"],
    ["a club manager", ["manager"], "FORBIDDEN"],
    ["a club owner", ["owner"], "FORBIDDEN"],
  ] as const)("refuses %s on every procedure", async (_who, roles, code) => {
    await connect();
    const service = api(roles ? [...roles] : undefined).admin.videoService;
    for (const call of [
      () => service.status(),
      () => service.detail(),
      () =>
        service.save({
          ...base(),
          apiToken: FAKE_TOKEN,
          workspaceId: FAKE_WORKSPACE,
        }),
      () => service.test({}),
      () => service.disconnect(base()),
    ]) {
      await expect(call()).rejects.toMatchObject({ code });
    }
    expect((await staff().detail()).source).toBe("saved");
  });

  it("tells a platform admin who is not a Super Admin whether it is connected, and nothing else", async () => {
    const admin = api(["admin"]).admin.videoService;
    expect(await answer(admin.status())).toEqual({ connected: false });
    await connect();
    expect(await answer(admin.status())).toEqual({ connected: true });
    for (const call of [
      () => admin.detail(),
      () =>
        admin.save({
          ...base(),
          apiToken: FAKE_TOKEN,
          workspaceId: FAKE_WORKSPACE,
        }),
      () => admin.test({}),
      () => admin.disconnect(base()),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect((await staff().detail()).source).toBe("saved");
  });
});

describe("admin.videoService: save, test, disconnect", () => {
  it("saves, shows only the endings, tests with the fake and disconnects", async () => {
    expect(await answer(staff().detail())).toMatchObject({
      connected: false,
      source: null,
      saving: { available: true },
      apiToken: { saved: false, endingIn: null },
      model: "seedance1_5",
    });
    // Test before saving: the pasted values, nothing kept.
    expect(
      await answer(
        staff().test({ apiToken: FAKE_TOKEN, workspaceId: FAKE_WORKSPACE }),
      ),
    ).toEqual({ outcome: "accepted", tested: "pasted" });
    expect((await staff().detail()).connected).toBe(false);

    expect(await connect()).toEqual({ changed: ["apiToken", "workspaceId"] });
    const detail = await answer(staff().detail());
    expect(detail).toMatchObject({
      connected: true,
      source: "saved",
      changedByName: "Test person",
      connectedSince: now.toISOString(),
      lastVerifiedAt: null,
      apiToken: { saved: true, endingIn: "4e7a" },
      workspaceId: { saved: true, endingIn: "88d0" },
      savedModel: null,
    });
    // The answer has no field a credential could travel in.
    expect(Object.keys(detail).sort()).toEqual(
      [
        "apiToken",
        "changedAt",
        "changedByName",
        "connected",
        "connectedSince",
        "lastVerifiedAt",
        "model",
        "problem",
        "savedModel",
        "saving",
        "serverSettingPresent",
        "source",
        "workspaceId",
      ].sort(),
    );

    expect(await answer(staff().test({}))).toEqual({
      outcome: "accepted",
      tested: "saved",
    });
    expect((await staff().detail()).lastVerifiedAt).toBe(now.toISOString());

    expect(
      await answer(staff().save({ ...base(), model: "seedance_2_0" })),
    ).toEqual({ changed: ["model"] });
    expect(await staff().detail()).toMatchObject({
      savedModel: "seedance_2_0",
      model: "seedance_2_0",
    });

    expect(await answer(staff().disconnect(base()))).toEqual({
      removed: ["apiToken", "workspaceId", "model"],
      fallsBackToServerSetting: false,
    });
    expect(await staff().detail()).toMatchObject({
      connected: false,
      source: null,
      apiToken: { saved: false },
    });
    expect(await answer(staff().test({}))).toEqual({
      outcome: "nothing-to-test",
      tested: null,
    });
  });

  it("says a refusal and a silence apart (the fake's two other answers)", async () => {
    expect(
      await staff().test({
        apiToken: "fake-rejected-NOT-REAL-000000",
        workspaceId: FAKE_WORKSPACE,
      }),
    ).toEqual({ outcome: "rejected", tested: "pasted" });
    expect(
      await staff().test({
        apiToken: "fake-unreachable-NOT-REAL-000",
        workspaceId: FAKE_WORKSPACE,
      }),
    ).toEqual({ outcome: "unreachable", tested: "pasted" });
  });

  it("falls back to the server settings on disconnect, and says so", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "fake-server-setting-token-NOT-REAL");
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "fake-server-workspace");
    expect(await staff().detail()).toMatchObject({
      connected: true,
      source: "server-setting",
      serverSettingPresent: true,
      apiToken: { saved: false, endingIn: null },
    });
    await connect();
    expect((await staff().detail()).source).toBe("saved");
    expect(await staff().disconnect(base())).toMatchObject({
      fallsBackToServerSetting: true,
    });
    expect(await staff().detail()).toMatchObject({
      connected: true,
      source: "server-setting",
    });
    const detail = JSON.stringify(await staff().detail());
    expect(detail).not.toContain("fake-server-setting-token-NOT-REAL");
    expect(detail).not.toContain("fake-server-workspace");
  });

  it("needs a confirmation and a reason, both values to connect, and well-formed values", async () => {
    const input = {
      ...base(),
      apiToken: FAKE_TOKEN,
      workspaceId: FAKE_WORKSPACE,
    };
    await expect(
      staff().save({ ...input, confirmed: false as unknown as true }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      staff().save({ ...input, reason: "because" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      staff().save({ ...base(), apiToken: FAKE_TOKEN }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(staff().save(base())).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      staff().disconnect({ ...base(), reason: "no" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // A refused value is never quoted back.
    for (const apiToken of [
      "fake token NOT REAL with spaces 00000",
      `fake-token-NOT-REAL-${"x".repeat(700)}`,
    ]) {
      const refusal = await staff()
        .save({ ...input, apiToken, idempotencyKey: key() })
        .catch((error: Error) => error);
      expect(refusal).toMatchObject({ code: "BAD_REQUEST" });
      expect(JSON.stringify(refusal)).not.toContain(apiToken.slice(0, 24));
      expect(String((refusal as Error).message)).not.toContain(
        apiToken.slice(0, 24),
      );
    }
    expect((await staff().detail()).connected).toBe(false);
  });

  it("applies one save once, however often the same request arrives", async () => {
    const input = {
      ...base(),
      apiToken: FAKE_TOKEN,
      workspaceId: FAKE_WORKSPACE,
    };
    const first = await answer(staff().save(input));
    expect(first).toEqual({ changed: ["apiToken", "workspaceId"] });
    expect(await answer(staff().save(input))).toEqual(first);
    // A new request with the same values finds nothing to change.
    expect(
      await answer(staff().save({ ...input, idempotencyKey: key() })),
    ).toEqual({ changed: [] });
  });

  it("limits how often the service can be tested", async () => {
    let refused = 0;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await staff()
        .test({})
        .catch((error: { code?: string }) => {
          expect(error.code).toBe("TOO_MANY_REQUESTS");
          refused += 1;
        });
    }
    expect(refused).toBeGreaterThanOrEqual(5);
  });
});

describe("demo mode and the rest of Duna", () => {
  it("never uses values saved on the demo page for a real call", async () => {
    await connect();
    expect((await staff().detail()).connected).toBe(true);
    expect(await resolveVideoServiceSettings()).toBeUndefined();
    expect(await isHiggsfieldConfigured()).toBe(false);
  });
});
