/**
 * Schema: website-previews. Editing a club's website on its own address: a
 * link (`/page?preview=code`) that shows a version nobody has published, and
 * the sign-in that lets an owner or manager edit there. The code only opens
 * the preview; what a person may do is read from their role in the club on
 * every request. Service: services/website-workspace/on-site.ts.
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people } from "../schema";
import { websiteSites } from "../website-schema";
import { at, createdAtColumn, updatedAtColumn } from "./_columns";
import { websiteChanges } from "./website-workspace";

/** A preview link. It outlives its change: the next request starts another. */
export const websitePreviews = pgTable(
  "website_previews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => websiteSites.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Part of an address, so small letters and digits only. */
    code: varchar("code", { length: 20 }).notNull(),
    /** The change it shows; none yet, or a finished one, shows the live site. */
    changeId: uuid("change_id").references(() => websiteChanges.id, {
      onDelete: "set null",
    }),
    createdByPersonId: uuid("created_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("website_preview_code_unique").on(table.code),
    uniqueIndex("website_preview_change_unique").on(table.changeId),
    index("website_preview_site_idx").on(table.siteId, table.createdAt),
    check("website_preview_code_valid", sql`${table.code} ~ '^[a-z0-9]{20}$'`),
  ],
);

/**
 * One person editing one site from its own address. HQ sends them back with
 * a code that works once, for a minute; the editor swaps it for a token.
 * Only hashes are stored.
 */
export const websiteEditGrants = pgTable(
  "website_edit_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => websiteSites.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    codeExpiresAt: at("code_expires_at").notNull(),
    /** Set when the code is used, which it can be once. */
    tokenHash: varchar("token_hash", { length: 64 }),
    expiresAt: at("expires_at").notNull(),
    endedAt: at("ended_at"),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("website_edit_grant_code_unique").on(table.codeHash),
    uniqueIndex("website_edit_grant_token_unique").on(table.tokenHash),
    index("website_edit_grant_person_idx").on(table.personId, table.siteId),
  ],
);
