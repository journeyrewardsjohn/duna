/**
 * Schema: Moments (owner: MOMENTS). The once-only ledger behind a
 * celebration, and the share links (docs/product/moments.md). Additive only.
 *
 * - `moment_views`: a person has seen a moment. One row per person per
 *   moment key; a moment that has a row is never shown to that person again.
 *   Moments themselves are not stored: they are derived from what happened
 *   (a confirmed match, a final place, a rating change).
 * - `outcome_shares`: a share link. `token` is the only way in and is
 *   unguessable (at least 128 random bits, base64url). `card` is the cleaned
 *   snapshot the public page shows; nothing else is read for that page.
 *   One active link per owner per moment; revoking keeps the row (who, when).
 *
 * Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people } from "../schema";
import { at, createdAtColumn, oneOf } from "./_columns";

export const momentSurfaces = ["player", "pro", "hq", "web"] as const;

export const momentViews = pgTable(
  "moment_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** `match-won:<matchId>`, `placed:<divisionId>`, `rating-milestone:whole:4`. */
    momentKey: varchar("moment_key", { length: 160 }).notNull(),
    /** Where it was seen first. */
    surface: varchar("surface", { length: 12 }).notNull(),
    seenAt: at("seen_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("moment_views_person_key_unique").on(
      table.personId,
      table.momentKey,
    ),
    check("moment_views_surface_valid", oneOf(table.surface, momentSurfaces)),
  ],
);

export const outcomeShares = pgTable(
  "outcome_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Base64url of at least 16 random bytes. The link is `/s/<token>`. */
    token: varchar("token", { length: 64 }).notNull(),
    /** Whose moment it is. */
    ownerPersonId: uuid("owner_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** Who made the link: the owner, or a junior's verified guardian. */
    createdByPersonId: uuid("created_by_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    momentKey: varchar("moment_key", { length: 160 }).notNull(),
    kind: varchar("kind", { length: 32 }).notNull(),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    /** The cleaned card (`momentsCardSchema` in @duna/api). */
    card: jsonb("card").notNull().$type<Record<string, unknown>>(),
    /** `{ showRating, hideOpponents }`. */
    options: jsonb("options")
      .notNull()
      .$type<{ showRating: boolean; hideOpponents: boolean }>()
      .default({ showRating: false, hideOpponents: false }),
    createdAt: createdAtColumn(),
    updatedAt: at("updated_at").notNull().defaultNow(),
    revokedAt: at("revoked_at"),
    revokedByPersonId: uuid("revoked_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
  },
  (table) => [
    uniqueIndex("outcome_shares_token_unique").on(table.token),
    uniqueIndex("outcome_shares_owner_key_active_unique")
      .on(table.ownerPersonId, table.momentKey)
      .where(sql`${table.revokedAt} IS NULL`),
    index("outcome_shares_owner_idx").on(table.ownerPersonId, table.createdAt),
    check(
      "outcome_shares_token_shape",
      sql`${table.token} ~ '^[A-Za-z0-9_-]{22,64}$'`,
    ),
    check(
      "outcome_shares_revocation_valid",
      sql`${table.revokedByPersonId} IS NULL OR ${table.revokedAt} IS NOT NULL`,
    ),
  ],
);
