import { describe, expect, it } from "vitest";
import {
  planBvbInfoMatchRepair,
  type BvbInfoStoredMatch,
} from "./bvbinfo-match-repair";
import { bvbInfoMatchId } from "./sources";

const base = {
  season: "2024",
  tournamentName: "AVP Manhattan Beach Open",
  tournamentDate: "2024-08-18",
  roundLabel: "Final",
};

describe("BVBInfo stable match id", () => {
  it("ignores which player's page it was read from", () => {
    const ids = [
      ["1", "2", "3", "4"],
      ["2", "1", "4", "3"],
      ["3", "4", "1", "2"],
    ].map((playerIds) => bvbInfoMatchId({ ...base, playerIds }));
    expect(new Set(ids).size).toBe(1);
  });

  it("separates different rounds, dates and rosters", () => {
    const players = ["1", "2", "3", "4"];
    const id = bvbInfoMatchId({ ...base, playerIds: players });
    expect(
      bvbInfoMatchId({ ...base, roundLabel: "Semifinal", playerIds: players }),
    ).not.toBe(id);
    expect(
      bvbInfoMatchId({
        ...base,
        tournamentDate: "2024-08-17",
        playerIds: players,
      }),
    ).not.toBe(id);
    expect(
      bvbInfoMatchId({ ...base, playerIds: ["1", "2", "3", "5"] }),
    ).not.toBe(id);
  });
});

function row(
  id: string,
  overrides: Partial<BvbInfoStoredMatch> = {},
): BvbInfoStoredMatch {
  return {
    id,
    externalMatchId: `old-${id}`,
    importState: "ready",
    canonicalMatchId: null,
    possibleDuplicateOfId: null,
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    title: base.tournamentName,
    roundLabel: base.roundLabel,
    playedAt: new Date("2024-08-18T12:00:00.000Z"),
    season: "2024",
    playerIds: ["1", "2", "3", "4"],
    ...overrides,
  };
}

describe("BVBInfo match repair plan", () => {
  const newId = bvbInfoMatchId({ ...base, playerIds: ["1", "2", "3", "4"] });

  it("keeps the newest row and marks the others duplicate, never deleting", () => {
    const plan = planBvbInfoMatchRepair([
      row("a"),
      row("b", {
        updatedAt: new Date("2026-02-01T00:00:00.000Z"),
        playerIds: ["2", "1", "4", "3"],
      }),
    ]);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({ newId, keeperId: "b" });
    expect(plan.groups[0]!.actions).toEqual([
      { kind: "rename", rowId: "b", externalMatchId: newId },
      { kind: "duplicate", rowId: "a", duplicateOfId: "b" },
    ]);
  });

  it("prefers an approved row and never marks it duplicate", () => {
    const plan = planBvbInfoMatchRepair([
      row("a", {
        importState: "approved",
        canonicalMatchId: "m1",
        updatedAt: new Date("2025-01-01T00:00:00.000Z"),
      }),
      row("b", { updatedAt: new Date("2026-02-01T00:00:00.000Z") }),
    ]);
    expect(plan.groups[0]!.keeperId).toBe("a");
    expect(plan.groups[0]!.actions).toContainEqual({
      kind: "duplicate",
      rowId: "b",
      duplicateOfId: "a",
    });
  });

  it("moves an occupant of the new id aside before renaming the keeper", () => {
    const plan = planBvbInfoMatchRepair([
      row("a", { externalMatchId: newId }),
      row("b", { updatedAt: new Date("2026-02-01T00:00:00.000Z") }),
    ]);
    const actions = plan.groups[0]!.actions;
    expect(actions[0]).toMatchObject({ kind: "rename", rowId: "a" });
    expect(actions[1]).toEqual({
      kind: "rename",
      rowId: "b",
      externalMatchId: newId,
    });
  });

  it("leaves a group with several approved rows to a human", () => {
    const plan = planBvbInfoMatchRepair([
      row("a", { importState: "approved" }),
      row("b", { importState: "approved" }),
    ]);
    expect(plan.groups).toHaveLength(0);
    expect(plan.skipped).toHaveLength(2);
  });

  it("is idempotent once applied", () => {
    const plan = planBvbInfoMatchRepair([
      row("b", {
        externalMatchId: newId,
        updatedAt: new Date("2026-02-01T00:00:00.000Z"),
      }),
      row("a", { importState: "duplicate", possibleDuplicateOfId: "b" }),
    ]);
    expect(plan.groups).toHaveLength(0);
  });
});
