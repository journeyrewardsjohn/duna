/**
 * Schema: the Duna-wide partner board for tournaments. Additive only.
 *
 * `event_partner_posts`: a player saying "I want to play this division and
 * need a partner", visible to everyone on Duna, not only the club's members.
 *
 * - With `team_entry_id` the player has already registered (paid their own
 *   spot or the whole team) and the team is waiting for a teammate. An
 *   eligible player joins it directly, as they would an open match: they
 *   take the open place on that entry (the same claim a captain's invitation
 *   uses, with the division's age, gender and rating rules checked).
 * - Without it the player is a free agent. Teaming up registers the other
 *   player with this one named as the teammate; the poster then accepts
 *   that invitation as usual.
 * - The poster may set a Duna Rating range for their partner, on top of the
 *   division's own rules. A player outside it cannot join from the board.
 * - A post ends when the poster closes it, when registration closes
 *   (`expires_at`), or when the team it belongs to has no open place left.
 *   One open post per person per division.
 *
 * Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  index,
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { divisions, people, sessions, teamEntries } from "../schema";
import { at, createdAtColumn, oneOf, updatedAtColumn } from "./_columns";

export const partnerPostStatuses = [
  "open",
  "filled",
  "closed",
  "expired",
] as const;

export const eventPartnerPosts = pgTable(
  "event_partner_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id")
      .notNull()
      .references(() => divisions.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** The poster's registered team that is waiting for a teammate. */
    teamEntryId: uuid("team_entry_id").references(() => teamEntries.id, {
      onDelete: "set null",
    }),
    /** The Duna Rating range the poster wants in a partner (both optional). */
    ratingMinimum: doublePrecision("rating_minimum"),
    ratingMaximum: doublePrecision("rating_maximum"),
    note: varchar("note", { length: 140 }),
    status: varchar("status", { length: 16 }).notNull().default("open"),
    /** When registration closes: the post ends then. */
    expiresAt: at("expires_at").notNull(),
    filledByPersonId: uuid("filled_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    filledAt: at("filled_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("event_partner_post_open_unique")
      .on(table.divisionId, table.personId)
      .where(sql`${table.status} = 'open'`),
    index("event_partner_post_board_idx").on(table.status, table.expiresAt),
    index("event_partner_post_session_idx").on(table.sessionId),
    check(
      "event_partner_post_status_valid",
      oneOf(table.status, partnerPostStatuses),
    ),
    check(
      "event_partner_post_range_valid",
      sql`${table.ratingMinimum} IS NULL OR ${table.ratingMaximum} IS NULL OR ${table.ratingMinimum} <= ${table.ratingMaximum}`,
    ),
  ],
);
