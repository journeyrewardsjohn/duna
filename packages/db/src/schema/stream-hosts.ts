/**
 * Schema: allowed stream hosts (owner: STREAM-ALLOW). The services a pasted
 * live-stream link may come from (docs/design/duna-live-streams.md, "Pasted
 * links: allowed services"). Duna staff (Super Admin) add, deactivate and
 * remove rows in HQ; every change is also written to `audit_log`.
 *
 * - `host_pattern` is a lower-case host (`vimeo.com`) or one wildcard label
 *   (`*.cloudflarestream.com`). Links are matched by exact host, never by
 *   substring (`isAllowedStreamHost` in @duna/core).
 * - A row is never deleted: removing it stamps `removed_at` and who did it,
 *   so the history of what players could be shown stays. One live (not
 *   removed) row per pattern.
 * - The seeded rows have no `added_by_person_id`: the owner's list of
 *   30 November 2026, written by the migration.
 *
 * Additive only. Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { people } from "../schema";
import { at, oneOf, updatedAtColumn } from "./_columns";

export const streamHostPlayModes = ["embed", "open-outside"] as const;

export const streamAllowedHosts = pgTable(
  "stream_allowed_hosts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostPattern: varchar("host_pattern", { length: 255 }).notNull(),
    /** The service's name in "accepted services" (several hosts share one). */
    displayName: varchar("display_name", { length: 60 }).notNull(),
    playMode: varchar("play_mode", { length: 16 }).notNull(),
    /** `https://host/path/{id}`; required when the service embeds. */
    embedTemplate: varchar("embed_template", { length: 300 }),
    active: boolean("active").notNull().default(true),
    addedByPersonId: uuid("added_by_person_id").references(() => people.id),
    addedAt: at("added_at").notNull().defaultNow(),
    removedByPersonId: uuid("removed_by_person_id").references(() => people.id),
    removedAt: at("removed_at"),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("stream_allowed_hosts_live_pattern_unique")
      .on(table.hostPattern)
      .where(sql`${table.removedAt} IS NULL`),
    index("stream_allowed_hosts_active_idx").on(table.active),
    check(
      "stream_allowed_hosts_play_mode_check",
      oneOf(table.playMode, streamHostPlayModes),
    ),
    check(
      "stream_allowed_hosts_pattern_lower_check",
      sql`${table.hostPattern} = lower(${table.hostPattern})`,
    ),
    check(
      "stream_allowed_hosts_embed_template_check",
      sql`${table.playMode} <> 'embed' OR ${table.embedTemplate} IS NOT NULL`,
    ),
    check(
      "stream_allowed_hosts_removed_check",
      sql`${table.removedAt} IS NULL OR ${table.active} = false`,
    ),
  ],
);
