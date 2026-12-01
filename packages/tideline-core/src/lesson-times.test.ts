import { describe, expect, it } from "vitest";
import {
  ANY_COACH,
  lessonButton,
  lessonCoaches,
  lessonDayLabel,
  lessonDays,
  lessonStep,
  lessonSummary,
  lessonTimeLabel,
  lessonTimesOn,
  reconcileLessonSelection,
  requestedCoach,
  type LessonTime,
} from "./lesson-times";

const ana = { personId: "ana", displayName: "Ana Costa" };
const ben = { personId: "ben", displayName: "Ben Ito" };
const cy = { personId: "cy", displayName: "Cy Lund" };
const time = (
  localDate: string,
  localTime: string,
  coachPersonIds: readonly string[],
): LessonTime => ({
  startsAt: `${localDate}T${localTime}:00.000Z`,
  endsAt: `${localDate}T${localTime}:59.000Z`,
  localDate,
  localTime,
  coachPersonIds,
});
const times = [
  time("2026-12-06", "16:00", ["ben"]),
  time("2026-12-05", "09:00", ["ana", "ben"]),
  time("2026-12-05", "08:00", ["ana"]),
];

describe("the coach, day and time of a lesson", () => {
  it("offers only coaches the server gave a time for, in its order", () => {
    expect(lessonCoaches({ coaches: [ana, ben, cy], times })).toEqual([
      { ...ana, openTimes: 2 },
      { ...ben, openTimes: 2 },
    ]);
  });

  it("narrows days by coach and times by day, soonest first", () => {
    expect(lessonDays(times, "ana")).toEqual([
      { localDate: "2026-12-05", openTimes: 2 },
    ]);
    expect(lessonDays(times, ANY_COACH).map((day) => day.localDate)).toEqual([
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(lessonDays(times, undefined)).toEqual([]);
    expect(
      lessonTimesOn(times, { coach: "ana", localDate: "2026-12-05" }).map(
        (entry) => entry.localTime,
      ),
    ).toEqual(["08:00", "09:00"]);
    expect(
      lessonTimesOn(times, { coach: "ben", localDate: "2026-12-05" }).map(
        (entry) => entry.localTime,
      ),
    ).toEqual(["09:00"]);
  });

  it("drops a day or time the new coach, or a refresh, no longer offers", () => {
    const chosen = {
      coach: "ana",
      localDate: "2026-12-05",
      startsAt: "2026-12-05T08:00:00.000Z",
    };
    expect(reconcileLessonSelection(times, chosen)).toEqual(chosen);
    // Ben has that day but not 08:00.
    expect(
      reconcileLessonSelection(times, { ...chosen, coach: "ben" }),
    ).toEqual({ coach: "ben", localDate: "2026-12-05" });
    // The time was taken while the screen was open.
    expect(reconcileLessonSelection(times.slice(0, 2), chosen)).toEqual({
      coach: "ana",
      localDate: "2026-12-05",
    });
    // The coach has nothing left at all.
    expect(reconcileLessonSelection(times, { coach: "cy" })).toEqual({});
  });

  it("the button names the first choice still missing and leads to it", () => {
    expect(lessonStep({})).toBe("coach");
    expect(lessonButton({})).toEqual({
      label: "Choose a coach to continue",
      ready: false,
      target: "coach",
    });
    expect(lessonButton({ coach: "ana" }).target).toBe("day");
    expect(lessonButton({ coach: "ana", localDate: "2026-12-05" }).label).toBe(
      "Choose a time to continue",
    );
    expect(
      lessonButton({
        coach: ANY_COACH,
        localDate: "2026-12-05",
        startsAt: "2026-12-05T08:00:00.000Z",
      }),
    ).toEqual({ label: "Book this time", ready: true });
  });

  it("asks the server for a coach only when one was chosen", () => {
    expect(requestedCoach({ coach: ANY_COACH })).toBeUndefined();
    expect(requestedCoach({ coach: "ana" })).toBe("ana");
  });

  it("writes the club's own date and wall time", () => {
    expect(lessonDayLabel("2026-12-05")).toBe("Sat, Dec 5");
    expect(lessonTimeLabel("09:00")).toBe("9:00 AM");
    expect(lessonTimeLabel("00:30")).toBe("12:30 AM");
    expect(lessonTimeLabel("12:00")).toBe("12:00 PM");
    expect(lessonTimeLabel("17:30")).toBe("5:30 PM");
    expect(lessonSummary({ time: times[1]!, coachName: "Ana Costa" })).toBe(
      "Sat, Dec 5 at 9:00 AM with Ana Costa",
    );
  });
});
