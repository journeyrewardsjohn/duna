import { people } from "@duna/db";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const wheres: SQL[] = [];
const selectResults: unknown[][] = [];
const writes: { table: unknown; value: unknown }[] = [];

function chain(rows: unknown[]): unknown {
  const target = {
    then: (resolve: (value: unknown) => void) => resolve(rows),
  };
  return new Proxy(target, {
    get: (object, key) => {
      if (key === "then") return object.then;
      if (key === "where")
        return (condition: SQL) => {
          wheres.push(condition);
          return chain(rows);
        };
      return () => chain(rows);
    },
  });
}

const database = {
  select: vi.fn(() => chain(selectResults.shift() ?? [])),
  update: (table: unknown) => ({
    set: (value: unknown) => ({
      where: () => {
        writes.push({ table, value });
      },
    }),
  }),
};

vi.mock("@duna/db", async () => ({
  ...(await vi.importActual<typeof import("@duna/db")>("@duna/db")),
  getDatabase: () => database,
  getReadOnlyDatabase: () => database,
}));

const subject = {
  id: "10000000-0000-4000-8000-000000000001",
  displayName: "Sam Rivera",
  givenName: "Sam",
  familyName: "Rivera",
  legalGivenName: "Samuel",
  legalFamilyName: "Rivera",
  isMinor: false,
  birthDate: "1994-03-02",
  homeMarket: "San Diego",
};
vi.mock("../../profile-onboarding", () => ({
  assertProfileSubjectAuthority: vi.fn(async () => subject),
}));
const requestProfileClaim = vi.fn(async (input: { targetHandle: string }) => ({
  jobId: "20000000-0000-4000-8000-000000000001",
  status: "review-required" as const,
  targetPersonId: "30000000-0000-4000-8000-000000000001",
  targetHandle: input.targetHandle,
  targetHandles: [input.targetHandle],
}));
vi.mock("../../sand-data/service", () => ({ requestProfileClaim }));
vi.mock("../../identity", () => ({ recordOwnBirthDate: vi.fn() }));

const {
  claimPlayingHistory,
  displayEventName,
  findPlayingHistory,
  playingHistorySnapshot,
} = await import("./playing-history");

const actor = {
  personId: subject.id,
  displayName: "Sam Rivera",
  roles: ["player" as const],
  scopes: ["profile:write"],
  ageBand: "adult" as const,
  isDemo: false,
};
const now = new Date("2026-12-07T12:00:00Z");

beforeEach(() => {
  wheres.length = 0;
  selectResults.length = 0;
  writes.length = 0;
  requestProfileClaim.mockClear();
});

describe("findPlayingHistory", () => {
  it("searches only unclaimed, adult, non-demo imported profiles", async () => {
    // Open claims of this player, then the name search (no rows).
    selectResults.push([], []);
    const { candidates } = await findPlayingHistory({ actor, now });
    expect(candidates).toEqual([]);
    const query = new PgDialect().sqlToQuery(wheres[1]!);
    const search = query.sql;
    expect(search).toContain(`"people"."profile_claim_status" = $`);
    expect(query.params).toContain("unclaimed");
    expect(query.params).not.toContain("claimed");
    expect(search).toContain(`"people"."demo_organization_id" is null`);
    expect(search).toContain(`"people"."is_minor" = $`);
    expect(search).toContain(`"external_player_profiles"."birth_date" <=`);
  });

  it("a claimProfile link always shows that claimable profile first", async () => {
    const personId = "30000000-0000-4000-8000-000000000009";
    // Open claims, the name search (no match), the linked profile, then
    // its rating and its results (none: kept anyway).
    selectResults.push(
      [],
      [],
      [
        {
          personId,
          handle: "s-rivera-pro",
          displayName: "S. Rivera",
          avatarUrl: null,
          claimStatus: "unclaimed",
          externalName: null,
          externalAvatar: null,
          hometown: null,
          countryCode: null,
          college: null,
          sourceSlug: null,
        },
      ],
      [],
      [],
    );
    const { candidates } = await findPlayingHistory({
      actor,
      handle: "s-rivera-pro",
      now,
    });
    expect(candidates.map((candidate) => candidate.handle)).toEqual([
      "s-rivera-pro",
    ]);
    // The linked profile passes the same claimable rules as the search.
    const query = new PgDialect().sqlToQuery(wheres[2]!);
    expect(query.sql).toContain(`"people"."handle" = $`);
    expect(query.sql).toContain(`"people"."demo_organization_id" is null`);
    expect(query.sql).toContain(`"people"."is_minor" = $`);
    expect(query.params).toContain("unclaimed");
  });

  it("builds a snapshot without naming where the results came from", async () => {
    const personId = "30000000-0000-4000-8000-000000000001";
    const row = (round: string, won: boolean, fingerprint: string) => ({
      personId,
      sourceId: "s1",
      externalEventId: "2019:open",
      title: "BVBInfo event",
      roundLabel: round,
      playedAt: new Date("2019-07-14T12:00:00Z"),
      crossSourceFingerprint: fingerprint,
      winnerSide: won ? "A" : "B",
      participants: [
        { name: "Sam Rivera", side: "A" as const, personId },
        { name: "Jo Park", side: "A" as const },
        { name: "X", side: "B" as const },
        { name: "Y", side: "B" as const },
      ],
    });
    const snapshot = playingHistorySnapshot(personId, [
      row("Semifinals", true, "a"),
      row("Finals", false, "b"),
      row("Finals", false, "b"),
    ]);
    expect(snapshot).toMatchObject({
      events: 1,
      matches: 2,
      wins: 1,
      firstYear: 2019,
      bestFinish: { place: 2, label: "2nd", event: "Tournament" },
      partners: [{ name: "Jo Park", events: 1 }],
    });
    expect(displayEventName("volleyball life open")).toBe("Tournament");
  });
});

describe("claimPlayingHistory", () => {
  it("“That’s me” only starts a reviewed claim", async () => {
    await claimPlayingHistory({
      actor,
      targetHandles: ["sam-rivera"],
      idempotencyKey: "40000000-0000-4000-8000-000000000001",
      requestId: "request-1",
      now,
    });
    expect(requestProfileClaim).toHaveBeenCalledOnce();
    expect(requestProfileClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        targetHandle: "sam-rivera",
        additionalTargetHandles: [],
      }),
    );
    // Nothing on the player or the claimed profile was written here.
    expect(writes).toEqual([]);
  });

  it("several picks of the same player travel as one claim", async () => {
    await claimPlayingHistory({
      actor,
      targetHandles: ["sam-rivera", "sam-rivera-2", "sam-rivera"],
      legalGivenName: "Sam",
      idempotencyKey: "40000000-0000-4000-8000-000000000002",
      requestId: "request-2",
      now,
    });
    expect(requestProfileClaim).toHaveBeenCalledOnce();
    expect(requestProfileClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        targetHandle: "sam-rivera",
        additionalTargetHandles: ["sam-rivera-2"],
      }),
    );
    // The only write is the claimant's own legal name.
    expect(writes).toEqual([
      {
        table: people,
        value: { legalGivenName: "Sam", updatedAt: now },
      },
    ]);
  });
});
