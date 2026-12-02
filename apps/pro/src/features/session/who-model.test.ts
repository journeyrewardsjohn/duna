import type { WhoIsComing } from "@duna/api";
import { summarizeArrivals } from "@duna/core";
import { describe, expect, it } from "vitest";
import {
  comingActivity,
  comingActivityDue,
  comingLabel,
  comingNote,
  comingPreview,
  comingTrailing,
} from "./who-model";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function board(
  rows: readonly (readonly [
    string,
    WhoIsComing["people"][number]["state"],
    number?,
  ])[],
): WhoIsComing {
  const people = rows.map(([displayName, state, etaMinutes], index) => ({
    personId: id(index),
    displayName,
    isJunior: false,
    state,
    ...(etaMinutes ? { etaMinutes } : {}),
    checkedIn: state === "here",
  }));
  return {
    target: { kind: "session", id: id(999) },
    title: "Evening session",
    startsAt: "2026-12-10T17:00:00.000Z",
    endsAt: "2026-12-10T18:30:00.000Z",
    placeName: "Pier Courts",
    summary: summarizeArrivals(people),
    people,
    asOf: "2026-12-10T16:30:00.000Z",
  };
}

const large = board([
  ...Array.from({ length: 14 }, (_, n) => [`Here ${n}`, "here"] as const),
  ["Di", "on-the-way", 5],
  ["Bo", "on-the-way", 10],
  ["Al", "on-the-way", 30],
  ["Cy", "no-signal"],
  ["Ed", "not-sharing"],
  ["Flo", "not-sharing"],
]);

describe("who's coming", () => {
  it("says here, minutes, or nothing, and reads as a sentence", () => {
    const [here, coming, quiet, off] = board([
      ["Maya", "here"],
      ["Mara L.", "on-the-way", 10],
      ["Sam", "no-signal"],
      ["Jo", "not-sharing"],
    ]).people;
    expect(comingTrailing(here!)).toBe("Here");
    expect(comingTrailing(coming!)).toBe("10 min");
    expect(comingTrailing(quiet!)).toBe("—");
    expect(comingNote(off!)).toBe("Not sharing");
    expect(comingLabel(coming!)).toBe(
      "Mara L.. On the way, about 10 minutes away",
    );
    expect(comingLabel(here!)).toBe("Maya. Checked in");
  });

  it("leads a large group with the summary and the people still to come", () => {
    expect(large.summary.line).toBe(
      "14 of 20 here, 3 on the way, next in about 5 min",
    );
    const preview = comingPreview(large);
    expect(preview.rows.map((person) => person.displayName)).toEqual([
      "Di",
      "Bo",
      "Al",
    ]);
    expect(preview.hidden).toBe(17);
    const small = board([
      ["Maya", "here"],
      ["Sam", "no-signal"],
    ]);
    expect(comingPreview(small)).toEqual({ rows: small.people, hidden: 0 });
  });

  it("puts the summary, not a roster, on the Lock Screen", () => {
    const activity = comingActivity(large);
    expect(activity).toMatchObject({
      kind: "coach",
      subjectId: id(999),
      status: "14 of 20 here",
      rosterSummary: "14 of 20 here, 3 on the way, next in about 5 min",
      playerOneName: "Di",
      playerOneEtaMinutes: 5,
      playerTwoName: "Bo",
    });
  });

  it("updates the Lock Screen on a change, at most once a minute", () => {
    const first = comingActivityDue(undefined, large, 1_000_000);
    expect(first).toEqual({ here: 14, nextMinutes: 5, sentAt: 1_000_000 });
    // Nothing changed: never.
    expect(comingActivityDue(first, large, 9_000_000)).toBeUndefined();
    const changed = board([
      ...Array.from({ length: 15 }, (_, n) => [`Here ${n}`, "here"] as const),
      ["Bo", "on-the-way", 10],
    ]);
    expect(comingActivityDue(first, changed, 1_030_000)).toBeUndefined();
    expect(comingActivityDue(first, changed, 1_060_000)).toEqual({
      here: 15,
      nextMinutes: 10,
      sentAt: 1_060_000,
    });
  });
});
