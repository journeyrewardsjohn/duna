import { describe, expect, it } from "vitest";
import { proTourGroups, proTourSelectionSummary } from "./pro-tour-picker";
import { PRO_TOURS } from "./pro-tours";

describe("proTourGroups", () => {
  it("groups beach tours with the US first and folds the Beach Pro Tour levels", () => {
    const groups = proTourGroups("beach");
    expect(groups[0]?.title).toBe("United States");
    const rows = groups.flatMap((each) => each.rows);
    const bpt = rows.find((row) => row.key === "bpt");
    expect(bpt?.choices.map((choice) => choice.label)).toEqual([
      "Elite16",
      "Challenge",
      "Futures",
    ]);
    expect(bpt?.choices.map((choice) => choice.tier)).toEqual([
      "Elite",
      "Pro",
      "Development",
    ]);
    expect(rows.some((row) => row.key.startsWith("bpt-"))).toBe(false);
  });

  it("offers every tour exactly once, in both disciplines", () => {
    const offered = (["beach", "indoor"] as const).flatMap((discipline) =>
      proTourGroups(discipline).flatMap((each) =>
        each.rows.flatMap((row) => row.choices.map((choice) => choice.tourId)),
      ),
    );
    expect([...offered].sort()).toEqual(
      PRO_TOURS.map((tour) => tour.id).sort(),
    );
  });

  it("says how many are selected", () => {
    expect(proTourSelectionSummary([])).toBeNull();
    expect(proTourSelectionSummary(["avp-league", "mlv"])).toBe("2 selected");
  });
});
