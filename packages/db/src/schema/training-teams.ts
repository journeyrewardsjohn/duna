/**
 * Schema: training-teams (TEAMS-A). Tryouts on a training program, the
 * program's one team set (draft, scheduled, published), its teams, their
 * coaches and players, each person's result (the reveal state), the
 * after-publish change log and the notices the result and changes send.
 *
 * These are "program teams". The tournament division `teams` /
 * `team_members` in ../schema.ts have another lifecycle and are not reused.
 * Scores and notes on `training_tryout_attendees` and the notes on
 * `training_team_changes` are staff-only: no player or guardian read selects
 * them. See docs/plan/tryouts-teams.md.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people, trainingPrograms, venues } from "../schema";
import {
  at,
  createdAtColumn,
  nullOrOneOf,
  oneOf,
  updatedAtColumn,
} from "./_columns";

export const trainingTryoutStatuses = ["scheduled", "cancelled"] as const;
/** Who put the person on the list. */
export const trainingTryoutSignupSources = [
  "self",
  "guardian",
  "staff",
] as const;
export const trainingTryoutAttendanceStates = [
  "unmarked",
  "attended",
  "absent",
] as const;
export const trainingTeamSetStatuses = [
  "draft",
  "scheduled",
  "published",
] as const;
/** What happens to people who attended and were not placed. */
export const trainingTeamNotPlacedModes = ["note", "do-not-notify"] as const;
/** The fixed team palette: eight colours, never Solar (live only). */
export const trainingTeamColourKeys = [
  "night",
  "tide",
  "reef",
  "kelp",
  "dune",
  "hardwood",
  "dusk",
  "slate",
] as const;
export const trainingTeamStatuses = ["draft", "active"] as const;
export const trainingTeamCoachRoles = ["head", "assistant"] as const;
export const trainingTeamResultOutcomes = ["made", "not-placed"] as const;
export const trainingTeamChangeKinds = [
  "added",
  "moved",
  "removed",
  "coach-set",
  "coach-removed",
  "renamed",
  "recoloured",
] as const;
export const trainingTeamNoticeKinds = [
  "results",
  "moved",
  "coach-changed",
] as const;
/** `in-app` is a quiet notice: listed in the app, never pushed. */
export const trainingTeamNoticePushStates = [
  "queued",
  "sending",
  "sent",
  "skipped",
  "not-configured",
  "failed",
  "in-app",
] as const;

/** A dated tryout session of a program. */
export const trainingTryouts = pgTable(
  "training_tryouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => trainingPrograms.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    startsAt: at("starts_at").notNull(),
    endsAt: at("ends_at").notNull(),
    venueId: uuid("venue_id").references(() => venues.id, {
      onDelete: "set null",
    }),
    placeNote: text("place_note"),
    note: text("note"),
    signupOpen: boolean("signup_open").notNull().default(true),
    status: varchar("status", { length: 12 }).notNull().default("scheduled"),
    cancelledAt: at("cancelled_at"),
    cancellationReason: text("cancellation_reason"),
    createdByPersonId: uuid("created_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("training_tryout_program_idx").on(table.programId, table.startsAt),
    index("training_tryout_org_idx").on(table.organizationId, table.startsAt),
    check(
      "training_tryout_status_valid",
      oneOf(table.status, trainingTryoutStatuses),
    ),
    check(
      "training_tryout_time_valid",
      sql`${table.endsAt} > ${table.startsAt}`,
    ),
    check(
      "training_tryout_cancelled_shape",
      sql`(${table.status} = 'cancelled') = (${table.cancelledAt} IS NOT NULL)`,
    ),
  ],
);

/** A person on a tryout's list: sign-up, attendance, staff-only score and note. */
export const trainingTryoutAttendees = pgTable(
  "training_tryout_attendees",
  {
    tryoutId: uuid("tryout_id")
      .notNull()
      .references(() => trainingTryouts.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    source: varchar("source", { length: 12 }).notNull(),
    addedByPersonId: uuid("added_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    attendance: varchar("attendance", { length: 12 })
      .notNull()
      .default("unmarked"),
    /** Coach score in half points: 2 = 1.0 … 10 = 5.0. Staff-only. */
    scoreHalfPoints: integer("score_half_points"),
    /** Staff-only. */
    note: text("note"),
    scoredByPersonId: uuid("scored_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.tryoutId, table.personId] }),
    index("training_tryout_attendee_person_idx").on(table.personId),
    check(
      "training_tryout_attendee_source_valid",
      oneOf(table.source, trainingTryoutSignupSources),
    ),
    check(
      "training_tryout_attendee_attendance_valid",
      oneOf(table.attendance, trainingTryoutAttendanceStates),
    ),
    check(
      "training_tryout_attendee_score_valid",
      sql`${table.scoreHalfPoints} IS NULL OR ${table.scoreHalfPoints} BETWEEN 2 AND 10`,
    ),
  ],
);

/** One team set per program: the draft, its schedule and its publication. */
export const trainingTeamSets = pgTable(
  "training_team_sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    programId: uuid("program_id")
      .notNull()
      .references(() => trainingPrograms.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 12 }).notNull().default("draft"),
    /** Every change adds one; a write carrying an older version is refused. */
    version: integer("version").notNull().default(1),
    publishAt: at("publish_at"),
    scheduledByPersonId: uuid("scheduled_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    publishedAt: at("published_at"),
    publishedByPersonId: uuid("published_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    notPlacedMode: varchar("not_placed_mode", { length: 16 }),
    notPlacedNote: text("not_placed_note"),
    notPlacedNextProgramId: uuid("not_placed_next_program_id").references(
      () => trainingPrograms.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("training_team_set_program_unique").on(table.programId),
    index("training_team_set_due_idx")
      .on(table.publishAt)
      .where(sql`${table.status} = 'scheduled'`),
    check(
      "training_team_set_status_valid",
      oneOf(table.status, trainingTeamSetStatuses),
    ),
    check("training_team_set_version_valid", sql`${table.version} > 0`),
    check(
      "training_team_set_scheduled_shape",
      sql`${table.status} <> 'scheduled' OR ${table.publishAt} IS NOT NULL`,
    ),
    check(
      "training_team_set_published_shape",
      sql`${table.status} <> 'published' OR ${table.publishedAt} IS NOT NULL`,
    ),
    check(
      "training_team_set_not_placed_mode_valid",
      nullOrOneOf(table.notPlacedMode, trainingTeamNotPlacedModes),
    ),
    check(
      "training_team_set_not_placed_note_shape",
      sql`${table.notPlacedMode} IS DISTINCT FROM 'note' OR length(trim(${table.notPlacedNote})) > 0`,
    ),
  ],
);

export const trainingTeams = pgTable(
  "training_teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    setId: uuid("set_id")
      .notNull()
      .references(() => trainingTeamSets.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 60 }).notNull(),
    colourKey: varchar("colour_key", { length: 12 }).notNull(),
    playerLimit: integer("player_limit"),
    sortOrder: integer("sort_order").notNull().default(0),
    status: varchar("status", { length: 8 }).notNull().default("draft"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    unique("training_team_id_set_unique").on(table.id, table.setId),
    uniqueIndex("training_team_set_name_unique").on(
      table.setId,
      sql`lower(${table.name})`,
    ),
    check(
      "training_team_colour_valid",
      oneOf(table.colourKey, trainingTeamColourKeys),
    ),
    check(
      "training_team_status_valid",
      oneOf(table.status, trainingTeamStatuses),
    ),
    check("training_team_name_valid", sql`length(trim(${table.name})) > 0`),
    check(
      "training_team_limit_valid",
      sql`${table.playerLimit} IS NULL OR ${table.playerLimit} BETWEEN 1 AND 60`,
    ),
  ],
);

/** At most one head coach per team; any number of assistants. */
export const trainingTeamCoaches = pgTable(
  "training_team_coaches",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => trainingTeams.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 12 }).notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.personId] }),
    index("training_team_coach_person_idx").on(table.personId),
    uniqueIndex("training_team_one_head_coach")
      .on(table.teamId)
      .where(sql`${table.role} = 'head'`),
    check(
      "training_team_coach_role_valid",
      oneOf(table.role, trainingTeamCoachRoles),
    ),
  ],
);

/** A player on a team; a person is on at most one team per set. */
export const trainingTeamPlayers = pgTable(
  "training_team_players",
  {
    teamId: uuid("team_id").notNull(),
    setId: uuid("set_id")
      .notNull()
      .references(() => trainingTeamSets.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    addedByPersonId: uuid("added_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.personId] }),
    uniqueIndex("training_team_player_one_team_per_set").on(
      table.setId,
      table.personId,
    ),
    index("training_team_player_person_idx").on(table.personId),
    // The player's set is always the team's set.
    foreignKey({
      name: "training_team_player_team_set_fk",
      columns: [table.teamId, table.setId],
      foreignColumns: [trainingTeams.id, trainingTeams.setId],
    }).onDelete("cascade"),
  ],
);

/** Each person's published result: what the reveal shows and whether it was opened. */
export const trainingTeamResults = pgTable(
  "training_team_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    setId: uuid("set_id")
      .notNull()
      .references(() => trainingTeamSets.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    outcome: varchar("outcome", { length: 12 }).notNull(),
    // NO ACTION (checked at the end of the statement): a published team
    // with results cannot be deleted, but deleting the whole set still can.
    teamId: uuid("team_id").references(() => trainingTeams.id, {
      onDelete: "no action",
    }),
    /** False for a not-placed result the club chose not to send. */
    visible: boolean("visible").notNull().default(true),
    notifiedAt: at("notified_at"),
    openedAt: at("opened_at"),
    /** Removed from the team after publishing; the result is no longer shown. */
    withdrawnAt: at("withdrawn_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("training_team_result_person_unique").on(
      table.setId,
      table.personId,
    ),
    index("training_team_result_person_idx").on(table.personId),
    check(
      "training_team_result_outcome_valid",
      oneOf(table.outcome, trainingTeamResultOutcomes),
    ),
    check(
      "training_team_result_team_shape",
      sql`(${table.outcome} = 'made') = (${table.teamId} IS NOT NULL)`,
    ),
  ],
);

/** After-publish changes, with who and when; notes are staff-only. */
export const trainingTeamChanges = pgTable(
  "training_team_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    setId: uuid("set_id")
      .notNull()
      .references(() => trainingTeamSets.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 16 }).notNull(),
    teamId: uuid("team_id").references(() => trainingTeams.id, {
      onDelete: "set null",
    }),
    fromTeamId: uuid("from_team_id").references(() => trainingTeams.id, {
      onDelete: "set null",
    }),
    /** The player or coach the change is about. */
    personId: uuid("person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    coachRole: varchar("coach_role", { length: 12 }),
    note: text("note"),
    /** How many notices it queued (0 for a change that tells nobody). */
    noticeCount: integer("notice_count").notNull().default(0),
    actorPersonId: uuid("actor_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index("training_team_change_set_idx").on(table.setId, table.createdAt),
    check(
      "training_team_change_kind_valid",
      oneOf(table.kind, trainingTeamChangeKinds),
    ),
    check(
      "training_team_change_coach_role_valid",
      nullOrOneOf(table.coachRole, trainingTeamCoachRoles),
    ),
    check(
      "training_team_change_removed_has_note",
      sql`${table.kind} <> 'removed' OR length(trim(${table.note})) > 0`,
    ),
  ],
);

/**
 * The in-app notice and its push, one per recipient and thing: a player and
 * each verified guardian of a junior get their own row. The (recipient,
 * dedupe key) pair makes a repeat a no-op. Rows hold ids and states only.
 */
export const trainingTeamNotices = pgTable(
  "training_team_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    setId: uuid("set_id")
      .notNull()
      .references(() => trainingTeamSets.id, { onDelete: "cascade" }),
    recipientPersonId: uuid("recipient_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** The player it is about (the recipient, or the junior a guardian acts for). */
    aboutPersonId: uuid("about_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 16 }).notNull(),
    resultId: uuid("result_id").references(() => trainingTeamResults.id, {
      onDelete: "cascade",
    }),
    changeId: uuid("change_id").references(() => trainingTeamChanges.id, {
      onDelete: "cascade",
    }),
    teamId: uuid("team_id").references(() => trainingTeams.id, {
      onDelete: "set null",
    }),
    dedupeKey: varchar("dedupe_key", { length: 160 }).notNull(),
    pushStatus: varchar("push_status", { length: 16 })
      .notNull()
      .default("queued"),
    pushErrorCode: varchar("push_error_code", { length: 48 }),
    sentAt: at("sent_at"),
    readAt: at("read_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("training_team_notice_once").on(
      table.recipientPersonId,
      table.dedupeKey,
    ),
    index("training_team_notice_recipient_idx").on(
      table.recipientPersonId,
      table.createdAt,
    ),
    index("training_team_notice_queued_idx")
      .on(table.setId)
      .where(sql`${table.pushStatus} = 'queued'`),
    check(
      "training_team_notice_kind_valid",
      oneOf(table.kind, trainingTeamNoticeKinds),
    ),
    check(
      "training_team_notice_push_status_valid",
      oneOf(table.pushStatus, trainingTeamNoticePushStates),
    ),
  ],
);
