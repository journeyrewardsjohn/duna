import type { ClubEntry } from "@duna/api";
import { clubEntriesDemoEntry } from "@duna/core/demo/club-entries";
import { describe, expect, it } from "vitest";
import {
  entrySteps,
  heldWords,
  isEntered,
  keptWords,
  readingWords,
  stepLine,
} from "./entry-model";

const now = new Date("2026-12-24T12:00:00Z");
const entry = clubEntriesDemoEntry(now) as ClubEntry;
const none = { ready: 0, needEmail: 0, sent: 0, joined: 0 };

describe("a club's entry", () => {
  it("starts with the club for a director new to Duna", () => {
    expect(
      entrySteps(
        { ...entry, club: undefined, invitations: none },
        undefined,
        false,
      ),
    ).toEqual({
      club: "next",
      look: "later",
      rosters: "later",
      invite: "later",
    });
  });

  it("lets the look wait without holding up the rosters", () => {
    expect(entrySteps(entry, undefined, false).look).toBe("next");
    expect(entrySteps(entry, undefined, true)).toEqual({
      club: "done",
      look: "open",
      rosters: "next",
      invite: "open",
    });
  });

  it("is done when every team has a roster and everyone is invited", () => {
    const whole: ClubEntry = {
      ...entry,
      club: { ...entry.club!, logoUrl: "https://example.com/logo.png" },
      teams: entry.teams.map((team) => ({
        ...team,
        rosterSubmittedAt: now.toISOString(),
      })),
      invitations: { ...none, joined: 8 },
    };
    expect(new Set(Object.values(entrySteps(whole, undefined, false)))).toEqual(
      new Set(["done"]),
    );
    expect(stepLine("invite", whole, undefined)).toBe("Everyone has joined");
  });

  it("does not wait for a team that was withdrawn", () => {
    const left: ClubEntry = {
      ...entry,
      teams: entry.teams.map((team) => ({
        ...team,
        status: team.rosterSubmittedAt ? "entered" : "withdrawn",
      })),
    };
    expect(entrySteps(left, undefined, true).rosters).toBe("done");
    expect(isEntered({ ...left, payment: "waiting" })).toBe(false);
  });

  it("says how far the website is read, and what is kept", () => {
    expect(readingWords(undefined)).toContain("home page");
    expect(readingWords({ read: 3, total: 9 })).toContain("3 of 9 pages");
    expect(readingWords({ read: 9, total: 9 })).toContain("together");
    expect(keptWords({ look: false, teams: 0, coaches: 0 })).toBeUndefined();
    expect(keptWords({ look: true, teams: 0, coaches: 0 })).toBe("this look");
    expect(keptWords({ look: true, teams: 4, coaches: 1 })).toBe(
      "this look, 4 teams and 1 coach",
    );
  });

  it("says how long places are held", () => {
    expect(heldWords("2026-12-24T12:09:30Z", now)).toContain("10 more minutes");
    expect(heldWords("2026-12-24T11:59:00Z", now)).toContain("released");
  });
});
