/**
 * Schema: location-aware arrival (owner: ARRIVAL). The Player app notices
 * someone has arrived and offers to check them in; coaches and directors see
 * who is on the way (docs/product/arrival.md). Additive only.
 *
 * Nothing here holds a coordinate. What is kept:
 *
 * - `location_preferences`: a person's three switches (arrival check-in,
 *   share my ETA, nearby suggestions). No row means nothing is on: location
 *   is opt-in. `updated_by_person_id` says who last changed them (the person
 *   or a guardian).
 * - `arrival_etas`: the latest "on the way, about N minutes" or "arrived"
 *   of one person for one commitment. One row per person per commitment,
 *   overwritten in place, deleted when the commitment ends (`expires_at`).
 * - `nearby_areas`: the latest city-sized area (a 0.25 degree cell, about
 *   25 km) of a person who turned nearby suggestions on, and the last area
 *   Duna told them about. One row per person, overwritten in place.
 *
 * - `arrival_activity_updates`: what the coach's Lock Screen summary last
 *   said for a session and when, so it is updated at most about once a
 *   minute. Counts only; deleted with the session's ETAs.
 *
 * The one lasting arrival fact is the check-in itself: `check_ins.method =
 * 'arrival'` with its time and place id (../schema/check-in.ts).
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  pgTable,
  smallint,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people } from "../schema";
import { at, createdAtColumn, oneOf, updatedAtColumn } from "./_columns";

export const arrivalEtaStatuses = ["on-the-way", "arrived"] as const;

/** The commitments an ETA can be for (a coach's own arrival has none). */
export const arrivalEtaTargetKinds = [
  "catalog-session",
  "session",
  "court-booking",
  "match",
] as const;

export const locationPreferences = pgTable("location_preferences", {
  personId: uuid("person_id")
    .primaryKey()
    .references(() => people.id, { onDelete: "cascade" }),
  /** Offer to check me in when I arrive. */
  arrivalCheckIn: boolean("arrival_check_in").notNull().default(false),
  /** Tell my coach, the desk and my guardian that I am on the way. */
  shareEta: boolean("share_eta").notNull().default(false),
  /** Games, open play and events near where I am. */
  nearbySuggestions: boolean("nearby_suggestions").notNull().default(false),
  updatedByPersonId: uuid("updated_by_person_id").references(() => people.id, {
    onDelete: "set null",
  }),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
});

export const arrivalEtas = pgTable(
  "arrival_etas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    targetKind: varchar("target_kind", { length: 24 }).notNull(),
    targetId: uuid("target_id").notNull(),
    status: varchar("status", { length: 12 }).notNull(),
    /** A bucket (5, 10, 15, 20, 30, 45, 60), never an exact figure. */
    etaMinutes: smallint("eta_minutes"),
    reportedAt: at("reported_at").notNull(),
    /** When the commitment ends: the row is deleted from then on. */
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("arrival_eta_person_target_unique").on(
      table.personId,
      table.targetKind,
      table.targetId,
    ),
    index("arrival_eta_target_idx").on(
      table.organizationId,
      table.targetKind,
      table.targetId,
    ),
    index("arrival_eta_expires_idx").on(table.expiresAt),
    check("arrival_eta_status_valid", oneOf(table.status, arrivalEtaStatuses)),
    check(
      "arrival_eta_target_kind_valid",
      oneOf(table.targetKind, arrivalEtaTargetKinds),
    ),
    check(
      "arrival_eta_minutes_valid",
      sql`(${table.status} = 'arrived' AND ${table.etaMinutes} IS NULL) OR (${table.status} = 'on-the-way' AND ${table.etaMinutes} IN (5, 10, 15, 20, 30, 45, 60))`,
    ),
  ],
);

export const nearbyAreas = pgTable(
  "nearby_areas",
  {
    personId: uuid("person_id")
      .primaryKey()
      .references(() => people.id, { onDelete: "cascade" }),
    /** `<lat>:<lng>` of the cell's south-west corner in quarter degrees. */
    cell: varchar("cell", { length: 16 }).notNull(),
    reportedAt: at("reported_at").notNull(),
    /** The last area a "you're in a new place" notice was about. */
    notifiedCell: varchar("notified_cell", { length: 16 }),
    /** The person's local day of that notice. */
    notifiedOn: date("notified_on", { mode: "string" }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check(
      "nearby_area_cell_shape",
      sql`${table.cell} ~ '^-?[0-9]{1,3}:-?[0-9]{1,3}$'`,
    ),
  ],
);

export const arrivalActivityUpdates = pgTable(
  "arrival_activity_updates",
  {
    targetKind: varchar("target_kind", { length: 24 }).notNull(),
    targetId: uuid("target_id").notNull(),
    here: smallint("here").notNull(),
    nextMinutes: smallint("next_minutes"),
    sentAt: at("sent_at").notNull(),
    expiresAt: at("expires_at").notNull(),
  },
  (table) => [
    uniqueIndex("arrival_activity_update_target_unique").on(
      table.targetKind,
      table.targetId,
    ),
    index("arrival_activity_update_expires_idx").on(table.expiresAt),
  ],
);
