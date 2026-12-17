import { bvbInfoMatchId } from "./sources";

/**
 * Pure planner for the one-off BVBInfo match id repair
 * (`packages/api/scripts/repair-bvbinfo-match-ids.ts`). Old ids hashed the
 * score, the result letter and the page owner's side, so one match could exist
 * several times. This groups stored rows by the stable id, keeps one per
 * group and marks the others as duplicates. It never deletes and never
 * changes an approved row's canonical link.
 */

export interface BvbInfoStoredMatch {
  readonly id: string;
  readonly externalMatchId: string;
  readonly importState: string;
  readonly canonicalMatchId: string | null;
  readonly possibleDuplicateOfId: string | null;
  readonly updatedAt: Date;
  readonly title: string;
  readonly roundLabel: string | null;
  readonly playedAt: Date | null;
  readonly season: string | null;
  readonly playerIds: readonly string[];
}

export type BvbInfoRepairAction =
  | {
      readonly kind: "rename";
      readonly rowId: string;
      readonly externalMatchId: string;
    }
  | {
      readonly kind: "duplicate";
      readonly rowId: string;
      readonly duplicateOfId: string;
    }
  | {
      /** A keeper wrongly parked as a duplicate; the next import re-evaluates it. */
      readonly kind: "restore";
      readonly rowId: string;
    };

export interface BvbInfoRepairPlan {
  /** Actions per group, in the order they must run (renames free ids first). */
  readonly groups: readonly {
    readonly newId: string;
    readonly keeperId: string;
    readonly actions: readonly BvbInfoRepairAction[];
  }[];
  readonly skipped: readonly {
    readonly rowId: string;
    readonly reason: string;
  }[];
  readonly rows: number;
  readonly groupsWithDuplicates: number;
}

export function stableBvbInfoIdForRow(row: BvbInfoStoredMatch): string | null {
  if (!row.playedAt || row.playerIds.length !== 4) return null;
  const date = row.playedAt.toISOString().slice(0, 10);
  return bvbInfoMatchId({
    season: row.season ?? date.slice(0, 4),
    tournamentName: row.title,
    tournamentDate: date,
    roundLabel: row.roundLabel ?? "",
    playerIds: row.playerIds,
  });
}

function keeperOrder(
  left: BvbInfoStoredMatch,
  right: BvbInfoStoredMatch,
  newId: string,
): number {
  const approved =
    Number(right.importState === "approved") -
    Number(left.importState === "approved");
  if (approved !== 0) return approved;
  const newest = right.updatedAt.getTime() - left.updatedAt.getTime();
  if (newest !== 0) return newest;
  const holdsId =
    Number(right.externalMatchId === newId) -
    Number(left.externalMatchId === newId);
  return holdsId !== 0 ? holdsId : left.id.localeCompare(right.id);
}

export function planBvbInfoMatchRepair(
  rows: readonly BvbInfoStoredMatch[],
): BvbInfoRepairPlan {
  const byNewId = new Map<string, BvbInfoStoredMatch[]>();
  const skipped: { rowId: string; reason: string }[] = [];
  for (const row of rows) {
    const newId = stableBvbInfoIdForRow(row);
    if (!newId) {
      skipped.push({
        rowId: row.id,
        reason: "missing date or not exactly four players",
      });
      continue;
    }
    byNewId.set(newId, [...(byNewId.get(newId) ?? []), row]);
  }
  const groups: {
    newId: string;
    keeperId: string;
    actions: BvbInfoRepairAction[];
  }[] = [];
  let groupsWithDuplicates = 0;
  for (const [newId, members] of byNewId) {
    if (members.filter((row) => row.importState === "approved").length > 1) {
      for (const row of members) {
        skipped.push({
          rowId: row.id,
          reason: "several approved rows for one match; review by hand",
        });
      }
      continue;
    }
    const [keeper, ...others] = [...members].sort((left, right) =>
      keeperOrder(left, right, newId),
    );
    if (!keeper) continue;
    const actions: BvbInfoRepairAction[] = [];
    // Another row (not the keeper) may already sit on the new id; move it
    // aside first so the unique (source, external id) index stays satisfied.
    const occupant = others.find((row) => row.externalMatchId === newId);
    if (occupant) {
      actions.push({
        kind: "rename",
        rowId: occupant.id,
        externalMatchId: `${newId}~duplicate~${occupant.id}`,
      });
    }
    if (keeper.externalMatchId !== newId) {
      actions.push({
        kind: "rename",
        rowId: keeper.id,
        externalMatchId: newId,
      });
    }
    if (keeper.importState === "duplicate") {
      actions.push({ kind: "restore", rowId: keeper.id });
    }
    for (const row of others) {
      if (
        row.importState === "approved" ||
        (row.importState === "duplicate" &&
          row.possibleDuplicateOfId === keeper.id)
      ) {
        continue;
      }
      actions.push({
        kind: "duplicate",
        rowId: row.id,
        duplicateOfId: keeper.id,
      });
    }
    if (others.length > 0) groupsWithDuplicates += 1;
    if (actions.length > 0) {
      groups.push({ newId, keeperId: keeper.id, actions });
    }
  }
  return { groups, skipped, rows: rows.length, groupsWithDuplicates };
}
