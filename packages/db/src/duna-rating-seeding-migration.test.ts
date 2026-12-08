import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const directory = new URL("../drizzle/", import.meta.url);
const tag = "0151_duna_rating_seeding_values";

async function apply(pg: PGlite, source: string): Promise<void> {
  for (const statement of source.split("--> statement-breakpoint")) {
    if (statement.trim()) await pg.exec(statement);
  }
}

describe("Duna Rating seeding values migration", () => {
  let pg: PGlite;

  beforeAll(async () => {
    pg = new PGlite({ extensions: { btree_gist, pg_trgm, pgcrypto } });
    const journal = JSON.parse(
      readFileSync(new URL("meta/_journal.json", directory), "utf8"),
    ) as { readonly entries: readonly { readonly tag: string }[] };
    const tags = journal.entries.map((entry) => entry.tag);
    expect(tags).toContain(tag);
    for (const earlier of tags.slice(0, tags.indexOf(tag))) {
      await apply(
        pg,
        readFileSync(new URL(`${earlier}.sql`, directory), "utf8"),
      );
    }
    await pg.exec(`SET session_replication_role = replica`);
    await pg.exec(`
      INSERT INTO "divisions" ("session_id", "name", "discipline", "rating_basis", "capacity", "entry_fee_minor", "currency", "settings") VALUES
        (gen_random_uuid(), 'A', 'beach-2s', 'sand-rating-best-8', 8, 0, 'USD', '{"seeding":"sand-rating-best-8","other":"keep"}'),
        (gen_random_uuid(), 'B', 'beach-2s', 'sand-rating-ttm', 8, 0, 'USD', '{"seeding":"sand-rating-ttm"}'),
        (gen_random_uuid(), 'C', 'beach-2s', 'manual', 8, 0, 'USD', '{"seeding":"manual"}'),
        (gen_random_uuid(), 'D', 'beach-2s', 'anti-sandbag', 8, 0, 'USD', '{}');
    `);
    await apply(pg, readFileSync(new URL(`${tag}.sql`, directory), "utf8"));
  }, 120_000);

  afterAll(async () => {
    await pg.close();
  });

  it("renames the stored seeding methods and leaves the rest alone", async () => {
    const rows = await pg.query<{
      name: string;
      rating_basis: string;
      settings: Record<string, string>;
    }>(`SELECT name, rating_basis, settings FROM divisions ORDER BY name`);
    expect(rows.rows).toEqual([
      {
        name: "A",
        rating_basis: "duna-rating-best-8",
        settings: { seeding: "duna-rating-best-8", other: "keep" },
      },
      {
        name: "B",
        rating_basis: "duna-rating-ttm",
        settings: { seeding: "duna-rating-ttm" },
      },
      { name: "C", rating_basis: "manual", settings: { seeding: "manual" } },
      { name: "D", rating_basis: "anti-sandbag", settings: {} },
    ]);
  });
});
