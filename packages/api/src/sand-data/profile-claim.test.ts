import { people, workflowJobs } from "@duna/db";
import { beforeAll, describe, expect, it, vi } from "vitest";

const inserts: { table: unknown; value: Record<string, unknown> }[] = [];
const updates: { table: unknown; value: unknown }[] = [];
const selectResults: unknown[][] = [];

function chain(rows: unknown[]): unknown {
  const target = {
    then: (resolve: (value: unknown) => void) => resolve(rows),
  };
  return new Proxy(target, {
    get: (object, key) => (key === "then" ? object.then : () => chain(rows)),
  });
}

const targets = new Map(
  ["sam-rivera", "sam-rivera-2"].map((handle, index) => [
    handle,
    {
      id: `3000000${index}-0000-4000-8000-000000000001`,
      handle,
      displayName: "Sam Rivera",
      givenName: null,
      familyName: null,
      legalGivenName: null,
      legalMiddleName: null,
      legalFamilyName: null,
      birthDate: null,
      isProfessional: false,
      profileClaimStatus: "unclaimed",
    },
  ]),
);
let lookup = 0;
const order = ["sam-rivera", "sam-rivera-2"];

const database = {
  query: {
    people: { findFirst: vi.fn(async () => targets.get(order[lookup++]!)) },
    workflowJobs: { findFirst: vi.fn(async () => undefined) },
  },
  select: vi.fn(() => chain(selectResults.shift() ?? [])),
  insert: (table: unknown) => ({
    values: (value: Record<string, unknown>) => {
      inserts.push({ table, value });
      return value;
    },
  }),
  update: (table: unknown) => ({
    set: (value: unknown) => ({
      where: () => {
        updates.push({ table, value });
      },
    }),
  }),
  batch: vi.fn(async (ops: unknown[]) => ops),
};

vi.mock("@duna/db", async () => ({
  ...(await vi.importActual<typeof import("@duna/db")>("@duna/db")),
  getDatabase: () => database,
}));
vi.mock("../profile-onboarding", () => ({
  assertProfileSubjectAuthority: vi.fn(async () => ({
    id: "10000000-0000-4000-8000-000000000001",
    displayName: "Sam Rivera",
    legalGivenName: "Samuel",
    legalMiddleName: null,
    legalFamilyName: "Rivera",
    birthDate: "1994-03-02",
  })),
}));

let requestProfileClaim: typeof import("./service").requestProfileClaim;
beforeAll(async () => {
  process.env.DATABASE_URL ??= "postgres://test/test";
  ({ requestProfileClaim } = await import("./service"));
});

describe("requestProfileClaim with several imported profiles", () => {
  it("sends one review for every profile and links nothing", async () => {
    // Each target: its imported source profiles, then its world ranking.
    for (const name of ["sam rivera", "sam rivera"]) {
      selectResults.push(
        [
          {
            normalizedName: name,
            displayName: "Sam Rivera",
            birthDate: null,
            profileUrl: "https://results.example/player/1",
            sourceSlug: "volleyball-life",
            sourceName: "Results",
            isProfessional: false,
          },
        ],
        [],
      );
    }
    const result = await requestProfileClaim({
      actor: {
        personId: "10000000-0000-4000-8000-000000000001",
        displayName: "Sam Rivera",
        roles: ["player"],
        scopes: ["profile:write"],
        ageBand: "adult",
        isDemo: false,
      },
      targetHandle: "sam-rivera",
      additionalTargetHandles: ["sam-rivera-2"],
      idempotencyKey: "40000000-0000-4000-8000-000000000001",
      requestId: "request-1",
      now: new Date("2026-12-07T12:00:00Z"),
    });

    expect(result.targetHandles).toEqual(["sam-rivera", "sam-rivera-2"]);
    const jobs = inserts.filter((insert) => insert.table === workflowJobs);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.value).toMatchObject({
      kind: "sand.profile-claim-review",
      status: "review-required",
      payload: {
        targetHandle: "sam-rivera",
        evidence: {
          nameClose: true,
          verificationTier: "imported-history-manual",
        },
        additionalTargets: [{ handle: "sam-rivera-2" }],
      },
    });
    // The only change to people is marking both profiles as claim-pending.
    expect(updates).toEqual([
      {
        table: people,
        value: expect.objectContaining({ profileClaimStatus: "claim-pending" }),
      },
    ]);
  });
});
