import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const directory = new URL("../drizzle/", import.meta.url);
const tag = "0148_rating_onboarding";

async function apply(pg: PGlite, source: string): Promise<void> {
  for (const statement of source.split("--> statement-breakpoint")) {
    if (statement.trim()) await pg.exec(statement);
  }
}

// The old amateur / high-school answers fold into local-tournaments, and the
// old values are gone from the check constraint.
describe("rating onboarding migration", () => {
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
    await pg.exec(`
      INSERT INTO people (display_name, handle, playing_experience) VALUES
        ('A', 'a', 'amateur'),
        ('H', 'h', 'high-school'),
        ('C', 'c', 'collegiate'),
        ('N', 'n', 'not-set');
    `);
    await apply(pg, readFileSync(new URL(`${tag}.sql`, directory), "utf8"));
  }, 120_000);

  afterAll(async () => {
    await pg.close();
  });

  it("moves amateur and high-school to local-tournaments", async () => {
    const rows = await pg.query<{ handle: string; playing_experience: string }>(
      `SELECT handle, playing_experience FROM people ORDER BY handle`,
    );
    expect(rows.rows).toEqual([
      { handle: "a", playing_experience: "local-tournaments" },
      { handle: "c", playing_experience: "collegiate" },
      { handle: "h", playing_experience: "local-tournaments" },
      { handle: "n", playing_experience: "not-set" },
    ]);
  });

  it("rejects the retired values and malformed handles", async () => {
    await expect(
      pg.exec(
        `UPDATE people SET playing_experience = 'amateur' WHERE handle = 'a'`,
      ),
    ).rejects.toThrow();
    await expect(
      pg.exec(`UPDATE people SET instagram_handle = '@Bad' WHERE handle = 'a'`),
    ).rejects.toThrow();
    await pg.exec(
      `UPDATE people SET instagram_handle = 'sand.player_1', pro_tours = '[{"tourId":"avp-pro-tour","discipline":"beach"}]' WHERE handle = 'a'`,
    );
  });
});
