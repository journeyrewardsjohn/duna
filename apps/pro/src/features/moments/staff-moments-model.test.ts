/**
 * Pro's staff notes: which moments get a puff and which are plain, once
 * only, and that a player's moment is never Pro's to draw. Fixtures: the
 * demo club's staff moments.
 */
import {
  momentsDemoMoments,
  momentsDemoStaffMoments,
} from "@duna/core/demo/moments";
import { describe, expect, it } from "vitest";
import {
  nextStaffMoment,
  parseKeys,
  staffNote,
  STAFF_KINDS,
  withKeys,
  type StaffMoment,
} from "./staff-moments-model";

const now = new Date("2026-12-05T18:00:00.000Z");
const all = momentsDemoStaffMoments(now, {
  ownOnly: false,
  paidState: true,
}) as unknown as StaffMoment[];

describe("staff notes", () => {
  it("every staff kind is a note; a puff at most, and a player's milestone is plain", () => {
    expect(all.map((moment) => moment.kind).sort()).toEqual(
      [...STAFF_KINDS].sort(),
    );
    for (const moment of all) {
      const note = staffNote(moment);
      expect(note, moment.kind).not.toBeNull();
      expect(note!.puff, moment.kind).toBe(
        moment.kind !== "player-rating-milestone",
      );
      expect(note!.title).toBe(moment.title);
      // No amount of money is ever in a staff moment.
      expect(`${note!.title} ${note!.detail}`).not.toMatch(/[$€£]\s?\d/);
    }
  });

  it("stays a puff even if a larger size arrives, and none stays none", () => {
    const filled = all.find((moment) => moment.kind === "session-filled")!;
    expect(staffNote({ ...filled, size: "bloom" })?.puff).toBe(true);
    expect(staffNote({ ...filled, size: "none" })?.puff).toBe(false);
  });

  it("a player's own moment is not Pro's to draw", () => {
    for (const moment of momentsDemoMoments(now))
      expect(staffNote(moment as unknown as StaffMoment)).toBeNull();
  });

  it("a coach hears only their own, and nothing about who paid", () => {
    const coach = momentsDemoStaffMoments(now, {
      ownOnly: true,
      paidState: false,
    });
    expect(coach.map((moment) => moment.kind)).not.toContain(
      "first-paid-booking",
    );
    expect(coach.length).toBeLessThan(all.length);
  });
});

describe("once only", () => {
  it("shows the newest unseen note and never one it has shown", () => {
    const newest = [...all].sort(
      (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
    )[0]!;
    expect(nextStaffMoment(all, new Set())?.key).toBe(newest.key);
    expect(nextStaffMoment(all, new Set([newest.key]))?.key).not.toBe(
      newest.key,
    );
    expect(nextStaffMoment(all, new Set(all.map((moment) => moment.key)))).toBe(
      undefined,
    );
  });

  it("the device's record survives a bad store and stays bounded", () => {
    expect(parseKeys("{")).toEqual([]);
    expect(parseKeys('["a",1]')).toEqual(["a"]);
    expect(withKeys(["a", "b"], ["a", "c"], 2)).toEqual(["a", "c"]);
  });
});
