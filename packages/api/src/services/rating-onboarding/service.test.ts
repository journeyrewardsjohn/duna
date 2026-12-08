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
const recordOwnBirthDate = vi.fn(async () => ({
  personId: subject.id,
  ageBand: "adult" as const,
  isMinor: false,
  requiresGuardian: false,
}));
vi.mock("../../identity", () => ({ recordOwnBirthDate }));

const { saveDunaRatingProfile, saveOwnIdentity, RATING_PROFILE_PRIOR_JOB } =
  await import("./service");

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

describe("saveOwnIdentity", () => {
  it("records the date of birth through the age helper", async () => {
    const { assertProfileSubjectAuthority } =
      await import("../../profile-onboarding");
    vi.mocked(assertProfileSubjectAuthority).mockResolvedValueOnce({
      ...subject,
      birthDate: null,
      ageBand: "unknown",
    } as never);
    const result = await saveOwnIdentity({
      actor,
      legalGivenName: "Kerri",
      legalFamilyName: "Walsh",
      birthDate: "1978-08-15",
      requestId: "request-3",
      now,
    });
    expect(recordOwnBirthDate).toHaveBeenCalledWith(
      expect.objectContaining({ birthDate: "1978-08-15" }),
    );
    expect(result).toMatchObject({ isMinor: false, ageBand: "adult" });
  });

  it("will not go on without a date of birth", async () => {
    const { assertProfileSubjectAuthority } =
      await import("../../profile-onboarding");
    vi.mocked(assertProfileSubjectAuthority).mockResolvedValueOnce({
      ...subject,
      birthDate: null,
    } as never);
    await expect(
      saveOwnIdentity({
        actor,
        legalGivenName: "Kerri",
        legalFamilyName: "Walsh",
        requestId: "request-4",
        now,
      }),
    ).rejects.toThrow(/date of birth/);
  });
});
