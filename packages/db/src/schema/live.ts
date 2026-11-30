/**
 * Schema: live (owner: LIVE-API). What a tournament day adds to the event,
 * bracket and match tables: results a director or an official scorer
 * recorded, court and time changes, calls to court and who opened them, the
 * teams a person follows, one privacy setting, the per-event auto-assign
 * switch, and a log of each notice (no text, no destination).
 * See docs/product/duna-live.md.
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
  courts,
  matches,
  organizations,
  people,
  sessions,
  teams,
} from "../schema";
import { at, createdAtColumn, oneOf, updatedAtColumn } from "./_columns";

export const liveResultKinds = ["score", "forfeit", "scorer"] as const;
export const liveScheduleChangeKinds = ["court", "time", "delay"] as const;
export const liveScheduleChangeSources = ["director", "auto-assign"] as const;
export const liveNotificationTriggers = [
  "event-live",
  "up-soon",
  "court-changed",
  "time-changed",
  "called-to-court",
  "result-next",
] as const;
export const liveNotificationStatuses = [
  "queued",
  "sent",
  "not-configured",
  "skipped",
  "failed",
] as const;
export const liveNotificationSkipReasons = [
  "no-account",
  "no-device",
  "blocked",
  "muted",
  "quiet-hours",
  "no-guardian",
  "switched-off",
  "expired",
] as const;

/** One row per event: the auto-assign switch and a change counter for polling. */
export const liveEventState = pgTable("live_event_state", {
  sessionId: uuid("session_id")
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
  /** Off: the next free court is proposed and a person applies it. */
  autoAssignCourts: boolean("auto_assign_courts").notNull().default(false),
  /** Raised by every live change so a poll can tell nothing moved. */
  revision: integer("revision").notNull().default(0),
  updatedByPersonId: uuid("updated_by_person_id").references(() => people.id),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
});

/**
 * A result a director entered or corrected, a forfeit, or the final score an
 * official scorer sent. Append-only: the highest revision is the result that
 * stands. `sets` holds [a, b] pairs; a forfeit has none.
 */
export const liveMatchResults = pgTable(
  "live_match_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    winnerTeamId: uuid("winner_team_id")
      .notNull()
      .references(() => teams.id),
    forfeitTeamId: uuid("forfeit_team_id").references(() => teams.id),
    sets: jsonb("sets")
      .notNull()
      .$type<readonly (readonly [number, number])[]>()
      .default([]),
    reason: text("reason"),
    recordedByPersonId: uuid("recorded_by_person_id").references(
      () => people.id,
    ),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("live_match_result_revision_unique").on(
      table.matchId,
      table.revision,
    ),
    check("live_match_result_kind_valid", oneOf(table.kind, liveResultKinds)),
    check("live_match_result_revision_positive", sql`${table.revision} > 0`),
  ],
);

/** Every court move, time move and delay on the day, with who and why. */
export const liveScheduleChanges = pgTable(
  "live_schedule_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 16 }).notNull(),
    source: varchar("source", { length: 16 }).notNull().default("director"),
    fromCourtId: uuid("from_court_id").references(() => courts.id),
    toCourtId: uuid("to_court_id").references(() => courts.id),
    fromScheduledAt: at("from_scheduled_at"),
    toScheduledAt: at("to_scheduled_at"),
    delayMinutes: integer("delay_minutes"),
    reason: text("reason").notNull(),
    actorPersonId: uuid("actor_person_id").references(() => people.id),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index("live_schedule_change_session_idx").on(
      table.sessionId,
      table.createdAt,
    ),
    index("live_schedule_change_match_idx").on(table.matchId, table.createdAt),
    check(
      "live_schedule_change_kind_valid",
      oneOf(table.kind, liveScheduleChangeKinds),
    ),
    check(
      "live_schedule_change_source_valid",
      oneOf(table.source, liveScheduleChangeSources),
    ),
    check(
      "live_schedule_change_delay_valid",
      sql`${table.delayMinutes} IS NULL OR ${table.delayMinutes} BETWEEN 1 AND 720`,
    ),
  ],
);

/** A person called the teams of a match to a court. */
export const liveCourtCalls = pgTable(
  "live_court_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    courtId: uuid("court_id")
      .notNull()
      .references(() => courts.id),
    calledByPersonId: uuid("called_by_person_id")
      .notNull()
      .references(() => people.id),
    createdAt: createdAtColumn(),
  },
  (table) => [index("live_court_call_match_idx").on(table.matchId)],
);

/** Who a call was for, and when each of them opened it. */
export const liveCourtCallRecipients = pgTable(
  "live_court_call_recipients",
  {
    callId: uuid("call_id")
      .notNull()
      .references(() => liveCourtCalls.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    /** Set for a guardian: the junior this call is about. */
    guardianOfPersonId: uuid("guardian_of_person_id").references(
      () => people.id,
      { onDelete: "cascade" },
    ),
    openedAt: at("opened_at"),
  },
  (table) => [
    primaryKey({ columns: [table.callId, table.personId] }),
    index("live_court_call_recipient_person_idx").on(table.personId),
  ],
);

/** A signed-in person follows a team in an event (and gets its notices). */
export const liveTeamFollows = pgTable(
  "live_team_follows",
  {
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.personId, table.teamId] }),
    index("live_team_follow_team_idx").on(table.teamId),
    index("live_team_follow_session_idx").on(table.sessionId, table.personId),
  ],
);

/** "Hide me from event search": matches still show under the team name. */
export const livePersonSettings = pgTable("live_person_settings", {
  personId: uuid("person_id")
    .primaryKey()
    .references(() => people.id, { onDelete: "cascade" }),
  hideFromEventSearch: boolean("hide_from_event_search")
    .notNull()
    .default(false),
  updatedByPersonId: uuid("updated_by_person_id").references(() => people.id),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
});

/**
 * One notice to one person, once. `dedupeKey` names the trigger and what it
 * is about (a match, a court change, a call), so a repeat is a no-op. Holds
 * no message text and no destination.
 */
export const liveNotifications = pgTable(
  "live_notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** Set for a guardian: the junior the notice is about. */
    guardianOfPersonId: uuid("guardian_of_person_id").references(
      () => people.id,
      { onDelete: "cascade" },
    ),
    matchId: uuid("match_id").references(() => matches.id, {
      onDelete: "cascade",
    }),
    trigger: varchar("trigger", { length: 24 }).notNull(),
    dedupeKey: varchar("dedupe_key", { length: 192 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("queued"),
    skipReason: varchar("skip_reason", { length: 24 }),
    deviceCount: integer("device_count").notNull().default(0),
    attempts: integer("attempts").notNull().default(0),
    errorCode: varchar("error_code", { length: 80 }),
    sentAt: at("sent_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("live_notification_person_dedupe_unique").on(
      table.personId,
      table.dedupeKey,
    ),
    index("live_notification_session_idx").on(table.sessionId, table.status),
    check(
      "live_notification_trigger_valid",
      oneOf(table.trigger, liveNotificationTriggers),
    ),
    check(
      "live_notification_status_valid",
      oneOf(table.status, liveNotificationStatuses),
    ),
    check(
      "live_notification_skip_reason_valid",
      sql`${table.skipReason} IS NULL OR ${oneOf(table.skipReason, liveNotificationSkipReasons)}`,
    ),
  ],
);
