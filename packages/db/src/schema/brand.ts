/**
 * Schema: club brand tools (owner: BRAND). A club's uploaded logo with its
 * cropped shapes and server-made sizes, the media it gave Duna as
 * inspiration, and its generated membership card backgrounds
 * (docs/product/club-brand.md).
 *
 * - `organization_brand_assets`: every file a club gave Duna for its brand,
 *   and its media library (`library-image`, `library-video`: photos and
 *   short clips the club can reuse on its site and offerings, each tagged
 *   with the team member it shows). A row is never deleted: removing it
 *   stamps `removed_at`, and the file stays where it is, so a page already
 *   using its address keeps working. Card background requests name rows of
 *   this table by id, so a club can only ever use media it uploaded.
 * - `organization_logo_versions`: one saved logo (which original it came
 *   from, the two shapes with their grounds, the sizes Duna made). One
 *   active version per club; older versions stay so the original can be
 *   restored.
 * - `organization_card_backgrounds`: one generation request and its result.
 *   At most one request per club is queued or being made; at most one result
 *   per club is published; the one it replaced keeps `retired_at` so the
 *   club can go back.
 *
 * Additive only. Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizationStaffProfiles, organizations, people } from "../schema";
import { at, createdAtColumn, oneOf, updatedAtColumn } from "./_columns";

export const brandAssetKinds = [
  "logo-original",
  "logo-improved",
  "inspiration-image",
  "inspiration-video",
  "library-image",
  "library-video",
] as const;

export const organizationBrandAssets = pgTable(
  "organization_brand_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 24 }).notNull(),
    url: text("url").notNull(),
    contentType: varchar("content_type", { length: 64 }).notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    /** A still frame of an inspiration video (the part Duna reads). */
    frameUrl: text("frame_url"),
    /** The original an improved logo was made from. */
    sourceAssetId: uuid("source_asset_id"),
    uploadedByPersonId: uuid("uploaded_by_person_id").references(
      () => people.id,
    ),
    /** Library media: the team member it shows (a coach's gallery). */
    subjectStaffProfileId: uuid("subject_staff_profile_id").references(
      () => organizationStaffProfiles.id,
      { onDelete: "set null" },
    ),
    caption: text("caption"),
    altText: text("alt_text"),
    /** Juniors appear in it: never put on a public page. */
    showsMinors: boolean("shows_minors").notNull().default(false),
    createdAt: createdAtColumn(),
    removedAt: at("removed_at"),
  },
  (table) => [
    index("organization_brand_assets_org_kind_idx").on(
      table.organizationId,
      table.kind,
      table.createdAt,
    ),
    index("organization_brand_assets_subject_idx").on(
      table.organizationId,
      table.subjectStaffProfileId,
    ),
    check(
      "organization_brand_assets_kind_check",
      oneOf(table.kind, brandAssetKinds),
    ),
    check("organization_brand_assets_bytes_check", sql`${table.bytes} > 0`),
  ],
);

export const brandLogoGrounds = ["transparent", "light", "dark"] as const;

export const organizationLogoVersions = pgTable(
  "organization_logo_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sourceAssetId: uuid("source_asset_id")
      .notNull()
      .references(() => organizationBrandAssets.id),
    squareGround: varchar("square_ground", { length: 16 }).notNull(),
    wideGround: varchar("wide_ground", { length: 16 }).notNull(),
    /** Size (px, the longer edge's width) to URL, per shape. */
    sizes: jsonb("sizes").notNull().$type<{
      readonly square: Readonly<Record<string, string>>;
      readonly wide: Readonly<Record<string, string>>;
    }>(),
    /**
     * The slots this version filled itself (BRAND-2): which upload each came
     * from, the ground behind it, its sizes and, for an SVG used as it came,
     * the vector. A slot that is absent is automatic (borrowed at read).
     */
    slots: jsonb("slots")
      .notNull()
      .$type<
        Readonly<
          Record<
            string,
            {
              readonly assetId: string;
              readonly backing: "transparent" | "light" | "dark";
              readonly sizes: Readonly<Record<string, string>>;
              readonly vectorUrl?: string;
              readonly tone?: "light" | "dark" | "mixed";
            }
          >
        >
      >()
      .default({}),
    /** The crop the person chose, so the tool reopens where they left it. */
    crop: jsonb("crop").notNull().$type<Record<string, unknown>>().default({}),
    active: boolean("active").notNull().default(true),
    createdByPersonId: uuid("created_by_person_id").references(() => people.id),
    createdAt: createdAtColumn(),
    replacedAt: at("replaced_at"),
  },
  (table) => [
    uniqueIndex("organization_logo_versions_active_unique")
      .on(table.organizationId)
      .where(sql`${table.active}`),
    index("organization_logo_versions_org_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    check(
      "organization_logo_versions_square_ground_check",
      oneOf(table.squareGround, brandLogoGrounds),
    ),
    check(
      "organization_logo_versions_wide_ground_check",
      oneOf(table.wideGround, brandLogoGrounds),
    ),
  ],
);

export const cardBackgroundStatuses = [
  "queued",
  "making",
  "ready",
  "failed",
  "discarded",
] as const;

export const cardBackgroundMotionStyles = [
  "sand-drift",
  "water-light",
  "dusk-sky",
  "abstract-colour",
] as const;

export const organizationCardBackgrounds = pgTable(
  "organization_card_backgrounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 16 }).notNull().default("queued"),
    motionStyle: varchar("motion_style", { length: 24 }).notNull(),
    /** The person's own words, as typed (cleaned and capped). */
    prompt: text("prompt"),
    /** Ids of `organization_brand_assets` rows used as inspiration. */
    inspirationAssetIds: jsonb("inspiration_asset_ids")
      .notNull()
      .$type<readonly string[]>()
      .default([]),
    /** The club colours and logo the request was composed from. */
    brandSnapshot: jsonb("brand_snapshot").notNull().$type<{
      readonly colors: readonly string[];
      readonly logoUrl?: string;
    }>(),
    /** Which implementation made it (`higgsfield`, `fake`); never shown. */
    provider: varchar("provider", { length: 24 }).notNull(),
    /** The provider's own handle on the work; opaque to Duna. */
    providerRef: jsonb("provider_ref").$type<Record<string, unknown>>(),
    failureCode: varchar("failure_code", { length: 32 }),
    /** The reference a person can quote to support. */
    failureReference: varchar("failure_reference", { length: 64 }),
    loopUrl: text("loop_url"),
    loopBytes: integer("loop_bytes"),
    posterUrl: text("poster_url"),
    /** The still shown instead of the loop under reduced motion. */
    stillUrl: text("still_url"),
    /** The measured scrim (`CardContrast`), when the poster could be read. */
    contrast: jsonb("contrast").$type<Record<string, unknown>>(),
    requestedByPersonId: uuid("requested_by_person_id").references(
      () => people.id,
    ),
    requestedAt: at("requested_at").notNull().defaultNow(),
    startedAt: at("started_at"),
    completedAt: at("completed_at"),
    publishedAt: at("published_at"),
    publishedByPersonId: uuid("published_by_person_id").references(
      () => people.id,
    ),
    /** Set when another background (or none) took its place on the card. */
    retiredAt: at("retired_at"),
    discardedAt: at("discarded_at"),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("organization_card_backgrounds_one_in_flight")
      .on(table.organizationId)
      .where(sql`${table.status} IN ('queued', 'making')`),
    uniqueIndex("organization_card_backgrounds_one_published")
      .on(table.organizationId)
      .where(
        sql`${table.publishedAt} IS NOT NULL AND ${table.retiredAt} IS NULL`,
      ),
    index("organization_card_backgrounds_org_idx").on(
      table.organizationId,
      table.requestedAt,
    ),
    index("organization_card_backgrounds_status_idx").on(table.status),
    check(
      "organization_card_backgrounds_status_check",
      oneOf(table.status, cardBackgroundStatuses),
    ),
    check(
      "organization_card_backgrounds_motion_style_check",
      oneOf(table.motionStyle, cardBackgroundMotionStyles),
    ),
    check(
      "organization_card_backgrounds_ready_check",
      sql`${table.status} <> 'ready' OR (${table.loopUrl} IS NOT NULL AND ${table.posterUrl} IS NOT NULL AND ${table.stillUrl} IS NOT NULL AND ${table.loopBytes} > 0)`,
    ),
    check(
      "organization_card_backgrounds_published_check",
      sql`${table.publishedAt} IS NULL OR ${table.status} = 'ready'`,
    ),
    check(
      "organization_card_backgrounds_failed_check",
      sql`${table.status} <> 'failed' OR (${table.failureCode} IS NOT NULL AND ${table.failureReference} IS NOT NULL)`,
    ),
  ],
);
