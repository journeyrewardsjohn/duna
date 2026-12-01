import { describe, expect, it } from "vitest";
import { headlineText, resultHeadline } from "./headline";
import type { DiscoverResults, ResultRow } from "./results";
import { DEFAULT_DISCOVER_STATE, type DiscoverState } from "./search-state";

function row(id: string, kind: ResultRow["kind"]): ResultRow {
  return {
    id,
    kind,
    kindLabel: kind,
    title: id,
    href: `/${id}`,
    place: "",
    live: false,
  };
}

function results(
  partial: Partial<DiscoverResults> & Pick<DiscoverResults, "whereText">,
): DiscoverResults {
  return {
    days: [],
    places: [],
    count: 0,
    radiusAutomatic: true,
    nearby: [],
    ...partial,
  };
}

const near: DiscoverState = {
  ...DEFAULT_DISCOVER_STATE,
  where: { kind: "place", label: "Hermosa", latitude: 1, longitude: 2 },
};

describe("resultHeadline", () => {
  it("counts games with when and where", () => {
    const text = headlineText(
      resultHeadline(
        { ...near, when: { kind: "preset", preset: "tonight" } },
        results({
          whereText: "Hermosa Beach",
          days: [
            { date: "2026-12-01", label: "Today", rows: [row("a", "open")] },
            {
              date: "2026-12-02",
              label: "Tomorrow",
              rows: [row("b", "clinic")],
            },
          ],
        }),
      ),
    );
    expect(text).toBe("2 games tonight near Hermosa Beach");
  });

  it("says one game, and the daypart in words", () => {
    const text = headlineText(
      resultHeadline(
        { ...near, when: { kind: "preset", preset: "week" }, time: "evening" },
        results({
          whereText: "Hermosa Beach",
          days: [{ date: "d", label: "Today", rows: [row("a", "open")] }],
        }),
      ),
    );
    expect(text).toBe("1 game this week, in the evenings near Hermosa Beach");
  });

  it("names the places found when there are no games", () => {
    const parts = resultHeadline(
      DEFAULT_DISCOVER_STATE,
      results({
        whereText: "Anywhere",
        places: [
          row("v1", "court"),
          row("v2", "court"),
          row("c", "club"),
          row("t", "coach"),
        ],
      }),
    );
    expect(headlineText(parts)).toBe(
      "2 places to play, 1 club and 1 coach on Duna",
    );
    expect(parts.filter((part) => typeof part !== "string")).toHaveLength(3);
  });

  it("says no games for a time, even with places nearby", () => {
    expect(
      headlineText(
        resultHeadline(
          { ...near, when: { kind: "preset", preset: "tonight" } },
          results({ whereText: "Hermosa", places: [row("v", "court")] }),
        ),
      ),
    ).toBe("No games tonight near Hermosa");
  });

  it("is honest when nothing matches", () => {
    expect(
      headlineText(resultHeadline(near, results({ whereText: "Qzxv Lagoon" }))),
    ).toBe("No games near Qzxv Lagoon");
  });
});
