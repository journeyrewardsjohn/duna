/**
 * Schema: smart check-in (owner: CHECKIN). One scan of a member's pass
 * checks them in to the right thing (docs/product/check-in.md). Additive
 * only.
 *
 * - `member_passes`: the pass behind the code in every wallet. One active
 *   pass per person. `pass_key` is what the code carries; `signing_secret`
 *   never leaves the server and signs that pass's codes. Revoking a pass
 *   keeps the row (who, when, why) and a new one is issued.
 * - `check_in_settings`: a club's window, its auto-confirm switch and whether
 *   members may check themselves in. No row means the defaults (60 minutes
 *   before the start until the end; auto-confirm off; typed self check-in
 *   off; check-in by arrival on, within 150 metres).
 * - `check_ins`: the arrival ledger, one row per person per thing they were
 *   checked in to. It is NOT attendance: attendance is still written only by
 *   the existing writers (session, court booking, match, catalog session),
 *   and each row here names the thing those writers recorded. It gives the
 *   desk its "today" list, makes a repeated confirm a no-op, and is the only
 *   record of a member's entry to open play they did not book.
 * - `staff_arrivals`: a coach arrived for the sessions they run that day.
 *   One row per coach per club per local day.
 *
 * Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people, venues } from "../schema";
import {
  at,
  createdAtColumn,
  nullOrOneOf,
  oneOf,
  updatedAtColumn,
} from "./_columns";

export const memberPassStatuses = ["active", "revoked"] as const;

export const checkInTargetKinds = [
  "catalog-session",
  "session",
  "court-booking",
  "match",
  "member-entry",
] as const;

/** Where the check-in was made. */
export const checkInSurfaces = ["desk", "pro", "self"] as const;

/** How the person was identified. */
export const checkInMethods = [
  "scanner",
  "camera",
  "search",
  "typed-code",
  "app",
  /** The member's own phone, at the place (docs/product/arrival.md). */
  "arrival",
] as const;

export const memberPasses = pgTable(
  "member_passes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** 26 characters of Crockford base 32: the part of the code that names the pass. */
    passKey: varchar("pass_key", { length: 26 }).notNull(),
    /** Base64url HMAC key for this pass's codes. Server only. */
    signingSecret: varchar("signing_secret", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("active"),
    issuedAt: at("issued_at").notNull().defaultNow(),
    revokedAt: at("revoked_at"),
    revokedByPersonId: uuid("revoked_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    /** `lost`, `stolen`, `replaced` or `left-club`; never free text. */
    revokeReason: varchar("revoke_reason", { length: 24 }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("member_pass_key_unique").on(table.passKey),
    uniqueIndex("member_pass_person_active_unique")
      .on(table.personId)
      .where(sql`${table.status} = 'active'`),
    check("member_pass_status_valid", oneOf(table.status, memberPassStatuses)),
    check(
      "member_pass_key_shape",
      sql`${table.passKey} ~ '^[0-9A-HJKMNP-TV-Z]{26}$'`,
    ),
    check(
      "member_pass_revocation_valid",
      sql`(${table.status} = 'revoked') = (${table.revokedAt} IS NOT NULL)`,
    ),
    check(
      "member_pass_revoke_reason_valid",
      nullOrOneOf(table.revokeReason, [
        "lost",
        "stolen",
        "replaced",
        "left-club",
      ]),
    ),
  ],
);

export const checkInSettings = pgTable(
  "check_in_settings",
  {
    organizationId: uuid("organization_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Check-in opens this long before the start. */
    opensMinutesBefore: integer("opens_minutes_before").notNull().default(60),
    /** Check-in stays open this long after the end. */
    closesMinutesAfterEnd: integer("closes_minutes_after_end")
      .notNull()
      .default(0),
    /** One unblocked match: confirm by itself after a visible countdown. */
    autoConfirm: boolean("auto_confirm").notNull().default(false),
    autoConfirmSeconds: integer("auto_confirm_seconds").notNull().default(3),
    /** Members may check themselves in from their own phone. Off by default. */
    selfCheckIn: boolean("self_check_in").notNull().default(false),
    /**
     * Members may check themselves in when their phone is at the place
     * (ARRIVAL). On by default: the position is checked by the server.
     */
    arrivalCheckIn: boolean("arrival_check_in").notNull().default(true),
    /** How close to the place counts as there, in metres. */
    arrivalRadiusMeters: integer("arrival_radius_meters")
      .notNull()
      .default(150),
    updatedByPersonId: uuid("updated_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check(
      "check_in_settings_window_valid",
      sql`${table.opensMinutesBefore} BETWEEN 0 AND 240 AND ${table.closesMinutesAfterEnd} BETWEEN 0 AND 240`,
    ),
    check(
      "check_in_settings_arrival_radius_valid",
      sql`${table.arrivalRadiusMeters} BETWEEN 50 AND 1000`,
    ),
    check(
      "check_in_settings_countdown_valid",
      sql`${table.autoConfirmSeconds} BETWEEN 2 AND 10`,
    ),
  ],
);

export const checkIns = pgTable(
  "check_ins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    targetKind: varchar("target_kind", { length: 24 }).notNull(),
    /** The occurrence, session, court booking or match. */
    targetId: uuid("target_id").notNull(),
    /** What it was called when they checked in (for the desk's list). */
    targetTitle: text("target_title").notNull(),
    /** The booking, registration or participant row the attendance writer used. */
    participationId: uuid("participation_id"),
    placeId: uuid("place_id").references(() => venues.id, {
      onDelete: "set null",
    }),
    surface: varchar("surface", { length: 8 }).notNull(),
    method: varchar("method", { length: 16 }).notNull(),
    recordedByPersonId: uuid("recorded_by_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    /** What blocked it when staff checked the person in anyway. */
    overriddenBlockers: text("overridden_blockers")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    overrideReason: text("override_reason"),
    checkedInAt: at("checked_in_at").notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("check_in_person_target_unique").on(
      table.organizationId,
      table.personId,
      table.targetKind,
      table.targetId,
    ),
    index("check_in_org_time_idx").on(table.organizationId, table.checkedInAt),
    check(
      "check_in_target_kind_valid",
      oneOf(table.targetKind, checkInTargetKinds),
    ),
    check("check_in_surface_valid", oneOf(table.surface, checkInSurfaces)),
    check("check_in_method_valid", oneOf(table.method, checkInMethods)),
    check(
      "check_in_override_reason_required",
      sql`cardinality(${table.overriddenBlockers}) = 0 OR length(btrim(coalesce(${table.overrideReason}, ''))) >= 3`,
    ),
  ],
);

export const staffArrivals = pgTable(
  "staff_arrivals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** The club's local day the arrival counts for. */
    localDate: date("local_date", { mode: "string" }).notNull(),
    arrivedAt: at("arrived_at").notNull(),
    placeId: uuid("place_id").references(() => venues.id, {
      onDelete: "set null",
    }),
    surface: varchar("surface", { length: 8 }).notNull(),
    method: varchar("method", { length: 16 }).notNull(),
    recordedByPersonId: uuid("recorded_by_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    /** The sessions the coach runs that day, as known at arrival. */
    sessions: jsonb("sessions")
      .notNull()
      .$type<
        readonly {
          readonly kind: "catalog-session" | "session";
          readonly id: string;
          readonly startsAt: string;
        }[]
      >()
      .default([]),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("staff_arrival_person_day_unique").on(
      table.organizationId,
      table.personId,
      table.localDate,
    ),
    index("staff_arrival_org_day_idx").on(
      table.organizationId,
      table.localDate,
    ),
    check("staff_arrival_surface_valid", oneOf(table.surface, checkInSurfaces)),
    check("staff_arrival_method_valid", oneOf(table.method, checkInMethods)),
  ],
);
