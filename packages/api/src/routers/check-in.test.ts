import { demoCheckInCodes, demoCheckInPeople } from "@duna/core/demo/check-in";
import { findPassCode } from "@duna/core";
import type { PersonRole } from "@duna/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../context";
import { createCaller } from "../router";

// operator.checkIn and player.checkIn in demo mode (no database: CI and
// Playwright). The output schemas parse every fixture on the way out, so a
// fixture that drifts from the contract fails here.
describe("check-in (demo mode)", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
  });
  afterEach(() => vi.unstubAllEnvs());

  const now = new Date("2026-12-01T18:00:00.000Z");
  const at = now.toISOString();
  const as = (...roles: PersonRole[]) =>
    createCaller(createApiContext({ actor: createDemoActor(roles), now }))
      .operator.checkIn;
  const owes = demoCheckInPeople.find((person) =>
    person.matches.some((match) => match.owedMinor),
  )!;

  it("every demo person has a code a scanner would type", () => {
    for (const code of [
      ...demoCheckInPeople.map((person) => person.code),
      ...Object.values(demoCheckInCodes),
    ]) {
      expect(findPassCode(`${code}\n`)).toEqual({ format: "pass", code });
    }
  });

  it("resolves every demo person by code and by id", async () => {
    for (const person of demoCheckInPeople) {
      const byCode = await as("owner").resolve({ code: person.code, at });
      expect(byCode.outcome).toBe("matched");
      expect(byCode.person?.displayName).toBe(person.displayName);
      const byId = await as("owner").resolve({ personId: person.id, at });
      expect(byId.matches).toHaveLength(person.matches.length);
    }
    expect(
      (await as("owner").resolve({ code: "not a pass", at })).outcome,
    ).toBe("not-found");
    expect(
      (await as("owner").resolve({ code: demoCheckInCodes.revoked, at }))
        .outcome,
    ).toBe("pass-revoked");
    expect(
      (await as("owner").resolve({ code: demoCheckInCodes.elsewhere, at }))
        .outcome,
    ).toBe("not-at-this-club");
  });

  it("shows the amount owed to the owner and manager only", async () => {
    const payment = async (...roles: PersonRole[]) =>
      (await as(...roles).resolve({ personId: owes.id, at })).matches[0]!;
    expect((await payment("owner")).payment).toEqual({
      amountMinor: 2000,
      currency: "USD",
    });
    expect((await payment("manager")).payment?.amountMinor).toBe(2000);
    for (const role of ["front-desk", "coach"] as const) {
      const match = await payment(role);
      expect(match.payment).toEqual({});
      expect(match.blockers[0]!.code).toBe("payment-owed");
      expect(JSON.stringify(match)).not.toContain("2000");
    }
  });

  it("offers the desk payment only to roles that may take one", async () => {
    const action = async (...roles: PersonRole[]) =>
      (await as(...roles).resolve({ personId: owes.id, at })).matches[0]!
        .blockers[0]!.action?.kind;
    expect(await action("owner")).toBe("take-payment");
    expect(await action("front-desk")).toBe("take-payment");
    expect(await action("manager")).toBeUndefined();
    expect(await action("coach")).toBeUndefined();
  });

  it("refuses a scorekeeper and an accountant", async () => {
    for (const role of ["scorekeeper", "accountant"] as const) {
      await expect(
        as(role).resolve({ personId: owes.id, at }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(as(role).today({ at })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
  });

  it("confirms, refuses a blocked one without a reason, and lets only the desk override", async () => {
    const ready = demoCheckInPeople[0]!;
    const input = (personId: string, target: { kind: string; id: string }) => ({
      personId,
      target: target as never,
      at,
      surface: "desk" as const,
      method: "scanner" as const,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(
      (
        await as("front-desk").confirm(
          input(ready.id, ready.matches[0]!.target),
        )
      ).status,
    ).toBe("checked-in");
    const blocked = input(owes.id, owes.matches[0]!.target);
    expect((await as("front-desk").confirm(blocked)).refusal?.code).toBe(
      "BLOCKED",
    );
    const reason = { override: { reason: "Paying after the game" } };
    expect(
      (await as("coach").confirm({ ...blocked, ...reason })).refusal?.code,
    ).toBe("OVERRIDE_NOT_ALLOWED");
    expect(
      (await as("front-desk").confirm({ ...blocked, ...reason })).status,
    ).toBe("checked-in");
  });

  it("answers today's list, search and settings", async () => {
    const today = await as("front-desk").today({ at });
    expect(today.entries.length).toBeGreaterThan(0);
    expect(
      (await as("front-desk").search({ query: "noa" })).people,
    ).toHaveLength(1);
    await expect(as("coach").search({ query: "noa" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect((await as("coach").settings()).autoConfirm).toBe(false);
    expect(
      (
        await as("front-desk").setSettings({
          autoConfirm: true,
          idempotencyKey: crypto.randomUUID(),
        })
      ).autoConfirm,
    ).toBe(true);
    await expect(
      as("coach").setSettings({
        autoConfirm: true,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("the self seam answers that the club has it off", async () => {
    const self = await createCaller(
      createApiContext({ actor: createDemoActor(["player"]), now }),
    ).player.checkIn.self({
      organizationId: "10000000-0000-4000-8000-000000000001",
      at,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(self.todo[0]?.code).toBe("SELF_CHECK_IN_OFF");
  });
});
