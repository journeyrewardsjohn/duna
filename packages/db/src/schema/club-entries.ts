/**
 * Schema: a club enters its teams in a tournament
 * (docs/product/club-entries.md).
 *
 * - `club_entries`: one submission by one club: who sent it, the one order
 *   that pays for all its teams, and the club's Duna organization once there
 *   is one (a director may pay first and set the club up after).
 * - `club_entry_teams`: one place in one division. It always has its own
 *   `registrations` row marked `entered_by_club`, so the field, seeding and
 *   draw read it like any other team. That row is the only place its state is
 *   kept (held, confirmed, cancelled); nothing here repeats it.
 * - `club_entry_players`: the roster handed in for this event. It is a copy:
 *   the club's team may change afterwards.
 * - `club_roster_imports`: what Duna read from the club's files, pasted text
 *   or website, waiting for the director's yes. Files are never kept.
 * - `club_player_invitations`: "your club registered you": one per player
 *   and address, to the player, or to a junior's parent or guardian.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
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
import {
  divisions,
  orders,
  organizations,
  people,
  registrations,
  sessions,
} from "../schema";
import {
  at,
  createdAtColumn,
  currencyColumn,
  oneOf,
  updatedAtColumn,
  upperCurrency,
} from "./_columns";
import { clubTeams } from "./club-teams";

export const clubRosterImportStatuses = [
  "reading",
  "review",
  "applied",
  "failed",
  "cancelled",
] as const;
export const clubInvitationRecipients = ["player", "guardian"] as const;
export const clubInvitationStatuses = [
  "queued",
  "sent",
  "failed",
  "claimed",
  "cancelled",
] as const;

export const clubEntries = pgTable(
  "club_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    hostOrganizationId: uuid("host_organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** The entering club; null until its Duna organization is chosen. */
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    clubName: varchar("club_name", { length: 120 }).notNull(),
    clubWebsite: text("club_website"),
    submittedByPersonId: uuid("submitted_by_person_id")
      .notNull()
      .references(() => people.id),
    orderId: uuid("order_id").references(() => orders.id),
    totalMinor: integer("total_minor").notNull(),
    currency: currencyColumn(),
    idempotencyKey: varchar("idempotency_key", { length: 128 })
      .notNull()
      .unique(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("club_entry_session_idx").on(table.sessionId),
    index("club_entry_organization_idx").on(table.organizationId),
    index("club_entry_submitter_idx").on(table.submittedByPersonId),
    uniqueIndex("club_entry_order_unique")
      .on(table.orderId)
      .where(sql`${table.orderId} IS NOT NULL`),
    check("club_entry_total_valid", sql`${table.totalMinor} >= 0`),
    check("club_entry_currency_valid", upperCurrency(table.currency)),
  ],
);

export const clubEntryTeams = pgTable(
  "club_entry_teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clubEntryId: uuid("club_entry_id")
      .notNull()
      .references(() => clubEntries.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id")
      .notNull()
      .references(() => divisions.id, { onDelete: "cascade" }),
    registrationId: uuid("registration_id")
      .notNull()
      .references(() => registrations.id, { onDelete: "cascade" }),
    /** The club's own standing team, once linked. */
    clubTeamId: uuid("club_team_id").references(() => clubTeams.id, {
      onDelete: "set null",
    }),
    name: varchar("name", { length: 80 }).notNull(),
    /** What this place cost, as charged. */
    amountMinor: integer("amount_minor").notNull(),
    rosterSubmittedAt: at("roster_submitted_at"),
    /** Set when the club pulled out; a place whose hold ran out has none. */
    withdrawnAt: at("withdrawn_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("club_entry_team_registration_unique").on(table.registrationId),
    uniqueIndex("club_entry_team_name_unique").on(
      table.clubEntryId,
      table.divisionId,
      sql`lower(${table.name})`,
    ),
    index("club_entry_team_division_idx").on(table.divisionId),
    index("club_entry_team_club_team_idx").on(table.clubTeamId),
    check("club_entry_team_name_filled", sql`length(trim(${table.name})) > 0`),
    check("club_entry_team_amount_valid", sql`${table.amountMinor} >= 0`),
  ],
);

export const clubEntryPlayers = pgTable(
  "club_entry_players",
  {
    entryTeamId: uuid("entry_team_id")
      .notNull()
      .references(() => clubEntryTeams.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    jerseyNumber: integer("jersey_number"),
    position: varchar("position", { length: 40 }),
    isCaptain: boolean("is_captain").notNull().default(false),
    createdAt: createdAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.entryTeamId, table.personId] }),
    index("club_entry_player_person_idx").on(table.personId),
    uniqueIndex("club_entry_player_jersey_unique")
      .on(table.entryTeamId, table.jerseyNumber)
      .where(sql`${table.jerseyNumber} IS NOT NULL`),
    check(
      "club_entry_player_jersey_valid",
      sql`${table.jerseyNumber} IS NULL OR ${table.jerseyNumber} BETWEEN 0 AND 99`,
    ),
  ],
);

export const clubRosterImports = pgTable(
  "club_roster_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Set when the rosters are for one tournament entry. */
    clubEntryId: uuid("club_entry_id").references(() => clubEntries.id, {
      onDelete: "set null",
    }),
    startedByPersonId: uuid("started_by_person_id")
      .notNull()
      .references(() => people.id),
    status: varchar("status", { length: 12 }).notNull(),
    /** One entry per file, pasted text or page: its name and how it went. */
    sources: jsonb("sources")
      .notNull()
      .$type<readonly Record<string, unknown>[]>()
      .default([]),
    /** Teams and players found, with the director's edits. Cleared at the end. */
    draft: jsonb("draft").$type<Record<string, unknown>>(),
    /** Every change adds one; a write carrying an older version is refused. */
    version: integer("version").notNull().default(1),
    failureReason: varchar("failure_reason", { length: 32 }),
    result: jsonb("result").$type<Record<string, unknown>>(),
    appliedAt: at("applied_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("club_roster_import_org_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    check(
      "club_roster_import_status_valid",
      oneOf(table.status, clubRosterImportStatuses),
    ),
    check("club_roster_import_version_valid", sql`${table.version} > 0`),
    // Children's names and parents' emails do not outlive the review.
    check(
      "club_roster_import_draft_cleared",
      sql`${table.status} IN ('reading', 'review') OR ${table.draft} IS NULL`,
    ),
  ],
);

export const clubPlayerInvitations = pgTable(
  "club_player_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    clubEntryId: uuid("club_entry_id").references(() => clubEntries.id, {
      onDelete: "set null",
    }),
    clubTeamId: uuid("club_team_id").references(() => clubTeams.id, {
      onDelete: "set null",
    }),
    /** The club's own record of the player, taken over when claimed. */
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    recipient: varchar("recipient", { length: 12 }).notNull(),
    email: text("email").notNull(),
    recipientName: varchar("recipient_name", { length: 120 }),
    /** The Duna account this address already belonged to when it was added. */
    matchedPersonId: uuid("matched_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    token: varchar("token", { length: 64 }).notNull().unique(),
    status: varchar("status", { length: 12 }).notNull().default("queued"),
    invitedByPersonId: uuid("invited_by_person_id")
      .notNull()
      .references(() => people.id),
    sendCount: integer("send_count").notNull().default(0),
    lastSentAt: at("last_sent_at"),
    providerMessageId: varchar("provider_message_id", { length: 160 }),
    failureReason: text("failure_reason"),
    claimedByPersonId: uuid("claimed_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    claimedAt: at("claimed_at"),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("club_player_invitation_address_unique")
      .on(table.organizationId, table.personId, sql`lower(${table.email})`)
      .where(sql`${table.status} <> 'cancelled'`),
    index("club_player_invitation_due_idx")
      .on(table.createdAt)
      .where(sql`${table.status} = 'queued'`),
    index("club_player_invitation_entry_idx").on(table.clubEntryId),
    index("club_player_invitation_person_idx").on(table.personId),
    check(
      "club_player_invitation_recipient_valid",
      oneOf(table.recipient, clubInvitationRecipients),
    ),
    check(
      "club_player_invitation_status_valid",
      oneOf(table.status, clubInvitationStatuses),
    ),
    check(
      "club_player_invitation_claimed_shape",
      sql`(${table.status} = 'claimed') = (${table.claimedAt} IS NOT NULL)`,
    ),
    check(
      "club_player_invitation_send_count_valid",
      sql`${table.sendCount} BETWEEN 0 AND 5`,
    ),
  ],
);
