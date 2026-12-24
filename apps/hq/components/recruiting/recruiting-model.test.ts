import { describe, expect, it } from "vitest";
import {
  eventDays,
  playerLine,
  recruitingClasses,
  searchFromParams,
} from "./recruiting-model";

describe("recruiting in HQ", () => {
  it("turns the school year on August 1", () => {
    expect(recruitingClasses(new Date("2026-07-31T12:00:00Z"))[0]).toBe(2026);
    expect(recruitingClasses(new Date("2026-08-01T12:00:00Z"))[0]).toBe(2027);
  });

  it("reads a search from its address and drops what makes no sense", () => {
    expect(
      searchFromParams({
        q: "ave",
        program: "womens-beach",
        class: "2027,1999,x",
        position: "setter,goalkeeper",
        height: "1854",
        gpa: "9",
        show: "favorites",
        uncommitted: "1",
        page: "-3",
      }),
    ).toMatchObject({
      q: "ave",
      program: "womens-beach",
      gradYears: [2027],
      positions: ["setter"],
      minHeightMm: 1854,
      marked: true,
      uncommittedOnly: true,
      page: 0,
    });
    expect(searchFromParams({ gpa: "9" })).not.toHaveProperty("minGpa");
    expect(searchFromParams({ show: "x" })).not.toHaveProperty("listId");
  });

  it("writes only what is known about a player", () => {
    expect(playerLine({ positions: ["outside"], heightMm: 1854 })).toBe(
      `Outside hitter · 6'1"`,
    );
  });

  it("writes days across a month", () => {
    const at = (day: string) => `${day}T18:00:00Z`;
    expect(eventDays(at("2027-01-16"), at("2027-01-18"), "UTC")).toBe(
      "Jan 16 to 18",
    );
    expect(eventDays(at("2027-01-31"), at("2027-02-01"), "UTC")).toBe(
      "Jan 31 to Feb 1",
    );
  });
});
