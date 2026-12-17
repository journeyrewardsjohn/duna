import { describe, expect, it } from "vitest";
import {
  AUTO_APPROVAL_HOLD_PREFIX,
  autoApprovalReason,
  autoApprovalVerdict,
  resultKey,
  undoBlockers,
  validBeachSets,
  type AutoApprovalCandidate,
  type AutoApprovalContext,
  type SeatLink,
} from "./pro-auto-approve";

const now = new Date("2026-12-07T12:00:00Z");

const match = (
  overrides: Partial<AutoApprovalCandidate> = {},
): AutoApprovalCandidate => ({
  id: "m-1",
  sourceSlug: "fivb-12ndr",
  importState: "ready",
  exclusionReason: null,
  possibleDuplicateOfId: null,
  playedAt: new Date("2026-07-01T10:00:00Z"),
  sets: [
    { a: 21, b: 18 },
    { a: 21, b: 19 },
  ],
  winnerSide: "A",
  participants: [
    { externalPersonId: "1", name: "Anders Mol", side: "A", personId: "p1" },
    {
      externalPersonId: "2",
      name: "Christian Sørum",
      side: "A",
      personId: "p2",
    },
    { externalPersonId: "3", name: "David Åhman", side: "B", personId: "p3" },
    {
      externalPersonId: "4",
      name: "Jonatan Hellvig",
      side: "B",
      personId: "p4",
    },
  ],
  ...overrides,
});

const allLinked: Record<string, SeatLink> = {
  "1": { personId: "p1", origin: "automatic" },
  "2": { personId: "p2", origin: "human" },
  "3": { personId: "p3", origin: "automatic" },
  "4": { personId: "p4", origin: "automatic" },
};

const context = (
  overrides: Partial<AutoApprovalContext> & {
    links?: Record<string, SeatLink>;
  } = {},
): AutoApprovalContext => {
  const links = overrides.links ?? allLinked;
  return {
    now,
    linkFor: (externalPersonId) => links[externalPersonId],
    admittedResultKeys: new Set(),
    ...overrides,
  };
};

const blockersOf = (
  candidate: AutoApprovalCandidate,
  ctx: AutoApprovalContext = context(),
) => {
  const verdict = autoApprovalVerdict(candidate, ctx);
  return verdict.approve ? [] : verdict.blockers;
};

describe("automatic approval of imported pro results", () => {
  it("approves a complete, past, fully linked result with its evidence", () => {
    const verdict = autoApprovalVerdict(match(), context());
    expect(verdict.approve).toBe(true);
    if (!verdict.approve) return;
    expect(verdict.evidence.seats.map((seat) => seat.origin)).toEqual([
      "automatic",
      "human",
      "automatic",
      "automatic",
    ]);
    expect(verdict.evidence.playedOn).toBe("2026-07-01");
    expect(autoApprovalReason(verdict.evidence)).toMatch(
      /^Auto-approved: all four seats linked \(1 by a person, 3 automatically\)/,
    );
  });

  it("holds a match with an unlinked seat and names the seat", () => {
    const verdict = autoApprovalVerdict(
      match({ importState: "needs-mapping" }),
      context({ links: { ...allLinked, "4": undefined as never } }),
    );
    expect(verdict.approve).toBe(false);
    if (verdict.approve) return;
    expect(verdict.blockers).toContain("seat-unlinked");
    expect(verdict.unlinkedSeats.map((seat) => seat.name)).toEqual([
      "Jonatan Hellvig",
    ]);
  });

  it("only automates professional sources", () => {
    expect(blockersOf(match({ sourceSlug: "volleyball-life" }))).toContain(
      "source-not-automated",
    );
    for (const source of ["avp-tournaments", "avp-league", "bvbinfo"]) {
      expect(blockersOf(match({ sourceSlug: source }))).toEqual([]);
    }
  });

  it("never approves a flagged duplicate or a copy already admitted", () => {
    expect(blockersOf(match({ possibleDuplicateOfId: "other" }))).toContain(
      "duplicate-flagged",
    );
    const key = resultKey({
      playedOn: "2026-07-01",
      // Either order, either side.
      sideA: ["p4", "p3"],
      sideB: ["p2", "p1"],
      sets: [
        { a: 18, b: 21 },
        { a: 19, b: 21 },
      ],
    });
    expect(
      blockersOf(match(), context({ admittedResultKeys: new Set([key]) })),
    ).toEqual(["copy-already-approved"]);
  });

  it("needs a winner, valid sets and a date that has passed", () => {
    expect(blockersOf(match({ winnerSide: null }))).toContain("no-winner");
    expect(blockersOf(match({ winnerSide: "B" }))).toContain("invalid-sets");
    expect(blockersOf(match({ playedAt: null }))).toContain("no-date");
    expect(
      blockersOf(match({ playedAt: new Date("2026-12-08T09:00:00Z") })),
    ).toContain("future-date");
  });

  it("keeps a match held after an undo with a person", () => {
    expect(
      blockersOf(
        match({ exclusionReason: `${AUTO_APPROVAL_HOLD_PREFIX} undone.` }),
      ),
    ).toContain("held-for-review");
  });

  it("refuses the same person twice and a seat whose link moved", () => {
    expect(
      blockersOf(
        match(),
        context({
          links: { ...allLinked, "4": { personId: "p1", origin: "human" } },
        }),
      ),
    ).toContain("link-changed");
    expect(
      blockersOf(
        match({
          participants: match().participants.map((participant) =>
            participant.externalPersonId === "4"
              ? { ...participant, personId: undefined }
              : participant,
          ),
        }),
        context({
          links: { ...allLinked, "4": { personId: "p1", origin: "human" } },
        }),
      ),
    ).toContain("same-person-twice");
  });
});

describe("valid beach sets", () => {
  it("accepts two or three plausible sets for the declared winner", () => {
    expect(
      validBeachSets(
        [
          { a: 21, b: 19 },
          { a: 17, b: 21 },
          { a: 15, b: 12 },
        ],
        "A",
      ),
    ).toBe(true);
    expect(validBeachSets([{ a: 15, b: 21 }], "B")).toBe(true);
  });

  it("rejects ties, short sets, forfeits and a wrong winner", () => {
    expect(validBeachSets([{ a: 21, b: 21 }], "A")).toBe(false);
    expect(validBeachSets([{ a: 10, b: 8 }], "A")).toBe(false);
    expect(
      validBeachSets(
        [
          { a: 21, b: 0 },
          { a: 21, b: 0 },
        ],
        "A",
      ),
    ).toBe(false);
    expect(
      validBeachSets(
        [
          { a: 21, b: 15 },
          { a: 15, b: 21 },
        ],
        "A",
      ),
    ).toBe(false);
    expect(validBeachSets([], "A")).toBe(false);
    expect(validBeachSets([{ a: 21.5, b: 15 }], "A")).toBe(false);
  });
});

describe("undo of an automatic approval", () => {
  it("allows the undo when only the import and its rating events point at the match", () => {
    expect(
      undoBlockers([
        { table: "imported_matches", column: "canonical_match_id", rows: 1 },
        { table: "rating_events", column: "match_id", rows: 4 },
        { table: "player_match_notes", column: "match_id", rows: 0 },
      ]),
    ).toEqual([]);
  });

  it("refuses while anything else references the match", () => {
    expect(
      undoBlockers([
        { table: "rating_events", column: "match_id", rows: 4 },
        { table: "match_history_disputes", column: "match_id", rows: 1 },
        { table: '"live"."stream_sessions"', column: "match_id", rows: 2 },
        { table: "rating_backtest_predictions", column: "match_id", rows: 1 },
      ]),
    ).toEqual([
      "match_history_disputes",
      '"live"."stream_sessions"',
      "rating_backtest_predictions",
    ]);
  });

  it("refuses when a second import record points at the same match", () => {
    expect(
      undoBlockers([
        { table: "imported_matches", column: "canonical_match_id", rows: 2 },
      ]),
    ).toEqual(["imported_matches"]);
  });
});

describe("new unclaimed profiles for seat-only players", () => {
  it("are made only for a full name with a real professional source id", async () => {
    const { shouldCreateProfessionalProfile } =
      await import("./pro-automation");
    const base = {
      source: "fivb-12ndr",
      externalPersonId: "123456",
      displayName: "Anders Mol",
      isProfessional: true,
    };
    expect(shouldCreateProfessionalProfile(base)).toBe(true);
    expect(
      shouldCreateProfessionalProfile({
        ...base,
        externalPersonId: "volleyball-world-team-7-player-1",
      }),
    ).toBe(false);
    expect(
      shouldCreateProfessionalProfile({ ...base, displayName: "Evandro" }),
    ).toBe(false);
    expect(
      shouldCreateProfessionalProfile({ ...base, source: "volleyball-world" }),
    ).toBe(false);
    expect(
      shouldCreateProfessionalProfile({ ...base, source: "volleyball-life" }),
    ).toBe(false);
  });
});
