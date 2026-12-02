/**
 * HQ-SPEED: an organisation procedure charges two budgets (the person's and
 * the organisation's), each a write to the primary. They are charged
 * together, and the refusals keep their order: the person's budget, the
 * permission, the organisation's budget.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const limiter = vi.hoisted(() => ({
  keys: [] as string[],
  inFlight: 0,
  mostTogether: 0,
  refuse: new Set<string>(),
}));
vi.mock("./rate-limit", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  consumeRateLimit: async (input: { key: string }) => {
    limiter.keys.push(input.key);
    limiter.inFlight += 1;
    limiter.mostTogether = Math.max(limiter.mostTogether, limiter.inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    limiter.inFlight -= 1;
    const bucket = input.key.split(":")[0]!;
    return {
      allowed: !limiter.refuse.has(bucket),
      remaining: 1,
      retryAfterSeconds: 7,
    };
  },
}));

import { createCallerFactory, organizationProcedure, router } from "./auth";
import { createApiContext, type ApiActor } from "./context";

const person = "51000000-0000-4000-8000-000000000001";
const club = "51000000-0000-4000-8000-000000000002";

function actor(scopes: readonly string[], organizationId?: string): ApiActor {
  return {
    personId: person,
    displayName: "Test person",
    roles: ["player"],
    organizationId,
    scopes: [...scopes],
    ageBand: "adult",
    isDemo: false,
  };
}

const probe = router({
  members: organizationProcedure("members:read").query(
    ({ ctx }) => ctx.organizationId,
  ),
});
const call = (as: ApiActor) =>
  createCallerFactory(probe)(createApiContext({ actor: as })).members();

beforeEach(() => {
  limiter.keys = [];
  limiter.inFlight = 0;
  limiter.mostTogether = 0;
  limiter.refuse.clear();
});

describe("organisation procedure budgets (HQ-SPEED)", () => {
  it("charges the person's and the organisation's budget together", async () => {
    await expect(call(actor(["members:read"], club))).resolves.toBe(club);
    expect(limiter.keys.sort()).toEqual([
      `authenticated:${person}`,
      `organization:${club}`,
    ]);
    expect(limiter.mostTogether).toBe(2);
  });

  it("refuses a missing permission without charging the organisation", async () => {
    await expect(call(actor(["sessions:read"], club))).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Missing required scope: members:read",
    });
    expect(limiter.keys).toEqual([`authenticated:${person}`]);
  });

  it("refuses on the person's budget before the permission", async () => {
    limiter.refuse.add("authenticated");
    await expect(call(actor(["sessions:read"], club))).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: "Rate limit exceeded. Retry in 7 seconds.",
    });
  });

  it("refuses on the organisation's budget", async () => {
    limiter.refuse.add("organization");
    await expect(call(actor(["*"], club))).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
  });

  it("still needs an organisation", async () => {
    await expect(call(actor(["members:read"]))).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "An organization context is required",
    });
  });
});
