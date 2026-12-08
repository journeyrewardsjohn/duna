/**
 * Schema: staff profiles (owner: STAFF-PROFILE). A team member's own face at
 * the club: their photo, the photos and short clips of them playing or
 * coaching, and the Duna player profile they connected (rules in
 * packages/api/src/services/staff-profiles).
 *
 * - `organization_staff_media`: one item in a member's gallery, or their
 *   photo (`portrait`, at most one current per member). Each item points at
 *   the club media library row (`organization_brand_assets`) that holds the
 *   file, so the club can reuse it. Removing an item stamps `removed_at` here
 *   only: the library row and the file stay, and a site using them keeps
 *   working.
 * - `organization_staff_player_links`: the player profile a member showed on
 *   their staff profile. Linked at once when it is the same person; otherwise
 *   a pending invitation (a hashed one-time token) that only the player
 *   account itself can confirm.
 *
 * Additive only. Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizationStaffProfiles, organizations, people } from "../schema";
import { at, createdAtColumn, oneOf, updatedAtColumn } from "./_columns";
import { organizationBrandAssets } from "./brand";

export const staffMediaKinds = [
  "portrait",
  "playing",
  "coaching",
  "other",
] as const;

export const staffPlayerLinkStatuses = ["pending", "linked"] as const;
export const staffPlayerLinkMethods = ["same-person", "confirmed"] as const;

export const organizationStaffMedia = pgTable(
  "organization_staff_media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    staffProfileId: uuid("staff_profile_id")
      .notNull()
      .references(() => organizationStaffProfiles.id, { onDelete: "cascade" }),
    libraryAssetId: uuid("library_asset_id")
      .notNull()
      .references(() => organizationBrandAssets.id),
    kind: varchar("kind", { length: 16 }).notNull(),
    caption: text("caption"),
    altText: text("alt_text"),
    sortOrder: integer("sort_order").notNull().default(0),
    /** Shown on the member's public coach page. */
    showOnProfile: boolean("show_on_profile").notNull().default(false),
    /** Juniors appear in it: never shown publicly. */
    showsMinors: boolean("shows_minors").notNull().default(false),
    createdByPersonId: uuid("created_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    removedAt: at("removed_at"),
  },
  (table) => [
    index("organization_staff_media_profile_idx").on(
      table.organizationId,
      table.staffProfileId,
      table.sortOrder,
    ),
    uniqueIndex("organization_staff_media_one_portrait")
      .on(table.staffProfileId)
      .where(sql`${table.kind} = 'portrait' AND ${table.removedAt} IS NULL`),
    check(
      "organization_staff_media_kind_check",
      oneOf(table.kind, staffMediaKinds),
    ),
    check(
      "organization_staff_media_caption_check",
      sql`${table.caption} IS NULL OR char_length(${table.caption}) <= 280`,
    ),
    check(
      "organization_staff_media_minors_private_check",
      sql`NOT (${table.showOnProfile} AND ${table.showsMinors})`,
    ),
  ],
);

export const organizationStaffPlayerLinks = pgTable(
  "organization_staff_player_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    staffProfileId: uuid("staff_profile_id")
      .notNull()
      .references(() => organizationStaffProfiles.id, { onDelete: "cascade" }),
    /** Empty while an invitation waits for the player account to confirm. */
    playerPersonId: uuid("player_person_id").references(() => people.id, {
      onDelete: "cascade",
    }),
    status: varchar("status", { length: 16 }).notNull(),
    method: varchar("method", { length: 16 }),
    /** SHA-256 of the one-time confirmation token; never the token. */
    tokenHash: varchar("token_hash", { length: 64 }),
    expiresAt: at("expires_at"),
    requestedByPersonId: uuid("requested_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    linkedAt: at("linked_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("organization_staff_player_links_profile_unique").on(
      table.staffProfileId,
    ),
    uniqueIndex("organization_staff_player_links_token_unique").on(
      table.tokenHash,
    ),
    index("organization_staff_player_links_player_idx").on(
      table.playerPersonId,
    ),
    check(
      "organization_staff_player_links_status_check",
      oneOf(table.status, staffPlayerLinkStatuses),
    ),
    check(
      "organization_staff_player_links_method_check",
      sql`${table.method} IS NULL OR ${oneOf(table.method, staffPlayerLinkMethods)}`,
    ),
    check(
      "organization_staff_player_links_shape_check",
      sql`(${table.status} = 'linked' AND ${table.playerPersonId} IS NOT NULL AND ${table.method} IS NOT NULL AND ${table.tokenHash} IS NULL)
        OR (${table.status} = 'pending' AND ${table.tokenHash} IS NOT NULL AND ${table.expiresAt} IS NOT NULL)`,
    ),
  ],
);
