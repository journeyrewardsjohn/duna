import { describe, expect, it } from "vitest";
import {
  comparablePersonName,
  crossSourceMatchFingerprint,
  matchMappingConfidence,
  normalizePersonName,
  parseDate,
  parseDateSpan,
  sourceMatchFingerprint,
} from "./normalize";
import type { ExternalMatchRecord } from "./types";

const match: ExternalMatchRecord = {
  externalMatchId: "m-1",
  externalEventId: "event-1",
  title: "Test event",
  playedAt: "2026-07-31T12:00:00.000Z",
  participants: [
    { externalPersonId: "1", name: "Ána Smith", side: "A" },
    { externalPersonId: "2", name: "Bea Jones", side: "A" },
    { externalPersonId: "3", name: "Cara Brown", side: "B" },
    { externalPersonId: "4", name: "Dana Reed", side: "B" },
  ],
  sets: [
    { a: 21, b: 18 },
    { a: 21, b: 17 },
  ],
  winnerSide: "A",
  raw: {},
};

describe("sand data normalization", () => {
  it("normalizes names without losing identity-significant characters", () => {
    expect(normalizePersonName("  Ána  Smith-Jones ")).toBe("ana smith jones");
  });

  it("keeps source and cross-source fingerprints deterministic", () => {
    expect(sourceMatchFingerprint("bvbinfo", match)).toBe(
      sourceMatchFingerprint("bvbinfo", match),
    );
    expect(sourceMatchFingerprint("bvbinfo", match)).not.toBe(
      sourceMatchFingerprint("volleyball-life", match),
    );
    expect(crossSourceMatchFingerprint(match)).toHaveLength(64);
  });

  it("anchors partner event ranges without pretending the import date is play time", () => {
    expect(parseDate("7/1-3/2022")).toBe("2022-07-01");
    expect(parseDateSpan("6/30-7/2/2023")).toEqual({
      start: "2023-06-30",
      end: "2023-07-02",
    });
    expect(parseDateSpan("12/30-1/2/2023")).toEqual({
      start: "2022-12-30",
      end: "2023-01-02",
    });
    expect(parseDate("2/30/2023")).toBeUndefined();
  });

  it("uses conservative confidence bands for identity suggestions", () => {
    expect(
      matchMappingConfidence({
        externalIdMatched: true,
        externalName: "Ana Smith",
        candidateName: "Different Name",
      }),
    ).toBe(10_000);
    expect(
      matchMappingConfidence({
        externalIdMatched: false,
        externalName: "Ana Smith",
        candidateName: "Ana Smith",
      }),
    ).toBe(9_500);
    expect(
      matchMappingConfidence({
        externalIdMatched: false,
        externalName: "Crabb, Taylor",
        candidateName: "Taylor Crabb",
      }),
    ).toBe(9_500);
    expect(
      matchMappingConfidence({
        externalIdMatched: false,
        externalName: "A. Smith",
        candidateName: "Ana Smith",
      }),
    ).toBe(7_000);
  });
});

describe("name transliteration", () => {
  it("compares names across scripts and letters decomposition misses", () => {
    expect(comparablePersonName("Christian Sørum")).toBe("christian sorum");
    expect(comparablePersonName("Łukasz Kaczmarek")).toBe("lukasz kaczmarek");
    expect(comparablePersonName("Æsa Strauß")).toBe("aesa strauss");
    expect(comparablePersonName("Đorđe Klašnić")).toBe("dorde klasnic");
    expect(comparablePersonName("Þórey Guðmundsdóttir")).toBe(
      "thorey gudmundsdottir",
    );
    expect(comparablePersonName("Иван Петров")).toBe("ivan petrov");
    expect(comparablePersonName("Юлия Щербакова")).toBe("iuliia shcherbakova");
    expect(comparablePersonName("Νίκος Ζήσης")).toBe("nikos zisis");
  });

  it("returns an empty name, never a match, when nothing usable is left", () => {
    expect(comparablePersonName("— · —")).toBe("");
    expect(comparablePersonName("李娜")).toBe("");
    expect(
      matchMappingConfidence({
        externalIdMatched: false,
        externalName: "李娜",
        candidateName: "王芳",
      }),
    ).toBe(0);
  });

  it("matches the same player whatever the source's spelling", () => {
    expect(
      matchMappingConfidence({
        externalIdMatched: false,
        externalName: "Christian Sørum",
        candidateName: "Christian Sorum",
      }),
    ).toBe(9_500);
    expect(
      matchMappingConfidence({
        externalIdMatched: false,
        externalName: "Петров, Иван",
        candidateName: "Ivan Petrov",
      }),
    ).toBe(9_500);
  });

  it("keeps the stored key form frozen so ids and fingerprints do not move", () => {
    expect(normalizePersonName("Christian Sørum")).toBe("christian s rum");
    expect(normalizePersonName("Иван Петров")).toBe("");
  });
});
