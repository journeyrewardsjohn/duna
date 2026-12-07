/**
 * Schema: League seasons (docs/product/leagues.md). Additive only.
 *
 * - `league_seasons`: a club's season. Its `status` moves only through the
 *   server's transitions (docs/state-machines/competition/league-seasons.md),
 *   each logged in `league_season_events`.
 * - `league_divisions`: a season's divisions; a champion is written when
 *   the season completes.
 * - `league_teams` and `league_registrations`: who plays. A registration is
 *   one person in one season (captain, player or season-long sub); it links
 *   to the order that paid for it. Teams are entered whole (fixed teams) or
 *   formed by the club from individual sign-ups.
 * - `league_weeks` and `league_fixtures`: the weekly schedule and its
 *   results (the same report / confirm / dispute rules as matches). A bye is
 *   a fixture with one team and no court.
 * - `league_subs`: a substitute for one team in one week.
 *
 * Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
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
import {
  catalogItems,
  catalogVariants,
  courts,
  orders,
  organizations,
  people,
  sessions,
  venues,
} from "../schema";
import {
  at,
  createdAtColumn,
  currencyColumn,
  nullOrOneOf,
  oneOf,
  updatedAtColumn,
  upperCurrency,
} from "./_columns";

export const leagueSeasonStatusValues = [
  "draft",
  "registration-open",
  "registration-closed",
  "scheduled",
  "in-season",
  "playoffs",
  "completed",
  "cancelled",
] as const;
export const leagueSeasonFormatValues = ["fixed-teams", "individual"] as const;
export const leaguePriceBasisValues = ["team", "player"] as const;
export const leagueTeamStatusValues = [
  "pending-payment",
  "registered",
  "waitlisted",
  "withdrawn",
] as const;
export const leagueRegistrationStatusValues = [
  "pending-payment",
  "confirmed",
  "waitlisted",
  "cancelled",
  "refunded",
] as const;
export const leagueRegistrationRoleValues = [
  "captain",
  "player",
  "sub",
] as const;
export const leaguePhaseValues = ["regular", "playoffs"] as const;
export const leagueFixtureStatusValues = [
  "scheduled",
  "reported",
  "disputed",
  "final",
  "bye",
  "cancelled",
] as const;
export const leagueResultSourceValues = [
  "players",
  "operator",
  "auto-accept",
] as const;
export const leagueSubStatusValues = [
  "requested",
  "approved",
  "declined",
] as const;

/** A league night: weekday 0 = Sunday, local `HH:MM` times. */
export interface LeagueNightRecord {
  readonly weekday: number;
  readonly startsAt: string;
  readonly endsAt: string;
}
export interface LeagueCourtRecord {
  readonly label: string;
  readonly courtId?: string;
}
export interface LeaguePlayoffRecord {
  readonly teams: number;
  readonly thirdPlace: boolean;
}
export interface LeagueMatchFormatRecord {
  readonly sets: 1 | 3;
  readonly pointsTo: number;
}

export const leagueSeasons = pgTable(
  "league_seasons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** The single-session league this season replaced (migration 0147). */
    legacySessionId: uuid("legacy_session_id").references(() => sessions.id, {
      onDelete: "set null",
    }),
    slug: varchar("slug", { length: 96 }).notNull(),
    name: text("name").notNull(),
    summary: text("summary"),
    status: varchar("status", { length: 24 }).notNull().default("draft"),
    format: varchar("format", { length: 16 }).notNull().default("fixed-teams"),
    teamSize: integer("team_size").notNull().default(2),
    weeks: integer("weeks").notNull(),
    /** 0 before the season starts, then 1..weeks. */
    currentWeek: integer("current_week").notNull().default(0),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    nights: jsonb("nights")
      .notNull()
      .$type<readonly LeagueNightRecord[]>()
      .default([]),
    venueId: uuid("venue_id").references(() => venues.id, {
      onDelete: "set null",
    }),
    courts: jsonb("courts")
      .notNull()
      .$type<readonly LeagueCourtRecord[]>()
      .default([]),
    matchMinutes: integer("match_minutes").notNull().default(45),
    roundsPerWeek: integer("rounds_per_week").notNull().default(1),
    matchFormat: jsonb("match_format")
      .notNull()
      .$type<LeagueMatchFormatRecord>()
      .default({ sets: 1, pointsTo: 21 }),
    priceMinor: bigint("price_minor", { mode: "number" }).notNull().default(0),
    currency: currencyColumn(),
    priceBasis: varchar("price_basis", { length: 8 }).notNull().default("team"),
    rosterMin: integer("roster_min").notNull().default(2),
    rosterMax: integer("roster_max").notNull().default(3),
    subsAllowed: boolean("subs_allowed").notNull().default(true),
    subApprovalRequired: boolean("sub_approval_required")
      .notNull()
      .default(true),
    tiebreakers: jsonb("tiebreakers")
      .notNull()
      .$type<readonly string[]>()
      .default([]),
    playoff: jsonb("playoff").$type<LeaguePlayoffRecord | null>(),
    registrationClosesAt: at("registration_closes_at"),
    /** The hidden catalog offer registrations are bought through. */
    catalogItemId: uuid("catalog_item_id").references(() => catalogItems.id, {
      onDelete: "set null",
    }),
    catalogVariantId: uuid("catalog_variant_id").references(
      () => catalogVariants.id,
      { onDelete: "set null" },
    ),
    schedulePublishedAt: at("schedule_published_at"),
    completedAt: at("completed_at"),
    cancelledAt: at("cancelled_at"),
    cancelReason: text("cancel_reason"),
    /** Bumped on every write; edits name the version they read. */
    version: integer("version").notNull().default(1),
    createdByPersonId: uuid("created_by_person_id").references(
      () => people.id,
      {
        onDelete: "set null",
      },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("league_season_org_slug_unique").on(
      table.organizationId,
      table.slug,
    ),
    uniqueIndex("league_season_legacy_session_unique")
      .on(table.legacySessionId)
      .where(sql`${table.legacySessionId} IS NOT NULL`),
    index("league_season_org_status_idx").on(
      table.organizationId,
      table.status,
    ),
    check(
      "league_season_status_valid",
      oneOf(table.status, leagueSeasonStatusValues),
    ),
    check(
      "league_season_format_valid",
      oneOf(table.format, leagueSeasonFormatValues),
    ),
    check(
      "league_season_price_basis_valid",
      oneOf(table.priceBasis, leaguePriceBasisValues),
    ),
    check("league_season_currency_valid", upperCurrency(table.currency)),
    check(
      "league_season_numbers_valid",
      sql`${table.weeks} BETWEEN 1 AND 52 AND ${table.currentWeek} BETWEEN 0 AND ${table.weeks} AND ${table.teamSize} BETWEEN 1 AND 8 AND ${table.rosterMin} >= 1 AND ${table.rosterMax} >= ${table.rosterMin} AND ${table.priceMinor} >= 0 AND ${table.matchMinutes} BETWEEN 10 AND 240 AND ${table.roundsPerWeek} BETWEEN 1 AND 4`,
    ),
  ],
);

export const leagueDivisions = pgTable(
  "league_divisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => leagueSeasons.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    maxTeams: integer("max_teams"),
    championTeamId: uuid("champion_team_id"),
    runnerUpTeamId: uuid("runner_up_team_id"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("league_division_season_idx").on(table.seasonId, table.sortOrder),
    check(
      "league_division_max_teams_valid",
      sql`${table.maxTeams} IS NULL OR ${table.maxTeams} >= 2`,
    ),
  ],
);

export const leagueTeams = pgTable(
  "league_teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => leagueSeasons.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id")
      .notNull()
      .references(() => leagueDivisions.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    captainPersonId: uuid("captain_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    status: varchar("status", { length: 16 }).notNull().default("registered"),
    /** Teammates join with this code (shared by the captain). */
    joinCode: varchar("join_code", { length: 16 }).notNull(),
    seed: integer("seed"),
    registeredAt: at("registered_at").notNull().defaultNow(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("league_team_division_name_unique").on(
      table.divisionId,
      sql`lower(${table.name})`,
    ),
    uniqueIndex("league_team_join_code_unique").on(
      table.seasonId,
      table.joinCode,
    ),
    index("league_team_season_status_idx").on(table.seasonId, table.status),
    check(
      "league_team_status_valid",
      oneOf(table.status, leagueTeamStatusValues),
    ),
  ],
);

export const leagueRegistrations = pgTable(
  "league_registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => leagueSeasons.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id")
      .notNull()
      .references(() => leagueDivisions.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    teamId: uuid("team_id").references(() => leagueTeams.id, {
      onDelete: "set null",
    }),
    role: varchar("role", { length: 8 }).notNull().default("player"),
    status: varchar("status", { length: 16 }).notNull().default("confirmed"),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    amountMinor: bigint("amount_minor", { mode: "number" })
      .notNull()
      .default(0),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("league_registration_active_person_unique")
      .on(table.seasonId, table.personId)
      .where(sql`${table.status} NOT IN ('cancelled', 'refunded')`),
    index("league_registration_team_idx").on(table.teamId),
    index("league_registration_order_idx").on(table.orderId),
    index("league_registration_person_idx").on(table.personId),
    check(
      "league_registration_status_valid",
      oneOf(table.status, leagueRegistrationStatusValues),
    ),
    check(
      "league_registration_role_valid",
      oneOf(table.role, leagueRegistrationRoleValues),
    ),
  ],
);

export const leagueWeeks = pgTable(
  "league_weeks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => leagueSeasons.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    phase: varchar("phase", { length: 8 }).notNull().default("regular"),
    weekNumber: integer("week_number").notNull(),
    playOn: date("play_on", { mode: "string" }).notNull(),
    /** Set when a rainout moved this week; the first date it was planned. */
    originalPlayOn: date("original_play_on", { mode: "string" }),
    note: text("note"),
    remindedAt: at("reminded_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("league_week_season_number_unique").on(
      table.seasonId,
      table.phase,
      table.weekNumber,
    ),
    check("league_week_phase_valid", oneOf(table.phase, leaguePhaseValues)),
  ],
);

export const leagueFixtures = pgTable(
  "league_fixtures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => leagueSeasons.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id")
      .notNull()
      .references(() => leagueDivisions.id, { onDelete: "cascade" }),
    weekId: uuid("week_id")
      .notNull()
      .references(() => leagueWeeks.id, { onDelete: "cascade" }),
    phase: varchar("phase", { length: 8 }).notNull().default("regular"),
    round: integer("round").notNull(),
    /** The playoff bracket match this fixture plays. */
    bracketMatchKey: varchar("bracket_match_key", { length: 128 }),
    bracketLabel: varchar("bracket_label", { length: 48 }),
    teamAId: uuid("team_a_id").references(() => leagueTeams.id, {
      onDelete: "set null",
    }),
    teamBId: uuid("team_b_id").references(() => leagueTeams.id, {
      onDelete: "set null",
    }),
    courtLabel: varchar("court_label", { length: 64 }),
    courtId: uuid("court_id").references(() => courts.id, {
      onDelete: "set null",
    }),
    startsAt: at("starts_at"),
    status: varchar("status", { length: 12 }).notNull().default("scheduled"),
    sets: jsonb("sets")
      .notNull()
      .$type<readonly { readonly a: number; readonly b: number }[]>()
      .default([]),
    winnerTeamId: uuid("winner_team_id"),
    forfeitTeamId: uuid("forfeit_team_id"),
    reportedByPersonId: uuid("reported_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    reportedByTeamId: uuid("reported_by_team_id"),
    reportedAt: at("reported_at"),
    disputedByPersonId: uuid("disputed_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    disputeReason: text("dispute_reason"),
    disputedAt: at("disputed_at"),
    resultSource: varchar("result_source", { length: 12 }),
    finalizedByPersonId: uuid("finalized_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    finalizedAt: at("finalized_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("league_fixture_season_week_idx").on(table.seasonId, table.weekId),
    index("league_fixture_team_a_idx").on(table.teamAId),
    index("league_fixture_team_b_idx").on(table.teamBId),
    uniqueIndex("league_fixture_bracket_match_unique")
      .on(table.seasonId, table.bracketMatchKey)
      .where(sql`${table.bracketMatchKey} IS NOT NULL`),
    // A court holds one match at a time.
    uniqueIndex("league_fixture_court_slot_unique")
      .on(table.seasonId, table.courtLabel, table.startsAt)
      .where(
        sql`${table.courtLabel} IS NOT NULL AND ${table.startsAt} IS NOT NULL AND ${table.status} <> 'cancelled'`,
      ),
    check("league_fixture_phase_valid", oneOf(table.phase, leaguePhaseValues)),
    check(
      "league_fixture_status_valid",
      oneOf(table.status, leagueFixtureStatusValues),
    ),
    check(
      "league_fixture_source_valid",
      nullOrOneOf(table.resultSource, leagueResultSourceValues),
    ),
    check(
      "league_fixture_teams_differ",
      sql`${table.teamAId} IS NULL OR ${table.teamBId} IS NULL OR ${table.teamAId} <> ${table.teamBId}`,
    ),
  ],
);

export const leagueSubs = pgTable(
  "league_subs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => leagueSeasons.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    weekId: uuid("week_id")
      .notNull()
      .references(() => leagueWeeks.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => leagueTeams.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    replacesPersonId: uuid("replaces_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    status: varchar("status", { length: 12 }).notNull().default("requested"),
    requestedByPersonId: uuid("requested_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    decidedByPersonId: uuid("decided_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    decidedAt: at("decided_at"),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("league_sub_week_team_person_unique").on(
      table.weekId,
      table.teamId,
      table.personId,
    ),
    check(
      "league_sub_status_valid",
      oneOf(table.status, leagueSubStatusValues),
    ),
  ],
);

/** Append-only: every lifecycle transition, in order. */
export const leagueSeasonEvents = pgTable(
  "league_season_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seasonId: uuid("season_id")
      .notNull()
      .references(() => leagueSeasons.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    action: varchar("action", { length: 32 }).notNull(),
    fromStatus: varchar("from_status", { length: 24 }).notNull(),
    toStatus: varchar("to_status", { length: 24 }).notNull(),
    week: integer("week").notNull().default(0),
    actorPersonId: uuid("actor_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    reason: text("reason"),
    requestId: varchar("request_id", { length: 128 }).notNull(),
    occurredAt: at("occurred_at").notNull().defaultNow(),
  },
  (table) => [
    index("league_season_event_season_idx").on(
      table.seasonId,
      table.occurredAt,
    ),
    uniqueIndex("league_season_event_request_unique").on(
      table.seasonId,
      table.requestId,
    ),
  ],
);
