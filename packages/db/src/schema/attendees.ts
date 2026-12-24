/**
 * Schema: who each place on a catalog booking is for
 * (docs/product/attendees.md). A booking stays one order, one payment and
 * one fulfillment with a quantity; `catalog_booking_attendees` names the
 * places. `person_id` is set only for the buyer or a child they are the
 * verified guardian of: that person is registered as a player and cannot
 * hold a second place in the same session. Anyone else is a name.
 *
 * Tickets carry the same two facts on the ticket itself
 * (`holder_name`, `holder_person_id`).
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { catalogFulfillments, organizations, people } from "../schema";
import { createdAtColumn, updatedAtColumn } from "./_columns";

export const catalogBookingAttendees = pgTable(
  "catalog_booking_attendees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    catalogFulfillmentId: uuid("catalog_fulfillment_id")
      .notNull()
      .references(() => catalogFulfillments.id, { onDelete: "cascade" }),
    /** 1 to the booking's quantity, in the order the buyer gave them. */
    position: integer("position").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    personId: uuid("person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("catalog_booking_attendee_place_unique").on(
      table.catalogFulfillmentId,
      table.position,
    ),
    uniqueIndex("catalog_booking_attendee_person_unique")
      .on(table.catalogFulfillmentId, table.personId)
      .where(sql`${table.personId} IS NOT NULL`),
    index("catalog_booking_attendee_person_idx").on(table.personId),
    check(
      "catalog_booking_attendee_position_valid",
      sql`${table.position} BETWEEN 1 AND 50`,
    ),
    check(
      "catalog_booking_attendee_name_filled",
      sql`char_length(${table.name}) >= 1`,
    ),
  ],
);
