/**
 * What migration 0167 promises the services: dated rosters never overlap,
 * a jersey has one owner at a time, and one order may pay for several teams.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";

const { pg } = createCatalogTestDatabase();
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const host = id(1);
const director = id(2);
const player = id(3);
const other = id(4);
const team = id(5);
const event = id(6);
const order = id(7);

const spell = (
  person: string,
  from: string,
  to: string | null,
  jersey: number | null = null,
) =>
  pg.query(
    `INSERT INTO club_team_members (organization_id, team_id, person_id, started_on, ended_on, jersey_number) VALUES ($1, $2, $3, $4, $5, $6)`,
    [host, team, person, from, to, jersey],
  );

beforeAll(async () => {
  await applyAllMigrations(pg);
  await pg.exec(`
    INSERT INTO organizations (id, slug, name) VALUES ('${host}', 'host', 'Host');
    INSERT INTO people (id, display_name, handle) VALUES ('${director}', 'Director', 'director'), ('${player}', 'Player', 'player'), ('${other}', 'Other', 'other');
    INSERT INTO club_teams (id, organization_id, name, discipline) VALUES ('${team}', '${host}', '16 Gold', 'indoor');
    INSERT INTO event_types (id, organization_id, title, kind, duration_minutes, capacity) VALUES ('${id(20)}', '${host}', 'Open', 'tournament', 600, 48);
    INSERT INTO sessions (id, event_type_id, title, slug, starts_at, ends_at, timezone, capacity, status)
      VALUES ('${event}', '${id(20)}', 'Open', 'open', now() + interval '10 days', now() + interval '11 days', 'UTC', 48, 'registration-open');
    INSERT INTO orders (id, organization_id, buyer_person_id, status, subtotal_minor, total_minor, currency, idempotency_key)
      VALUES ('${order}', '${host}', '${director}', 'pending', 90000, 90000, 'USD', 'k1');
  `);
}, 120_000);

describe("club team rosters", () => {
  it("keeps a player's spells apart and lets them return", async () => {
    await spell(player, "2025-09-01", "2026-06-01", 7);
    await spell(player, "2026-09-01", null, 7);
    await expect(spell(player, "2026-10-01", null)).rejects.toThrow(
      /no_overlap/,
    );
  });

  it("gives a jersey to one player at a time", async () => {
    await expect(spell(other, "2026-09-02", null, 7)).rejects.toThrow(
      /jersey_free/,
    );
    await spell(other, "2026-06-01", "2026-09-01", 7);
  });
});

describe("club entries", () => {
  it("confirms every team one order pays for", async () => {
    for (const n of [31, 32, 33]) {
      await pg.query(
        `INSERT INTO registrations (id, session_id, person_id, status, order_id, hold_expires_at, entered_by_club, eligibility_decision) VALUES ($1, $2, $3, 'pending', $4, now() + interval '30 minutes', true, '{"status":"eligible"}')`,
        [id(n), event, director, order],
      );
    }
    await pg.query(
      `SELECT duna_project_order_payment($1, 'pi_test', 'ch_test', now(), 'trace')`,
      [order],
    );
    const { rows } = await pg.query<{ status: string }>(
      `SELECT status FROM registrations WHERE order_id = $1`,
      [order],
    );
    expect(rows.map((row) => row.status)).toEqual([
      "confirmed",
      "confirmed",
      "confirmed",
    ]);
  });

  it("still lets the director register to play", async () => {
    const own = id(8);
    await pg.query(
      `INSERT INTO orders (id, organization_id, buyer_person_id, status, subtotal_minor, total_minor, currency, idempotency_key) VALUES ($1, $2, $3, 'pending', 0, 0, 'USD', 'k2')`,
      [own, host, director],
    );
    const { rows } = await pg.query<{
      registration_id: string;
      result_status: string;
    }>(
      `SELECT * FROM duna_hold_session_registration($1, NULL, $2, $2, $3, now() + interval '30 minutes', '{"status":"eligible"}'::jsonb, 1, 'trace', NULL)`,
      [event, director, own],
    );
    expect(rows[0]?.result_status).toBe("pending");
    expect([id(31), id(32), id(33)]).not.toContain(rows[0]?.registration_id);
  });
});
