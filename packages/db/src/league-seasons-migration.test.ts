import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const directory = new URL("../drizzle/", import.meta.url);
const tag = "0147_league_seasons";
const org = "10000000-0000-4000-8000-000000000001";
const program = "20000000-0000-4000-8000-000000000001";
const open = "30000000-0000-4000-8000-000000000001";
const withEntry = "30000000-0000-4000-8000-000000000002";
const person = "40000000-0000-4000-8000-000000000001";

async function apply(pg: PGlite, source: string): Promise<void> {
  for (const statement of source.split("--> statement-breakpoint")) {
    if (statement.trim()) await pg.exec(statement);
  }
}

// A single-session league (program kind 'league') becomes a season; the old
// session is closed unless someone is still entered in it.
describe("league seasons migration", () => {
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
      INSERT INTO organizations (id, slug, name, currency, timezone)
        VALUES ('${org}', 'club', 'Club', 'USD', 'America/Los_Angeles');
      INSERT INTO people (id, display_name, handle) VALUES ('${person}', 'P', 'p');
      INSERT INTO programs (id, organization_id, slug, title, kind, status)
        VALUES ('${program}', '${org}', 'south-bay', 'South Bay', 'league', 'registration-open');
      INSERT INTO sessions (id, program_id, title, slug, starts_at, ends_at, timezone, status, capacity)
        VALUES
          ('${open}', '${program}', 'Tuesday League', 'tuesday-league', '2026-06-03T01:00:00Z', '2026-06-03T04:00:00Z', 'America/Los_Angeles', 'registration-open', 16),
          ('${withEntry}', '${program}', 'Thursday League', 'thursday-league', '2026-06-05T01:00:00Z', '2026-06-05T04:00:00Z', 'America/Los_Angeles', 'live', 16);
      INSERT INTO event_blueprints (session_id, recurrence)
        VALUES ('${open}', '{"interval":"weekly","days":[{"day":"tuesday","startsAt":"18:00","endsAt":"21:00"}],"substitutesAllowed":true,"substituteApprovalRequired":true,"teamAssignment":"signup"}');
      INSERT INTO divisions (session_id, name, discipline, capacity, maximum_teams, entry_fee_minor, currency, price_basis)
        VALUES ('${open}', 'Coed', 'beach-2s', 16, 8, 12000, 'USD', 'per-team');
      INSERT INTO registrations (session_id, person_id, status, eligibility_decision)
        VALUES ('${withEntry}', '${person}', 'confirmed', '{}');
    `);
    await apply(pg, readFileSync(new URL(`${tag}.sql`, directory), "utf8"));
  }, 120_000);

  afterAll(async () => {
    await pg.close();
  });

  it("makes one one-week season per legacy league with its divisions", async () => {
    const seasons = await pg.query<{
      legacy_session_id: string;
      slug: string;
      status: string;
      weeks: number;
      current_week: number;
      starts_on: string;
      nights: unknown;
      price_minor: string;
      price_basis: string;
    }>(
      `SELECT legacy_session_id, slug, status, weeks, current_week, starts_on::text, nights, price_minor, price_basis FROM league_seasons ORDER BY slug`,
    );
    expect(seasons.rows).toHaveLength(2);
    const [thursday, tuesday] = seasons.rows;
    expect(tuesday).toMatchObject({
      legacy_session_id: open,
      slug: "tuesday-league",
      status: "registration-open",
      weeks: 1,
      current_week: 0,
      starts_on: "2026-06-02",
      nights: [{ weekday: 2, startsAt: "18:00", endsAt: "21:00" }],
      price_basis: "team",
    });
    expect(Number(tuesday!.price_minor)).toBe(12000);
    expect(thursday).toMatchObject({ status: "in-season", current_week: 1 });
    const divisions = await pg.query<{
      name: string;
      max_teams: number | null;
    }>(
      `SELECT d.name, d.max_teams FROM league_divisions d JOIN league_seasons s ON s.id = d.season_id ORDER BY s.slug`,
    );
    expect(divisions.rows).toEqual([
      { name: "Open", max_teams: null },
      { name: "Coed", max_teams: 8 },
    ]);
  });

  it("closes the old session only when nobody is entered in it", async () => {
    const sessions = await pg.query<{ id: string; status: string }>(
      `SELECT id, status FROM sessions ORDER BY slug`,
    );
    expect(sessions.rows).toEqual([
      { id: withEntry, status: "live" },
      { id: open, status: "cancelled" },
    ]);
  });
});
