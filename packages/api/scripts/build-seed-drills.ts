/**
 * Opt-in: runs the researched drill briefs (./drill-seeds.json) through the
 * drill builder with Duna's AI and writes what it built, with the court
 * check's verdict, to ./drill-seeds.built.json for a coach to review.
 * Saves nothing to any database.
 *
 *   DUNA_DRILL_SEED_ENV_FILE=<env file with the AI gateway credential> \
 *     pnpm --filter @duna/api exec tsx scripts/build-seed-drills.ts [id ...]
 *
 * The briefs are facts about how well-known drills run, in our own words,
 * with the page each was checked against. The builder writes original
 * Duna content from them; `inspiredBy` stays with each result so a coach can
 * credit the source before anything is listed.
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  buildDrill,
  createGatewayDrillModel,
  drillModelConfigured,
} from "../src/services/training-drills";

interface Seed {
  readonly id: string;
  readonly discipline: "beach" | "indoor";
  readonly skill: string;
  readonly level: string;
  readonly players: { min: number | null; ideal: number | null };
  readonly coachFeeds: boolean | null;
  readonly description: string;
  readonly notes: readonly string[];
  readonly inspiredBy: { name: string; source: string; url: string };
}

if (process.env.DUNA_DRILL_SEED_ENV_FILE)
  process.loadEnvFile(process.env.DUNA_DRILL_SEED_ENV_FILE);
if (!drillModelConfigured())
  throw new Error(
    "Set a scoped AI Gateway credential or Vercel development OIDC token.",
  );

const file = (name: string) =>
  fileURLToPath(new URL(`./${name}`, import.meta.url));
const seeds = JSON.parse(
  await readFile(file("drill-seeds.json"), "utf8"),
) as Seed[];
const only = new Set(process.argv.slice(2));
const model = createGatewayDrillModel();
const built: unknown[] = [];

for (const seed of seeds.filter(
  (item) => only.size === 0 || only.has(item.id),
)) {
  const description = [
    `${seed.discipline === "indoor" ? "Indoor" : "Beach"} drill for ${seed.skill}, ${seed.level}.`,
    seed.description,
    seed.players.ideal ? `Best with ${seed.players.ideal} players.` : "",
    seed.coachFeeds ? "A coach feeds the ball." : "",
    ...seed.notes,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 2000);
  try {
    const result = await buildDrill(
      { description, skipQuestions: true, organizationId: "seed" },
      model,
    );
    if (result.kind !== "drill") continue;
    const { drill } = result;
    console.log(
      `${drill.validation.ok ? "ok  " : "FAIL"} ${seed.id}: ${drill.details.title} (${drill.load.touchesPerPlayer} touches each)`,
    );
    built.push({ seed: seed.id, inspiredBy: seed.inspiredBy, drill });
  } catch (error) {
    console.log(
      `ERR  ${seed.id}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
await writeFile(file("drill-seeds.built.json"), JSON.stringify(built, null, 2));
console.log(`${built.length} of ${seeds.length} built.`);
