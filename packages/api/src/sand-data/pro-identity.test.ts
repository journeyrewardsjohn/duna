import { describe, expect, it } from "vitest";
import {
  AUTO_LINK_THRESHOLD_BPS,
  decideIdentity,
  identityEvidenceRecord,
  nameEvidence,
  partnerCounts,
  rankIdentityCandidates,
  seatEvidence,
  type IdentityCandidate,
  type IdentitySubject,
  type SeatMatch,
} from "./pro-identity";

const subject = (
  overrides: Partial<IdentitySubject> = {},
): IdentitySubject => ({
  sourceSlug: "fivb-12ndr",
  externalPersonId: "fivb-1",
  displayName: "Anders Mol",
  isProfessional: true,
  partnerPersonIds: new Map(),
  seatPersonIds: new Map(),
  ...overrides,
});

const candidate = (
  overrides: Partial<IdentityCandidate> = {},
): IdentityCandidate => ({
  personId: "p-mol",
  displayName: "Anders Mol",
  handle: "anders-mol",
  profileClaimStatus: "unclaimed",
  isProfessional: true,
  isMinor: false,
  countryCodes: [],
  linkedSources: [],
  partnerPersonIds: new Map(),
  ...overrides,
});

describe("name evidence", () => {
  it("scores exact, reversed, initial and surname-only names", () => {
    expect(nameEvidence("Anders Mol", "anders mol")).toEqual({
      bps: 9_500,
      rule: "exact",
    });
    expect(nameEvidence("Mol, Anders", "Anders Mol").rule).toBe("reversed");
    expect(nameEvidence("A. Mol", "Anders Mol").rule).toBe("initial");
    expect(nameEvidence("Hans Mol", "Anders Mol").rule).toBe("surname");
    expect(nameEvidence("Christian Sørum", "Christian Sorum").rule).toBe(
      "exact",
    );
  });

  it("treats an empty name as no evidence", () => {
    expect(nameEvidence("—", "—")).toEqual({ bps: 0, rule: "none" });
    expect(nameEvidence("", "Anders Mol").bps).toBe(0);
  });
});

describe("identity decisions", () => {
  it("links an exact professional name to an unclaimed profile", () => {
    const decision = decideIdentity(
      subject(),
      rankIdentityCandidates(subject(), [candidate()]),
    );
    expect(decision.action).toBe("link");
    expect(decision.action === "link" && decision.rule).toBe(
      "exact-name-unclaimed",
    );
  });

  it("never links a claimed or claim-pending account, only suggests it", () => {
    for (const status of ["claimed", "claim-pending"]) {
      const decision = decideIdentity(
        subject(),
        rankIdentityCandidates(subject(), [
          candidate({ profileClaimStatus: status }),
        ]),
      );
      expect(decision.action).toBe("suggest");
      expect(decision.action === "suggest" && decision.heldBecause).toBe(
        "claimed-account",
      );
    }
  });

  it("never links a minor", () => {
    const decision = decideIdentity(
      subject(),
      rankIdentityCandidates(subject(), [candidate({ isMinor: true })]),
    );
    expect(decision.action).toBe("suggest");
  });

  it("holds two people with the same name for a person", () => {
    const ranked = rankIdentityCandidates(subject(), [
      candidate(),
      candidate({ personId: "p-mol-2", handle: "anders-mol-2" }),
    ]);
    const decision = decideIdentity(subject(), ranked);
    expect(decision.action).toBe("suggest");
    expect(decision.action === "suggest" && decision.heldBecause).toBe(
      "close-runner-up",
    );
  });

  it("uses seat evidence to separate two people with the same name", () => {
    const withSeat = subject({ seatPersonIds: new Map([["p-mol-2", 2]]) });
    const ranked = rankIdentityCandidates(withSeat, [
      candidate(),
      candidate({ personId: "p-mol-2", handle: "anders-mol-2" }),
    ]);
    expect(ranked[0]?.personId).toBe("p-mol-2");
    const decision = decideIdentity(withSeat, ranked);
    expect(decision.action).toBe("link");
  });

  it("vetoes a different birth date or gender", () => {
    const born = subject({ birthDate: "1997-04-07" });
    const ranked = rankIdentityCandidates(born, [
      candidate({ birthDate: "1990-01-01" }),
    ]);
    expect(ranked[0]?.vetoes).toContain("birth-date-differs");
    expect(ranked[0]!.scoreBps).toBeLessThan(5_000);
    expect(decideIdentity(born, ranked).action).toBe("none");

    const gendered = subject({ genderCategory: "men" });
    const vetoed = rankIdentityCandidates(gendered, [
      candidate({ genderCategory: "women" }),
    ]);
    expect(vetoed[0]?.vetoes).toContain("gender-differs");
  });

  it("does not auto-link across a country conflict on name alone", () => {
    const fromNorway = subject({ countryCode: "NOR" });
    const ranked = rankIdentityCandidates(fromNorway, [
      candidate({ countryCodes: ["USA"] }),
    ]);
    expect(ranked[0]?.country).toBe("conflict");
    expect(decideIdentity(fromNorway, ranked).action).toBe("suggest");
  });

  it("links a surname-and-initial name only with corroborating evidence", () => {
    const initial = subject({ displayName: "A Mol" });
    // "A Mol" is a full two-token name; initial rule (7000) alone is held.
    const nameOnly = decideIdentity(
      initial,
      rankIdentityCandidates(initial, [candidate()]),
    );
    expect(nameOnly.action).toBe("suggest");
    expect(nameOnly.action === "suggest" && nameOnly.heldBecause).toBe(
      "name-only",
    );

    // Always partners Sørum (linked), and BVBInfo put Anders Mol in this seat twice.
    const corroborated = subject({
      displayName: "A Mol",
      countryCode: "NOR",
      partnerPersonIds: new Map([["p-sorum", 6]]),
      seatPersonIds: new Map([["p-mol", 2]]),
    });
    const ranked = rankIdentityCandidates(corroborated, [
      candidate({
        countryCodes: ["NOR"],
        partnerPersonIds: new Map([["p-sorum", 40]]),
      }),
    ]);
    expect(ranked[0]!.scoreBps).toBeGreaterThanOrEqual(AUTO_LINK_THRESHOLD_BPS);
    const decision = decideIdentity(corroborated, ranked);
    expect(decision.action).toBe("link");
    // Seat evidence in another record is the strongest signal, so it names the rule.
    expect(decision.action === "link" && decision.rule).toBe("seat-confirmed");
  });

  it("keeps a corroborated claimed account as a suggestion", () => {
    const corroborated = subject({
      displayName: "A Mol",
      partnerPersonIds: new Map([["p-sorum", 6]]),
      seatPersonIds: new Map([["p-mol", 2]]),
    });
    const decision = decideIdentity(
      corroborated,
      rankIdentityCandidates(corroborated, [
        candidate({
          profileClaimStatus: "claimed",
          partnerPersonIds: new Map([["p-sorum", 40]]),
        }),
      ]),
    );
    expect(decision.action).toBe("suggest");
  });

  it("never offers a candidate a person rejected", () => {
    const rejected = subject({ rejectedPersonIds: new Set(["p-mol"]) });
    const decision = decideIdentity(
      rejected,
      rankIdentityCandidates(rejected, [candidate()]),
    );
    expect(decision.action).toBe("none");
  });

  it("flags a candidate already linked under another id in the same source", () => {
    const ranked = rankIdentityCandidates(subject(), [
      candidate({ linkedSources: ["fivb-12ndr", "bvbinfo"] }),
    ]);
    expect(ranked[0]?.sameSourceConflict).toBe(true);
    expect(ranked[0]?.otherSources).toEqual(["bvbinfo"]);
    expect(decideIdentity(subject(), ranked).action).toBe("suggest");
  });

  it("stores the evidence it decided on", () => {
    const decision = decideIdentity(
      subject(),
      rankIdentityCandidates(subject(), [candidate()]),
    );
    const stored = identityEvidenceRecord(
      decision,
      new Date("2026-12-07T00:00:00Z"),
    );
    expect(stored).toMatchObject({
      method: "evidence-auto-link:exact-name-unclaimed",
      candidatePersonId: "p-mol",
      best: { nameRule: "exact", scoreBps: 9_500 },
    });
  });
});

describe("seat evidence", () => {
  const fivb: SeatMatch = {
    id: "fivb-m",
    sourceSlug: "fivb-12ndr",
    playedOn: "2026-07-01",
    scoreKey: "18-21,19-21",
    crossSourceFingerprint: "fp-1",
    participants: [
      {
        externalPersonId: "fivb-1",
        name: "a mol",
        fingerprintName: "a mol",
        side: "A",
      },
      {
        externalPersonId: "fivb-2",
        name: "christian s rum",
        fingerprintName: "christian s rum",
        side: "A",
        personId: "p-sorum",
      },
      {
        externalPersonId: "fivb-3",
        name: "x one",
        fingerprintName: "x one",
        side: "B",
        personId: "p-x1",
      },
      {
        externalPersonId: "fivb-4",
        name: "x two",
        fingerprintName: "x two",
        side: "B",
      },
    ],
  };

  it("reads the seat from another source's copy aligned on linked players", () => {
    const bvb: SeatMatch = {
      id: "bvb-m",
      sourceSlug: "bvbinfo",
      playedOn: "2026-07-01",
      scoreKey: "18-21,19-21",
      crossSourceFingerprint: "fp-other",
      participants: [
        // Sides swapped in this source.
        {
          externalPersonId: "b-3",
          name: "x one",
          fingerprintName: "x one",
          side: "A",
          personId: "p-x1",
        },
        {
          externalPersonId: "b-4",
          name: "x two",
          fingerprintName: "x two",
          side: "A",
          personId: "p-x2",
        },
        {
          externalPersonId: "b-1",
          name: "anders mol",
          fingerprintName: "anders mol",
          side: "B",
          personId: "p-mol",
        },
        {
          externalPersonId: "b-2",
          name: "christian sorum",
          fingerprintName: "christian sorum",
          side: "B",
          personId: "p-sorum",
        },
      ],
    };
    const seats = seatEvidence({
      subjectExternalPersonId: "fivb-1",
      subjectMatches: [fivb],
      matchesByDayAndScore: new Map([["2026-07-01|18-21,19-21", [fivb, bvb]]]),
    });
    expect(seats.get("p-mol")).toBe(1);
    expect(seats.size).toBe(1);
  });

  it("reads the seat by name when the fingerprints collide", () => {
    const copy: SeatMatch = {
      ...fivb,
      id: "bvb-copy",
      sourceSlug: "bvbinfo",
      participants: fivb.participants.map((participant) =>
        participant.externalPersonId === "fivb-1"
          ? { ...participant, externalPersonId: "b-1", personId: "p-mol" }
          : participant,
      ),
    };
    const seats = seatEvidence({
      subjectExternalPersonId: "fivb-1",
      subjectMatches: [fivb],
      matchesByDayAndScore: new Map([["2026-07-01|18-21,19-21", [fivb, copy]]]),
    });
    expect(seats.get("p-mol")).toBe(1);
  });

  it("ignores same-source rows and matches that do not align", () => {
    const unrelated: SeatMatch = {
      ...fivb,
      id: "other",
      sourceSlug: "bvbinfo",
      crossSourceFingerprint: "fp-x",
      participants: [
        {
          externalPersonId: "q1",
          name: "q",
          fingerprintName: "q",
          side: "A",
          personId: "q1",
        },
        {
          externalPersonId: "q2",
          name: "q",
          fingerprintName: "q",
          side: "A",
          personId: "q2",
        },
        {
          externalPersonId: "q3",
          name: "q",
          fingerprintName: "q",
          side: "B",
          personId: "q3",
        },
        {
          externalPersonId: "q4",
          name: "q",
          fingerprintName: "q",
          side: "B",
          personId: "q4",
        },
      ],
    };
    const seats = seatEvidence({
      subjectExternalPersonId: "fivb-1",
      subjectMatches: [fivb],
      matchesByDayAndScore: new Map([
        ["2026-07-01|18-21,19-21", [fivb, { ...fivb, id: "dup" }, unrelated]],
      ]),
    });
    expect(seats.size).toBe(0);
  });

  it("lines up an official roster copy by names when nobody in it is linked", () => {
    // Volleyball World roster seat ("Evandro") against the FIVB copy of the
    // same match, in the same source, where every seat is linked.
    const roster: SeatMatch = {
      id: "vw-m",
      sourceSlug: "fivb-12ndr",
      playedOn: "2026-08-02",
      scoreKey: "17-21,19-21",
      crossSourceFingerprint: "fp-vw",
      participants: [
        seatOf("volleyball-world-team-7-player-1", "Evandro", "A"),
        seatOf("volleyball-world-team-7-player-2", "Arthur Lanci", "A"),
        seatOf("volleyball-world-team-9-player-1", "Mol", "B"),
        seatOf("volleyball-world-team-9-player-2", "Sørum", "B"),
      ],
    };
    const official: SeatMatch = {
      id: "fivb-m",
      sourceSlug: "fivb-12ndr",
      playedOn: "2026-08-02",
      scoreKey: "17-21,19-21",
      crossSourceFingerprint: "fp-fivb",
      participants: [
        seatOf("101", "Anders Mol", "A", "p-mol"),
        seatOf("102", "Christian Sørum", "A", "p-sorum"),
        seatOf("201", "Evandro Goncalves Oliveira Junior", "B", "p-evandro"),
        seatOf("202", "Arthur Diego Mariano Lanci", "B", "p-lanci"),
      ],
    };
    const seats = seatEvidence({
      subjectExternalPersonId: "volleyball-world-team-7-player-1",
      subjectMatches: [roster],
      matchesByDayAndScore: new Map([
        ["2026-08-02|17-21,19-21", [roster, official]],
      ]),
    });
    expect([...seats]).toEqual([["p-evandro", 1]]);
  });

  it("does not guess a seat when two pairings fit the names", () => {
    const roster: SeatMatch = {
      id: "r",
      sourceSlug: "fivb-12ndr",
      playedOn: "2026-08-02",
      scoreKey: "15-21,10-21",
      crossSourceFingerprint: "fp-r",
      participants: [
        seatOf("s1", "Smith", "A"),
        seatOf("s2", "Smith", "A"),
        seatOf("s3", "Jones", "B"),
        seatOf("s4", "Brown", "B"),
      ],
    };
    const copy: SeatMatch = {
      id: "c",
      sourceSlug: "bvbinfo",
      playedOn: "2026-08-02",
      scoreKey: "15-21,10-21",
      crossSourceFingerprint: "fp-c",
      participants: [
        seatOf("b1", "Ann Smith", "A", "p-ann"),
        seatOf("b2", "Bea Smith", "A", "p-bea"),
        seatOf("b3", "Cat Jones", "B", "p-cat"),
        seatOf("b4", "Dee Brown", "B", "p-dee"),
      ],
    };
    const seats = seatEvidence({
      subjectExternalPersonId: "s1",
      subjectMatches: [roster],
      matchesByDayAndScore: new Map([
        ["2026-08-02|15-21,10-21", [roster, copy]],
      ]),
    });
    expect(seats.size).toBe(0);
  });
});

function seatOf(
  externalPersonId: string,
  name: string,
  side: "A" | "B",
  personId?: string,
) {
  return {
    externalPersonId,
    name,
    fingerprintName: name.toLowerCase(),
    side,
    personId,
  };
}

describe("seat-confirmed links", () => {
  it("links a one-word roster name the official record places twice", () => {
    const roster = subject({
      externalPersonId: "volleyball-world-team-7-player-1",
      displayName: "Evandro",
      syntheticId: true,
      seatPersonIds: new Map([["p-evandro", 2]]),
    });
    const ranked = rankIdentityCandidates(roster, [
      candidate({
        personId: "p-evandro",
        displayName: "Evandro Goncalves Oliveira Junior",
        // Linked in this source under the real FIVB id: not a conflict for a
        // made-up roster seat.
        linkedSources: ["fivb-12ndr"],
      }),
    ]);
    expect(ranked[0]?.nameRule).toBe("token");
    expect(ranked[0]?.vetoes).toEqual([]);
    const decision = decideIdentity(roster, ranked);
    expect(decision.action === "link" && decision.rule).toBe("seat-confirmed");
  });

  it("holds a single seat match without a shared partner", () => {
    const roster = subject({
      displayName: "Evandro",
      syntheticId: true,
      seatPersonIds: new Map([["p-evandro", 1]]),
    });
    const decision = decideIdentity(
      roster,
      rankIdentityCandidates(roster, [
        candidate({
          personId: "p-evandro",
          displayName: "Evandro Goncalves Oliveira Junior",
        }),
      ]),
    );
    expect(decision.action).toBe("suggest");
  });

  it("still never links a claimed account on seat evidence", () => {
    const roster = subject({
      displayName: "Evandro",
      syntheticId: true,
      seatPersonIds: new Map([["p-evandro", 3]]),
    });
    const decision = decideIdentity(
      roster,
      rankIdentityCandidates(roster, [
        candidate({
          personId: "p-evandro",
          displayName: "Evandro Goncalves Oliveira Junior",
          profileClaimStatus: "claimed",
        }),
      ]),
    );
    expect(decision.action).toBe("suggest");
  });
});

describe("partner counts", () => {
  it("counts linked partners on the same side only", () => {
    const counts = partnerCounts([
      {
        participants: [
          { side: "A", key: "x", personId: undefined },
          { side: "A", key: "p1", personId: "p1" },
          { side: "B", key: "p2", personId: "p2" },
          { side: "B", key: "p3", personId: "p3" },
        ],
      },
    ]);
    expect(counts.get("x")).toEqual(new Map([["p1", 1]]));
    expect(counts.get("p2")).toEqual(new Map([["p3", 1]]));
  });
});
