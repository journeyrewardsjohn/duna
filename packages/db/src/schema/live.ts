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
  divisions,
  matches,
  organizations,
  people,
  sessions,
  teams,
} from "../schema";
import {
  at,
  createdAtColumn,
  oneOf,
  updatedAtColumn,
  upperCurrency,
} from "./_columns";

/** `void`: the result was set aside so the match is played again. */
export const liveResultKinds = ["score", "forfeit", "scorer", "void"] as const;
export const liveScheduleChangeKinds = ["court", "time", "delay"] as const;
export const liveScheduleChangeSources = ["director", "auto-assign"] as const;
export const liveNotificationTriggers = [
  "event-live",
  "up-soon",
  "court-changed",
  "time-changed",
  "called-to-court",
  "result-next",
  // LIVE-API-2
  "result-corrected",
  "final-placing",
  "scorekeeper-displaced",
  // STREAMS-2: to the event's desk staff
  "stream-reported",
  "stream-hidden",
  // LIVE-FINISH: the schedule was published to players before going live
  "schedule-published",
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
  // The event belongs to a demo club, which never sends.
  "demo",
] as const;

export const liveScoreAccessLevels = [
  "staff_only",
  "entrants_and_officials",
  "anyone_signed_in",
] as const;
export const liveScorekeeperCapacities = [
  "staff",
  "officiating_team",
  "entrant",
  "member",
] as const;
export const liveScorekeeperSurfaces = ["player", "pro", "hq", "web"] as const;
export const liveScorekeeperEndReasons = [
  "released",
  "taken_over",
  "removed",
  "replaced_stale",
  "locked_to_staff",
  "match_ended",
  "event_finished",
] as const;
export const liveMatchActivityKinds = [
  "scorekeeper-started",
  "scorekeeper-changed",
  "scoring-taken-over",
  "scorekeeper-removed",
  "score-overridden",
  "result-corrected",
] as const;
export const liveEntryAccessLevels = ["everyone", "members_only"] as const;
export const liveEntryTeamRules = ["every_player", "captain_only"] as const;
export const livePrizeModes = ["none", "fixed", "percent_of_fees"] as const;
export const livePrizeAwardStatuses = ["owed", "marked_paid", "void"] as const;
// STREAMS
export const liveCommunityStreamSettings = ["on", "club_only", "off"] as const;
export const liveStreamRelations = [
  "club",
  "participant",
  "guardian_of_participant",
  "fan",
] as const;
/** `duna_capture`: a camera in the Duna app (the capture work owns it). */
export const liveStreamSourceKinds = ["link", "duna_capture"] as const;
export const liveStreamStatuses = ["live", "ended", "removed"] as const;
export const liveStreamReportReasons = [
  "not_this_match",
  "inappropriate",
  "not_working",
  "other",
] as const;
export const liveStreamReportResolutions = ["kept", "removed"] as const;

/** One row per event: the auto-assign switch and a change counter for polling. */
export const liveEventState = pgTable(
  "live_event_state",
  {
    sessionId: uuid("session_id")
      .primaryKey()
      .references(() => sessions.id, { onDelete: "cascade" }),
    /** Off: the next free court is proposed and a person applies it. */
    autoAssignCourts: boolean("auto_assign_courts").notNull().default(false),
    /** Raised by every live change so a poll can tell nothing moved. */
    revision: integer("revision").notNull().default(0),
    /** LIVE-API-2. Who may keep score: the club can tighten the default. */
    scoreAccess: varchar("score_access", { length: 24 })
      .notNull()
      .default("anyone_signed_in"),
    /** Set by `finishEvent`: no more scoring claims, no more court calls. */
    finishedAt: at("finished_at"),
    finishedByPersonId: uuid("finished_by_person_id").references(
      () => people.id,
    ),
    /** Set by `confirmResults`, cleared by `reopenResults`. */
    resultsConfirmedAt: at("results_confirmed_at"),
    resultsConfirmedByPersonId: uuid(
      "results_confirmed_by_person_id",
    ).references(() => people.id),
    /** Raised by every confirmation: the version of the stored final placings. */
    resultsVersion: integer("results_version").notNull().default(0),
    /**
     * STREAMS. Who may attach a stream to this event's matches: `on` (the
     * club, players, their guardians and Premium members), `club_only`, or
     * `off` (no streams are added or shown).
     */
    communityStreams: varchar("community_streams", { length: 12 })
      .notNull()
      .default("on"),
    /**
     * LIVE-FINISH. Whether signed-out visitors see court numbers on the
     * public pages. Null: the product default (`LIVE_POLICY`). Players and
     * staff always see courts.
     */
    spectatorsSeeCourts: boolean("spectators_see_courts"),
    /**
     * LIVE-FINISH. Set by `publishSchedule`: players and the public read the
     * final draws with their courts and times before the event goes live.
     */
    schedulePublishedAt: at("schedule_published_at"),
    schedulePublishedByPersonId: uuid(
      "schedule_published_by_person_id",
    ).references(() => people.id),
    updatedByPersonId: uuid("updated_by_person_id").references(() => people.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check(
      "live_event_state_score_access_valid",
      oneOf(table.scoreAccess, liveScoreAccessLevels),
    ),
    check(
      "live_event_state_community_streams_valid",
      oneOf(table.communityStreams, liveCommunityStreamSettings),
    ),
  ],
);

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
    /** Absent only for `void`. */
    winnerTeamId: uuid("winner_team_id").references(() => teams.id),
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
    check(
      "live_match_result_winner_present",
      sql`${table.kind} = 'void' OR ${table.winnerTeamId} IS NOT NULL`,
    ),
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

// --- LIVE-API-2 --------------------------------------------------------------

/**
 * Who keeps score of a match. At most one row per match has no `endedAt`:
 * that person is the scorekeeper. Ended rows are the history (who, when,
 * from which surface, in what capacity, and how it ended).
 */
export const liveScorekeepers = pgTable(
  "live_scorekeepers",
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
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    capacity: varchar("capacity", { length: 24 }).notNull(),
    surface: varchar("surface", { length: 16 }).notNull(),
    deviceId: varchar("device_id", { length: 128 }).notNull(),
    claimedAt: at("claimed_at").notNull(),
    /** Moved by every heartbeat and every entry sent. */
    lastSeenAt: at("last_seen_at").notNull(),
    endedAt: at("ended_at"),
    endedReason: varchar("ended_reason", { length: 24 }),
    endedByPersonId: uuid("ended_by_person_id").references(() => people.id),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("live_scorekeeper_active_unique")
      .on(table.matchId)
      .where(sql`${table.endedAt} IS NULL`),
    index("live_scorekeeper_match_idx").on(table.matchId, table.claimedAt),
    index("live_scorekeeper_person_idx").on(table.personId, table.endedAt),
    check(
      "live_scorekeeper_capacity_valid",
      oneOf(table.capacity, liveScorekeeperCapacities),
    ),
    check(
      "live_scorekeeper_surface_valid",
      oneOf(table.surface, liveScorekeeperSurfaces),
    ),
    check(
      "live_scorekeeper_end_valid",
      sql`(${table.endedAt} IS NULL AND ${table.endedReason} IS NULL) OR (${table.endedAt} IS NOT NULL AND ${oneOf(table.endedReason, liveScorekeeperEndReasons)})`,
    ),
  ],
);

/**
 * What Duna Live adds to one match: the staff-only scoring lock, the team
 * the schedule assigns to officiate it, the public activity line, and the
 * marks a correction leaves.
 */
export const liveMatchState = pgTable(
  "live_match_state",
  {
    matchId: uuid("match_id")
      .primaryKey()
      .references(() => matches.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    scoringLockedToStaff: boolean("scoring_locked_to_staff")
      .notNull()
      .default(false),
    officiatingTeamId: uuid("officiating_team_id").references(() => teams.id, {
      onDelete: "set null",
    }),
    /** The latest public activity (no names: a kind, a capacity, a time). */
    activityKind: varchar("activity_kind", { length: 24 }),
    activityCapacity: varchar("activity_capacity", { length: 24 }),
    activityAt: at("activity_at"),
    /** The result was corrected: public pages show a mark and this time. */
    correctedAt: at("corrected_at"),
    /**
     * "Let it stand": this match was played with teams an earlier
     * correction would have changed, and the director kept its result.
     */
    correctedAfterPlay: boolean("corrected_after_play")
      .notNull()
      .default(false),
    /** A replay: the match whose result was set aside. */
    replayOfMatchId: uuid("replay_of_match_id").references(() => matches.id, {
      onDelete: "set null",
    }),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("live_match_state_session_idx").on(table.sessionId),
    check(
      "live_match_state_activity_valid",
      sql`${table.activityKind} IS NULL OR ${oneOf(table.activityKind, liveMatchActivityKinds)}`,
    ),
  ],
);

/** The correction log: one row per corrected result, with what it changed. */
export const liveResultCorrections = pgTable(
  "live_result_corrections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id")
      .notNull()
      .references(() => divisions.id, { onDelete: "cascade" }),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    fromRevision: integer("from_revision").notNull(),
    toRevision: integer("to_revision").notNull(),
    /** Staff-written plain text; shown to the two teams, never publicly. */
    reason: text("reason").notNull(),
    before: jsonb("before").notNull().$type<Record<string, unknown>>(),
    after: jsonb("after").notNull().$type<Record<string, unknown>>(),
    /** Per later match already played or in play: `replay` or `stand`. */
    choices: jsonb("choices")
      .notNull()
      .$type<readonly { matchId: string; choice: "replay" | "stand" }[]>()
      .default([]),
    /** Per team: what changed for it (the notice is built from this). */
    effects: jsonb("effects")
      .notNull()
      .$type<readonly Record<string, unknown>[]>()
      .default([]),
    ratingRecomputed: boolean("rating_recomputed").notNull().default(false),
    predictionsResettled: integer("predictions_resettled").notNull().default(0),
    createdByPersonId: uuid("created_by_person_id").references(() => people.id),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index("live_result_correction_session_idx").on(
      table.sessionId,
      table.createdAt,
    ),
    index("live_result_correction_match_idx").on(table.matchId),
  ],
);

/**
 * Members-only entry. `divisionId` null is the event's rule; a division's
 * row overrides it. `tierIds` empty means any of the club's memberships.
 */
export const liveEntryAccess = pgTable(
  "live_entry_access",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id").references(() => divisions.id, {
      onDelete: "cascade",
    }),
    access: varchar("access", { length: 16 }).notNull().default("everyone"),
    tierIds: jsonb("tier_ids").notNull().$type<readonly string[]>().default([]),
    teamRule: varchar("team_rule", { length: 16 })
      .notNull()
      .default("every_player"),
    updatedByPersonId: uuid("updated_by_person_id").references(() => people.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("live_entry_access_event_unique")
      .on(table.sessionId)
      .where(sql`${table.divisionId} IS NULL`),
    uniqueIndex("live_entry_access_division_unique")
      .on(table.divisionId)
      .where(sql`${table.divisionId} IS NOT NULL`),
    check(
      "live_entry_access_valid",
      oneOf(table.access, liveEntryAccessLevels),
    ),
    check(
      "live_entry_access_team_rule_valid",
      oneOf(table.teamRule, liveEntryTeamRules),
    ),
  ],
);

/** A non-member staff let into a members-only event from the desk. */
export const liveEntryExceptions = pgTable(
  "live_entry_exceptions",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    addedByPersonId: uuid("added_by_person_id").references(() => people.id),
    createdAt: createdAtColumn(),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.personId] })],
);

/**
 * Final placings, written by `confirmResults`. Each confirmation writes a
 * new `version`; the event's `resultsVersion` names the one that stands.
 */
export const liveFinalResults = pgTable(
  "live_final_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id")
      .notNull()
      .references(() => divisions.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    place: integer("place").notNull(),
    /** Shared with other teams (both losing semi-finalists, for example). */
    tied: boolean("tied").notNull().default(false),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("live_final_result_team_unique").on(
      table.divisionId,
      table.version,
      table.teamId,
    ),
    index("live_final_result_session_idx").on(table.sessionId, table.version),
    check("live_final_result_place_positive", sql`${table.place} > 0`),
  ],
);

/**
 * Prize money a club set for a division (adults only). `places` holds
 * `{ from, to, amountMinor }` for `fixed` and `{ from, to, shareBps }` for
 * `percent_of_fees`. Records only: Duna moves no prize money.
 */
export const livePrizeConfigs = pgTable(
  "live_prize_configs",
  {
    divisionId: uuid("division_id")
      .primaryKey()
      .references(() => divisions.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    mode: varchar("mode", { length: 16 }).notNull().default("none"),
    currency: varchar("currency", { length: 3 }).notNull(),
    /** `percent_of_fees`: the share of collected entry fees, in basis points. */
    poolShareBps: integer("pool_share_bps"),
    places: jsonb("places")
      .notNull()
      .$type<
        readonly {
          from: number;
          to: number;
          amountMinor?: number;
          shareBps?: number;
        }[]
      >()
      .default([]),
    /** Set once registration closes: the pool no longer moves with entries. */
    fixedPoolMinor: integer("fixed_pool_minor"),
    fixedEntries: integer("fixed_entries"),
    fixedAt: at("fixed_at"),
    version: integer("version").notNull().default(1),
    updatedByPersonId: uuid("updated_by_person_id").references(() => people.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("live_prize_config_session_idx").on(table.sessionId),
    check("live_prize_config_mode_valid", oneOf(table.mode, livePrizeModes)),
    check("live_prize_config_currency_valid", upperCurrency(table.currency)),
    check(
      "live_prize_config_share_valid",
      sql`${table.poolShareBps} IS NULL OR ${table.poolShareBps} BETWEEN 1 AND 10000`,
    ),
  ],
);

/**
 * What a team is owed after results are confirmed. A record a person keeps
 * ("cash at the event"): no payment is made from it.
 */
export const livePrizeAwards = pgTable(
  "live_prize_awards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    divisionId: uuid("division_id")
      .notNull()
      .references(() => divisions.id, { onDelete: "cascade" }),
    /** The confirmation these awards were computed from. */
    resultsVersion: integer("results_version").notNull(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    place: integer("place").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    /** Per player; sums to `amountMinor`. */
    split: jsonb("split")
      .notNull()
      .$type<readonly { personId: string; amountMinor: number }[]>()
      .default([]),
    splitEdited: boolean("split_edited").notNull().default(false),
    status: varchar("status", { length: 16 }).notNull().default("owed"),
    markedPaidByPersonId: uuid("marked_paid_by_person_id").references(
      () => people.id,
    ),
    markedPaidAt: at("marked_paid_at"),
    /** Free text a person typed: "cash at the event". */
    paidHow: text("paid_how"),
    /** Marked paid, then a correction changed or removed this award. */
    paidBeforeCorrection: boolean("paid_before_correction")
      .notNull()
      .default(false),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("live_prize_award_team_unique").on(
      table.divisionId,
      table.resultsVersion,
      table.teamId,
    ),
    index("live_prize_award_session_idx").on(table.sessionId, table.status),
    check(
      "live_prize_award_status_valid",
      oneOf(table.status, livePrizeAwardStatuses),
    ),
    check("live_prize_award_amount_valid", sql`${table.amountMinor} >= 0`),
    check("live_prize_award_currency_valid", upperCurrency(table.currency)),
  ],
);

// --- STREAMS -----------------------------------------------------------------

/**
 * A stream attached to a match: a pasted link, or (reserved for the capture
 * work) a camera in the Duna app. Always added by a signed-in person, whose
 * relation to the match the server decided at that moment. Never deleted:
 * `removed` keeps who removed it and when. Nothing about the players is
 * stored here, and the link is never fetched.
 */
export const liveMatchStreams = pgTable(
  "live_match_streams",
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
    addedByPersonId: uuid("added_by_person_id")
      .notNull()
      .references(() => people.id),
    relation: varchar("relation", { length: 24 }).notNull(),
    sourceKind: varchar("source_kind", { length: 16 }).notNull(),
    /** `link`: the address as parsed (https, no fragment). */
    linkUrl: text("link_url"),
    /** `link`: the host the allow-list is checked against, at every read. */
    linkHost: varchar("link_host", { length: 253 }),
    /** `duna_capture`: the `videos` row the capture work records into. */
    captureRef: varchar("capture_ref", { length: 192 }),
    /** `duna_capture`: the live input of that video, when it broadcasts. */
    captureLiveInputRef: varchar("capture_live_input_ref", { length: 128 }),
    /**
     * `duna_capture` joined with a second-camera token: who minted it, and
     * that person's relation, which the stream is ordered and labelled by.
     */
    invitedByPersonId: uuid("invited_by_person_id").references(() => people.id),
    invitedRelation: varchar("invited_relation", { length: 24 }),
    joinTokenId: uuid("join_token_id"),
    /** `duna_capture`: "Second camera". */
    deviceLabel: varchar("device_label", { length: 40 }),
    /** A short label the person typed ("Baseline"). */
    label: varchar("label", { length: 40 }),
    status: varchar("status", { length: 12 }).notNull().default("live"),
    /** Set when enough viewers reported it: hidden until the club reviews. */
    hiddenAt: at("hidden_at"),
    endedAt: at("ended_at"),
    removedAt: at("removed_at"),
    removedByPersonId: uuid("removed_by_person_id").references(() => people.id),
    /**
     * `duna_capture`: when the recorder last said it is still filming. A
     * live camera not heard from for STREAM_POLICY.captureStaleMinutes
     * reads as ended. Does not move `updatedAt`.
     */
    captureTouchedAt: at("capture_touched_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("live_match_stream_match_idx").on(table.matchId, table.status),
    index("live_match_stream_session_idx").on(table.sessionId, table.status),
    index("live_match_stream_person_idx").on(table.addedByPersonId),
    uniqueIndex("live_match_stream_capture_unique")
      .on(table.matchId, table.captureRef)
      .where(sql`${table.captureRef} IS NOT NULL`),
    check(
      "live_match_stream_relation_valid",
      oneOf(table.relation, liveStreamRelations),
    ),
    check(
      "live_match_stream_source_valid",
      oneOf(table.sourceKind, liveStreamSourceKinds),
    ),
    check(
      "live_match_stream_invited_valid",
      sql`(${table.invitedByPersonId} IS NULL AND ${table.invitedRelation} IS NULL) OR (${table.invitedByPersonId} IS NOT NULL AND ${table.sourceKind} = 'duna_capture' AND ${table.invitedRelation} IN ('club', 'participant', 'guardian_of_participant'))`,
    ),
    check(
      "live_match_stream_status_valid",
      oneOf(table.status, liveStreamStatuses),
    ),
    check(
      "live_match_stream_source_fields",
      sql`(${table.sourceKind} = 'link' AND ${table.linkUrl} IS NOT NULL AND ${table.linkHost} IS NOT NULL AND ${table.captureRef} IS NULL) OR (${table.sourceKind} = 'duna_capture' AND ${table.captureRef} IS NOT NULL AND ${table.linkUrl} IS NULL)`,
    ),
  ],
);

/** A viewer's report of a stream: one per person per stream, no free text. */
export const liveStreamReports = pgTable(
  "live_stream_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    streamId: uuid("stream_id")
      .notNull()
      .references(() => liveMatchStreams.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    reporterPersonId: uuid("reporter_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    reason: varchar("reason", { length: 16 }).notNull(),
    /** Set when the club decided: `kept` or `removed`. */
    resolution: varchar("resolution", { length: 8 }),
    resolvedAt: at("resolved_at"),
    resolvedByPersonId: uuid("resolved_by_person_id").references(
      () => people.id,
    ),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("live_stream_report_person_unique").on(
      table.streamId,
      table.reporterPersonId,
    ),
    index("live_stream_report_session_idx").on(
      table.sessionId,
      table.resolvedAt,
    ),
    check(
      "live_stream_report_reason_valid",
      oneOf(table.reason, liveStreamReportReasons),
    ),
    check(
      "live_stream_report_resolution_valid",
      sql`(${table.resolution} IS NULL AND ${table.resolvedAt} IS NULL) OR (${table.resolvedAt} IS NOT NULL AND ${oneOf(table.resolution, liveStreamReportResolutions)})`,
    ),
  ],
);

/**
 * A second-camera join token: minted for one match by a person who may add
 * a stream to it (never a fan), short-lived, revocable. Only its hash is
 * stored. Presented when another signed-in person attaches a `duna_capture`
 * stream; it grants nothing else.
 */
export const liveStreamJoinTokens = pgTable(
  "live_stream_join_tokens",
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
    mintedByPersonId: uuid("minted_by_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** The minter's relation when it was minted. */
    relation: varchar("relation", { length: 24 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: at("expires_at").notNull(),
    revokedAt: at("revoked_at"),
    revokedByPersonId: uuid("revoked_by_person_id").references(() => people.id),
    uses: integer("uses").notNull().default(0),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("live_stream_join_token_hash_unique").on(table.tokenHash),
    index("live_stream_join_token_match_idx").on(
      table.matchId,
      table.mintedByPersonId,
    ),
    check(
      "live_stream_join_token_relation_valid",
      sql`${table.relation} IN ('club', 'participant', 'guardian_of_participant')`,
    ),
  ],
);
