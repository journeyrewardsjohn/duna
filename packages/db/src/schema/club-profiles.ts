/**
 * Schema: club player profiles (owner's ask, 2026-12-22;
 * docs/product/club-profiles.md). The Duna profile (`people`) belongs to the
 * player and goes with them. A club profile is the club's own page about
 * that player, one per club, and stays with the club when they leave:
 *
 * - `club_profile_fields`: the questions a club adds, who fills each one in
 *   and who may see it. A retired field keeps its answers.
 * - `club_player_profiles`: number, position, photo and film, and what the
 *   family allowed on the club's website. `shared` is a copy of exactly what
 *   they said yes to: later edits wait for another yes, and the website only
 *   ever reads the copy.
 * - `club_player_profile_values`: one answer per field.
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people } from "../schema";
import { at, createdAtColumn, oneOf, updatedAtColumn } from "./_columns";

export const clubProfileFieldKinds = [
  "short-text",
  "long-text",
  "number",
  "choice",
  "link",
] as const;
export const clubProfileFieldFillers = ["player", "staff"] as const;
/** `staff`: coaches only. `family`: the player and their family too. */
export const clubProfileFieldAudiences = ["staff", "family", "public"] as const;

/** What a family is asked to allow on the website, word for word. */
export interface ClubProfileSharedContent {
  readonly jerseyNumber?: number;
  readonly position?: string;
  readonly headline?: string;
  readonly photoUrl?: string;
  readonly filmUrl?: string;
  /** The club teams they were on when the club asked. */
  readonly teams?: readonly {
    readonly teamId: string;
    readonly name: string;
  }[];
  readonly values: readonly {
    readonly fieldId: string;
    readonly label: string;
    readonly value: string;
  }[];
}

export const clubProfileFields = pgTable(
  "club_profile_fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 60 }).notNull(),
    help: varchar("help", { length: 160 }),
    kind: varchar("kind", { length: 12 }).notNull(),
    options: text("options")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** "in", "lb": shown after a number. */
    unit: varchar("unit", { length: 12 }),
    filledBy: varchar("filled_by", { length: 8 }).notNull(),
    audience: varchar("audience", { length: 8 }).notNull(),
    position: integer("position").notNull().default(0),
    retiredAt: at("retired_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("club_profile_field_org_idx").on(
      table.organizationId,
      table.position,
    ),
    check(
      "club_profile_field_label_shape",
      sql`char_length(${table.label}) BETWEEN 1 AND 60`,
    ),
    check(
      "club_profile_field_kind_valid",
      oneOf(table.kind, clubProfileFieldKinds),
    ),
    check(
      "club_profile_field_filled_by_valid",
      oneOf(table.filledBy, clubProfileFieldFillers),
    ),
    check(
      "club_profile_field_audience_valid",
      oneOf(table.audience, clubProfileFieldAudiences),
    ),
    // A player can't be asked something they may never read back.
    check(
      "club_profile_field_player_sees_own",
      sql`${table.filledBy} = 'staff' OR ${table.audience} <> 'staff'`,
    ),
    check(
      "club_profile_field_options_valid",
      sql`(${table.kind} = 'choice') = (cardinality(${table.options}) BETWEEN 2 AND 20)`,
    ),
  ],
);

export const clubPlayerProfiles = pgTable(
  "club_player_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    jerseyNumber: integer("jersey_number"),
    position: varchar("position", { length: 40 }),
    headline: varchar("headline", { length: 120 }),
    photoUrl: text("photo_url"),
    filmUrl: text("film_url"),
    /** Waiting for the family's yes, exactly as they will see it. */
    asked: jsonb("asked").$type<ClubProfileSharedContent>(),
    askedAt: at("asked_at"),
    /** What the family said yes to: all the website may show. */
    shared: jsonb("shared").$type<ClubProfileSharedContent>(),
    sharedAt: at("shared_at"),
    declinedAt: at("declined_at"),
    /** Who last said yes, no, or stop. */
    answeredByPersonId: uuid("answered_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    /** They left the club: kept, read only, and off the website. */
    leftAt: at("left_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("club_player_profile_unique").on(
      table.organizationId,
      table.personId,
    ),
    index("club_player_profile_person_idx").on(table.personId),
    check(
      "club_player_profile_jersey_valid",
      sql`${table.jerseyNumber} IS NULL OR ${table.jerseyNumber} BETWEEN 0 AND 99`,
    ),
    check(
      "club_player_profile_asked_shape",
      sql`(${table.asked} IS NULL) = (${table.askedAt} IS NULL)`,
    ),
    check(
      "club_player_profile_shared_shape",
      sql`(${table.shared} IS NULL) = (${table.sharedAt} IS NULL)`,
    ),
    check(
      "club_player_profile_left_is_private",
      sql`${table.leftAt} IS NULL OR (${table.asked} IS NULL AND ${table.shared} IS NULL)`,
    ),
  ],
);

export const clubPlayerProfileValues = pgTable(
  "club_player_profile_values",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => clubPlayerProfiles.id, { onDelete: "cascade" }),
    fieldId: uuid("field_id")
      .notNull()
      .references(() => clubProfileFields.id, { onDelete: "cascade" }),
    value: varchar("value", { length: 1000 }).notNull(),
    updatedByPersonId: uuid("updated_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.profileId, table.fieldId] }),
    index("club_player_profile_value_field_idx").on(table.fieldId),
    check(
      "club_player_profile_value_filled",
      sql`char_length(${table.value}) >= 1`,
    ),
  ],
);
