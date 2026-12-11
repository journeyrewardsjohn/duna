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
 *   division's own rules. A player outside it asks to team up instead
 *   (`event_partner_requests`), as with an open match.
 * - Juniors post and join through a verified guardian (`posted_by_person_id`
 *   is that guardian). A junior's post pairs with juniors; an adult may team
 *   up with a junior (where the division allows both) only once the junior's
 *   guardian approves the request.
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
    /** Who wrote the post: the player, or a junior's verified guardian. */
    postedByPersonId: uuid("posted_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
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

export const partnerRequestStatuses = [
  "pending",
  "approved",
  "declined",
  "withdrawn",
  "expired",
] as const;

/**
 * `event_partner_requests`: asking to team up with a post when joining
 * directly is not allowed: the player is outside the poster's Duna Rating
 * range, or an adult is asking to team up with a junior. One request per
 * person per post, for ever (a declined player cannot ask again).
 *
 * `needs` lists why a decision is needed ("rating", "guardian"). The poster
 * decides a rating request; when the poster is a junior, or the request is
 * an adult asking to partner a junior, a verified guardian of the junior
 * decides. Approval lets the player take the place; it does not take it
 * for them.
 */
export const eventPartnerRequests = pgTable(
  "event_partner_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => eventPartnerPosts.id, { onDelete: "cascade" }),
    /** The player who would team up (a junior when a guardian asked). */
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    requestedByPersonId: uuid("requested_by_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    needs: varchar("needs", { length: 16 }).array().notNull(),
    note: varchar("note", { length: 140 }),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    decidedByPersonId: uuid("decided_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    decidedAt: at("decided_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("event_partner_request_unique").on(
      table.postId,
      table.personId,
    ),
    index("event_partner_request_post_idx").on(table.postId, table.status),
    check(
      "event_partner_request_status_valid",
      oneOf(table.status, partnerRequestStatuses),
    ),
  ],
);
