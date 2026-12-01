import { describe, expect, it } from "vitest";
import {
  canApprove,
  daySuggestions,
  historyFor,
  mergeSuggestions,
  parseDraft,
  proposalState,
  serializeDraft,
} from "./ask-model";

// Local times, so "today" does not depend on the machine's timezone.
const at = (hour: number, minute = 0, day = 1) =>
  new Date(2026, 11, day, hour, minute);
const now = at(10);
const entry = (id: string, title: string, start: Date, end: Date) => ({
  id,
  title,
  startsAt: start.toISOString(),
  endsAt: end.toISOString(),
});

describe("questions from the day", () => {
  it("names what is on now and what is next", () => {
    const suggestions = daySuggestions(
      [
        entry("2", "Junior clinic", at(11, 30), at(12, 30)),
        entry("1", "Morning doubles", at(9, 30), at(10, 30)),
        entry("3", "Tomorrow's league", at(9, 0, 2), at(10, 0, 2)),
      ],
      now,
    );
    expect(suggestions).toHaveLength(4);
    expect(suggestions[0]).toBe("Who has not checked in for Morning doubles?");
    expect(suggestions[1]).toMatch(
      /^What should I know before Junior clinic at 11:30/,
    );
    expect(suggestions.join(" ")).not.toMatch(/Tomorrow's league/);
  });

  it("asks about the week when nothing is on today", () => {
    expect(daySuggestions([], now)).toEqual([
      "What does my week look like?",
      "What is first on tomorrow's schedule?",
      "Where could another coach help most this week?",
    ]);
  });

  it("never offers a question about money", () => {
    const all = [
      ...daySuggestions([], now),
      ...daySuggestions([entry("1", "Clinic", at(9), at(11))], now),
    ].join(" ");
    expect(all).not.toMatch(/price|revenue|paid|money|\$/i);
  });

  it("uses Duna's suggestions when it sent some", () => {
    expect(
      mergeSuggestions(["  A question?  ", "", "A question?"], ["x"]),
    ).toEqual(["A question?"]);
    expect(mergeSuggestions([], ["x", "y"])).toEqual(["x", "y"]);
    expect(mergeSuggestions(undefined, ["a", "b", "c", "d", "e"])).toHaveLength(
      4,
    );
  });
});

describe("the question kept on the phone", () => {
  it("round-trips and ignores what it cannot read", () => {
    expect(parseDraft(serializeDraft("Who is late?"))).toBe("Who is late?");
    expect(parseDraft(null)).toBe("");
    expect(parseDraft("{")).toBe("");
    expect(parseDraft(JSON.stringify({ version: 2, text: "x" }))).toBe("");
  });

  it("sends the last eight turns, oldest first", () => {
    const turns = Array.from({ length: 10 }, (_, index) => ({
      id: String(index),
      role: index % 2 ? ("assistant" as const) : ("user" as const),
      body: `turn ${index}`,
    }));
    const history = historyFor(turns);
    expect(history).toHaveLength(8);
    expect(history[0]).toEqual({ role: "user", body: "turn 2" });
  });
});

describe("a proposed change", () => {
  const later = at(10, 15).toISOString();
  const earlier = at(9, 45).toISOString();

  it("is open until it is approved, and only then runs", () => {
    expect(proposalState(undefined, later, now)).toBe("open");
    expect(canApprove("open")).toBe(true);
    expect(proposalState("running", later, now)).toBe("running");
    expect(canApprove("running")).toBe(false);
  });

  it("cannot be approved twice or after it expired", () => {
    expect(canApprove(proposalState("applied", later, now))).toBe(false);
    expect(canApprove(proposalState("approved-plan", later, now))).toBe(false);
    expect(proposalState(undefined, earlier, now)).toBe("expired");
    expect(canApprove("expired")).toBe(false);
    // A change that was made stays made after its review time passes.
    expect(proposalState("applied", earlier, now)).toBe("applied");
  });

  it("can be tried again after a failure, while it is still open", () => {
    expect(proposalState("failed", later, now)).toBe("failed");
    expect(canApprove("failed")).toBe(true);
    expect(proposalState("failed", earlier, now)).toBe("expired");
  });
});
