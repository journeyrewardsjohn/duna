import { describe, expect, it } from "vitest";
import {
  clockWords,
  detectedPeople,
  emptyDraft,
  joinSpoken,
  namesLine,
  noteInput,
  parseDraft,
  saveIssue,
  serializeDraft,
  summarize,
} from "./notes-model";

const roster = [
  { personId: "p1", displayName: "Maya Chen" },
  { personId: "p2", displayName: "Jordan Smith" },
  { personId: "p3", displayName: "Jordan Lee" },
];

describe("note draft kept on the phone", () => {
  it("round-trips typed words", () => {
    const draft = {
      ...emptyDraft("p1"),
      transcript: "Worked on serve receive.",
      visibility: "player" as const,
    };
    expect(parseDraft(serializeDraft(draft, new Date(0)))).toEqual(draft);
  });

  it("ignores an empty, broken or unknown stored value", () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft("{")).toBeNull();
    expect(parseDraft(JSON.stringify({ version: 2, transcript: "x" }))).toBe(
      null,
    );
    expect(parseDraft(serializeDraft(emptyDraft(), new Date(0)))).toBeNull();
  });
});

describe("speaking after typing", () => {
  it("keeps what was typed before the recording", () => {
    expect(joinSpoken("Typed first.", ["Then spoke.", "", "More."])).toBe(
      "Typed first. Then spoke. More.",
    );
    expect(joinSpoken("Typed first.", [])).toBe("Typed first.");
  });
});

describe("people named in a transcript", () => {
  it("finds a full name and a first name only one person has", () => {
    expect([...detectedPeople("Maya passed well.", roster)]).toEqual(["p1"]);
    expect([...detectedPeople("Jordan was late.", roster)]).toEqual([]);
    expect([...detectedPeople("jordan lee was late.", roster)]).toEqual(["p3"]);
  });
});

describe("saving", () => {
  it("needs words, and a player for a shareable note", () => {
    expect(saveIssue(emptyDraft(), 0)).toBe("empty");
    const draft = {
      ...emptyDraft(),
      transcript: "x",
      visibility: "player" as const,
    };
    expect(saveIssue(draft, 0)).toBe("no-recipient");
    expect(saveIssue(draft, 1)).toBeUndefined();
  });

  it("sends a drafted summary when none was written", () => {
    const input = noteInput(
      "s1",
      { ...emptyDraft(), transcript: " One. Two. ", recorded: true },
      ["p1"],
      "key",
    );
    expect(input).toMatchObject({
      sessionId: "s1",
      source: "livekit-voice",
      transcript: "One. Two.",
      summary: "One. Two.",
      visibility: "private",
      recipientPersonIds: ["p1"],
    });
  });

  it("summarizes in four sentences at most", () => {
    expect(summarize("A. B. C. D. E.")).toBe("A. B. C. D.");
  });
});

describe("words", () => {
  it("reads a clock aloud and lists names", () => {
    expect(clockWords(61)).toBe("1 minute 1 second");
    expect(namesLine(["A", "B"])).toBe("A and B");
    expect(namesLine(["A", "B", "C", "D"])).toBe("A, B and 2 more");
  });
});
