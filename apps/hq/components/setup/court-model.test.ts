import { describe, expect, it } from "vitest";
import {
  availabilityPrompt,
  closureProblem,
  hoursChanged,
  hoursInput,
  hoursProblems,
  hoursSummary,
  minuteToTime,
  parseLengths,
  timeToMinute,
  type HoursBlock,
} from "./court-model";

const block = (patch: Partial<HoursBlock>): HoursBlock =>
  ({
    id: "b",
    weekday: 1,
    startsAtMinute: 420,
    endsAtMinute: 1320,
    mode: "open",
    ...patch,
  }) as HoursBlock;

describe("court hours", () => {
  it("turns minutes into times and back, midnight closing the day", () => {
    expect(minuteToTime(420)).toBe("07:00");
    expect(minuteToTime(1440)).toBe("00:00");
    expect(timeToMinute("07:30")).toBe(450);
    expect(timeToMinute("00:00", true)).toBe(1440);
    expect(timeToMinute("00:00")).toBe(0);
  });

  it("summarises the open days and the widest window", () => {
    expect(hoursSummary([])).toBe("No weekly hours");
    expect(
      hoursSummary(
        [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
          block({ id: `${weekday}`, weekday }),
        ),
      ),
    ).toBe("Every day · 7 AM–10 PM");
    expect(hoursSummary([block({ mode: "blocked" })])).toBe("No weekly hours");
  });

  it("names windows that end before they start or overlap", () => {
    expect(hoursProblems([block({ endsAtMinute: 400 })])).toEqual([
      "Monday: each window has to end after it starts.",
    ]);
    expect(
      hoursProblems([
        block({ id: "a" }),
        block({ id: "b", startsAtMinute: 600, endsAtMinute: 700 }),
      ]),
    ).toEqual(["Monday: two windows overlap."]);
    expect(hoursProblems([block({})])).toEqual([]);
  });

  it("sends hours without local ids and sees only real changes", () => {
    expect(hoursInput([block({ id: "draft-1" })])).toEqual([
      { weekday: 1, startsAtMinute: 420, endsAtMinute: 1320, mode: "open" },
    ]);
    expect(hoursChanged([block({ id: "a" })], [block({ id: "b" })])).toBe(
      false,
    );
    expect(hoursChanged([block({})], [block({ startsAtMinute: 480 })])).toBe(
      true,
    );
  });

  it("reads booking lengths in minutes, sorted and once each", () => {
    expect(parseLengths("90, 60,60 x 120")).toEqual([60, 90, 120]);
    expect(parseLengths("")).toEqual([]);
  });

  it("names the court and its time zone for Ask Duna", () => {
    expect(
      availabilityPrompt(
        " Block Monday 9 to noon ",
        "Championship Court",
        "America/Los_Angeles",
      ),
    ).toBe(
      "Block Monday 9 to noon\n\nFor Championship Court (America/Los_Angeles).",
    );
  });

  it("asks for dates in order and a reason before closing a court", () => {
    const ok = {
      startDate: "2026-12-01",
      startTime: "09:00",
      endDate: "2026-12-01",
      endTime: "17:00",
      reason: "Net maintenance",
    };
    expect(closureProblem(ok)).toBeUndefined();
    expect(closureProblem({ ...ok, endTime: "08:00" })).toMatch(/end after/);
    expect(closureProblem({ ...ok, reason: " " })).toMatch(/Say why/);
    expect(closureProblem({ ...ok, startDate: null })).toMatch(/Choose/);
  });
});
