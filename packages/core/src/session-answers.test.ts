import { describe, expect, it } from "vitest";
import {
  type SessionAnswerState,
  sessionAnswerWords,
  sessionOutReasonLabel,
  sessionsFor,
  sessionsWaiting,
} from "./session-answers";

const person = (personId: string, state: SessionAnswerState) => ({
  personId,
  state,
});

describe("answers to a practice", () => {
  it("speaks to the player, and about a junior", () => {
    expect(sessionAnswerWords({ state: "in", self: true })).toBe("You’re in");
    expect(sessionAnswerWords({ state: "in", self: false })).toBe("In");
    expect(sessionAnswerWords({ state: "ask-again", self: true })).toBe(
      "The time changed, answer again",
    );
    expect(sessionOutReasonLabel("school")).toBe("School or homework");
  });

  it("keeps to the person a page is about", () => {
    const sessions = [
      { id: "a", people: [person("me", "in"), person("junior", "waiting")] },
      { id: "b", people: [person("me", "in")] },
    ];
    expect(sessionsFor(sessions, null)).toHaveLength(2);
    expect(sessionsFor(sessions, "junior")).toEqual([
      { id: "a", people: [person("junior", "waiting")] },
    ]);
  });

  it("counts what still waits, but never a cancelled practice", () => {
    expect(
      sessionsWaiting([
        { people: [person("me", "waiting")] },
        { people: [person("me", "ask-again")] },
        { people: [person("me", "in")] },
        { cancelledReason: "Rain", people: [person("me", "waiting")] },
      ]),
    ).toBe(2);
  });
});
