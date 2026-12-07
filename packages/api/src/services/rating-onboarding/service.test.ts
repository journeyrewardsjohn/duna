import { people, workflowJobs } from "@duna/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { op: string; table: unknown; value: unknown }[] = [];
const selectResults: unknown[][] = [];

function chain(rows: unknown[]): unknown {
  const target = {
    then: (resolve: (value: unknown) => void) => resolve(rows),
  };
  return new Proxy(target, {
    get: (object, key) => (key === "then" ? object.then : () => chain(rows)),
  });
}

const database = {
  query: { guardianships: { findFirst: vi.fn(async () => undefined) } },
  select: vi.fn(() => chain(selectResults.shift() ?? [])),
  update: (table: unknown) => ({
    set: (value: unknown) => ({
      where: () => {
        const op = { op: "update", table, value };
        calls.push(op);
        return op;
      },
    }),
  }),
  insert: (table: unknown) => ({
    values: (value: unknown) => {
      const op = { op: "insert", table, value };
      calls.push(op);
      return op;
    },
  }),
  batch: vi.fn(async (ops: unknown[]) => ops),
};

vi.mock("@duna/db", async () => ({
  ...(await vi.importActual<typeof import("@duna/db")>("@duna/db")),
  getDatabase: () => database,
}));

const subject = {
  id: "10000000-0000-4000-8000-000000000001",
  displayName: "Kerri Walsh",
  givenName: "Kerri",
  familyName: "Walsh",
  legalGivenName: null,
  legalFamilyName: null,
  isMinor: false,
  birthDate: "1978-08-15",
  playingExperience: "not-set",
  yearsPlaying: null,
  playedIndoorPrior: null,
  collegeId: null,
  collegeName: null,
  proTours: [],
  instagramHandle: null,
  experienceSummary: null,
  profileOnboardingStatus: "not-started",
};
vi.mock("../../profile-onboarding", () => ({
  assertProfileSubjectAuthority: vi.fn(async () => subject),
}));
const requestProfileClaim = vi.fn(async () => ({
  jobId: "20000000-0000-4000-8000-000000000001",
  status: "review-required" as const,
  targetPersonId: "30000000-0000-4000-8000-000000000001",
  targetHandle: "kerri-walsh",
}));
vi.mock("../../sand-data/service", () => ({ requestProfileClaim }));
vi.mock("../../identity", () => ({ recordOwnBirthDate: vi.fn() }));

const {
  claimProProfile,
  saveDunaRatingProfile,
  suggestProMatches,
  RATING_PROFILE_PRIOR_JOB,
} = await import("./service");

const actor = {
  personId: subject.id,
  displayName: "Kerri Walsh",
  roles: ["player" as const],
  scopes: ["profile:write"],
  ageBand: "adult" as const,
  isDemo: false,
};
const now = new Date("2026-12-07T12:00:00Z");

beforeEach(() => {
  calls.length = 0;
  selectResults.length = 0;
});

describe("saveDunaRatingProfile", () => {
  it("writes the answers and queues the rating prior job in one batch", async () => {
    const result = await saveDunaRatingProfile({
      actor,
      answers: {
        level: "professional",
        yearsPlaying: 20,
        proTours: [{ tourId: "avp-league" }, { tourId: "not-a-tour" }],
        collegeId: "us-stanford-university",
        instagramHandle: "@Kerri.Walsh",
      },
      requestId: "request-1",
      now,
    });
    expect(result.status).toBe("complete");
    expect(database.batch).toHaveBeenCalledOnce();
    const update = calls.find(
      (call) => call.op === "update" && call.table === people,
    );
    expect(update?.value).toMatchObject({
      playingExperience: "professional",
      yearsPlaying: 20,
      proTours: [{ tourId: "avp-league", discipline: "beach" }],
      collegeId: "us-stanford-university",
      collegeName: "Stanford University",
      instagramHandle: "kerri.walsh",
      // Not confirmed on a looked-up card: no profile, no confirmation.
      instagramProfile: null,
      instagramConfirmedAt: null,
      profileOnboardingStatus: "complete",
    });
    const job = calls.find((call) => call.table === workflowJobs);
    expect(job?.value).toMatchObject({
      kind: RATING_PROFILE_PRIOR_JOB,
      payload: { personId: subject.id },
      status: "queued",
    });
  });
});

describe("pro profile suggestions", () => {
  it("only reads, and choosing one starts the reviewed claim", async () => {
    selectResults.push(
      [
        {
          personId: "30000000-0000-4000-8000-000000000001",
          handle: "kerri-walsh",
          displayName: "Kerri Walsh",
          avatarUrl: null,
          claimStatus: "unclaimed",
          externalName: "kerri walsh jennings",
          externalAvatar: null,
          countryCode: "USA",
          sourceSlug: "avp-league",
        },
      ],
      [{ personId: "30000000-0000-4000-8000-000000000001", display: 7.4 }],
      [],
      [],
    );
    const { matches } = await suggestProMatches({
      actor,
      tourIds: ["avp-league"],
    });
    expect(matches.map((match) => match.handle)).toEqual(["kerri-walsh"]);
    expect(matches[0]?.tours.map((tour) => tour.id)).toEqual(["avp-league"]);
    expect(calls).toEqual([]);

    await claimProProfile({
      actor,
      targetHandle: "kerri-walsh",
      legalGivenName: "Kerri",
      legalFamilyName: "Walsh",
      idempotencyKey: "40000000-0000-4000-8000-000000000001",
      requestId: "request-2",
      now,
    });
    expect(requestProfileClaim).toHaveBeenCalledWith(
      expect.objectContaining({ targetHandle: "kerri-walsh" }),
    );
    // The only write is the claimant's own legal name: nothing is linked.
    expect(calls).toHaveLength(1);
    expect(calls[0]?.value).toEqual({
      legalGivenName: "Kerri",
      legalFamilyName: "Walsh",
      updatedAt: now,
    });
  });
});
