/**
 * One-off, idempotent repair of BVBInfo imported matches after the match id
 * became stable (season, tournament, date, round, sorted player ids; no score,
 * no side). Not a migration: run it by hand once after the importer change is
 * deployed, then again if you want to confirm it reports nothing to do.
 *
 *   DATABASE_URL=… pnpm --filter @duna/api exec tsx scripts/repair-bvbinfo-match-ids.ts          # dry run
 *   DATABASE_URL=… pnpm --filter @duna/api exec tsx scripts/repair-bvbinfo-match-ids.ts --apply  # write
 *
 * For every bvbinfo `imported_matches` row it recomputes the id, keeps one row
 * per id (an approved row first, otherwise the newest) under that id, and marks
 * the rest `import_state = 'duplicate'` with `possible_duplicate_of_id`. Rows
 * are never deleted, and approved rows' canonical links are never changed.
 */
import { getDatabase, importedMatches, importSources } from "@duna/db";
import { eq, sql } from "drizzle-orm";
import {
  planBvbInfoMatchRepair,
  type BvbInfoRepairAction,
  type BvbInfoStoredMatch,
} from "../src/sand-data/bvbinfo-match-repair";

const apply = process.argv.includes("--apply");
const database = getDatabase();

const source = await database.query.importSources.findFirst({
  where: eq(importSources.slug, "bvbinfo"),
});
if (!source) {
  console.log("No bvbinfo source row; nothing to repair.");
  process.exit(0);
}

const stored = await database
  .select({
    id: importedMatches.id,
    externalMatchId: importedMatches.externalMatchId,
    importState: importedMatches.importState,
    canonicalMatchId: importedMatches.canonicalMatchId,
    possibleDuplicateOfId: importedMatches.possibleDuplicateOfId,
    updatedAt: importedMatches.updatedAt,
    title: importedMatches.title,
    roundLabel: importedMatches.roundLabel,
    playedAt: importedMatches.playedAt,
    season: sql<string | null>`${importedMatches.rawPayload}->>'season'`,
    participants: importedMatches.participants,
  })
  .from(importedMatches)
  .where(eq(importedMatches.sourceId, source.id));

const rows: BvbInfoStoredMatch[] = stored.map((row) => ({
  id: row.id,
  externalMatchId: row.externalMatchId,
  importState: row.importState,
  canonicalMatchId: row.canonicalMatchId,
  possibleDuplicateOfId: row.possibleDuplicateOfId,
  updatedAt: row.updatedAt,
  title: row.title,
  roundLabel: row.roundLabel,
  playedAt: row.playedAt,
  season: row.season,
  playerIds: row.participants.map(
    (participant) => participant.externalPersonId,
  ),
}));

const plan = planBvbInfoMatchRepair(rows);
const counts = { rename: 0, duplicate: 0, restore: 0 };
for (const group of plan.groups) {
  for (const action of group.actions) counts[action.kind] += 1;
}
console.log(
  JSON.stringify(
    {
      mode: apply ? "apply" : "dry-run",
      rows: plan.rows,
      groupsToChange: plan.groups.length,
      groupsWithDuplicates: plan.groupsWithDuplicates,
      actions: counts,
      skipped: plan.skipped.length,
      skippedSample: plan.skipped.slice(0, 10),
    },
    null,
    2,
  ),
);

function statement(action: BvbInfoRepairAction) {
  // updatedAt is left alone on purpose: it picks the keeper, and keeping it
  // stable is what makes a second run a no-op.
  if (action.kind === "rename") {
    return database
      .update(importedMatches)
      .set({ externalMatchId: action.externalMatchId })
      .where(eq(importedMatches.id, action.rowId));
  }
  if (action.kind === "duplicate") {
    return database
      .update(importedMatches)
      .set({
        importState: "duplicate",
        possibleDuplicateOfId: action.duplicateOfId,
      })
      .where(eq(importedMatches.id, action.rowId));
  }
  return database
    .update(importedMatches)
    .set({ importState: "staged", possibleDuplicateOfId: null })
    .where(eq(importedMatches.id, action.rowId));
}

if (!apply) {
  console.log("Dry run only. Re-run with --apply to write these changes.");
  process.exit(0);
}

let written = 0;
for (const group of plan.groups) {
  const [first, ...rest] = group.actions.map(statement);
  if (first) await database.batch([first, ...rest]);
  written += group.actions.length;
}
console.log(`Applied ${written} changes.`);
