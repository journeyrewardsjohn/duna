/**
 * Schema: a club's standing teams and who was on them, when
 * (docs/product/club-teams.md).
 *
 * - `club_teams`: a team belongs to an organization and needs nothing else.
 *   A training program may be attached. The same row serves a junior club
 *   side, a college programme and a professional team, for as many years as
 *   the team exists.
 * - `club_team_members`: one spell on a team, `[started_on, ended_on)`. A
 *   roster is always "the spells that hold on this date"; nobody is ever
 *   deleted from a team's past. Two exclusion constraints, written in the
 *   migration, stop overlapping spells of one person and two players wearing
 *   one number at the same time.
 * - `player_athletics`: what the player takes along from team to team:
 *   high-school graduation year and college commitment.
 *
 * Tournament entries (`team_entries`) and program team sets
 * (`training_teams`) have their own lifecycles; both can point here.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people, trainingPrograms } from "../schema";
import {
  at,
  createdAtColumn,
  nullOrOneOf,
  oneOf,
  updatedAtColumn,
} from "./_columns";
import { trainingTeamColourKeys, trainingTeams } from "./training-teams";

export const clubTeamKinds = [
  "junior",
  "adult",
  "school",
  "college",
  "professional",
] as const;
export const clubTeamGenders = [
  "girls",
  "boys",
  "women",
  "men",
  "coed",
] as const;
export const clubTeamDisciplines = [
  "indoor",
  "beach-2s",
  "beach-4s",
  "beach-6s",
  "grass",
] as const;
export const clubTeamStatuses = ["active", "archived"] as const;
export const clubTeamMemberRoles = [
  "player",
  "head-coach",
  "assistant-coach",
  "manager",
] as const;
export const clubTeamMemberSources = [
  "staff",
  "import",
  "program",
  "invitation",
] as const;
export const clubTeamEndReasons = [
  "season-over",
  "moved-team",
  "left-club",
  "graduated",
  "added-by-mistake",
] as const;
export const collegeCommitmentStatuses = [
  "uncommitted",
  "committed",
  "signed",
] as const;
/** `club` is what a club told Duna; the family's own word always wins. */
export const playerAthleticsSources = ["club", "player", "guardian"] as const;

export const clubTeams = pgTable(
  "club_teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull().default("junior"),
    /** The same values as `divisions.discipline`. */
    discipline: varchar("discipline", { length: 12 }).notNull(),
    gender: varchar("gender", { length: 8 }),
    /** Oldest age of a junior team: 16 for "16U". */
    ageLimit: integer("age_limit"),
    /** The club's own word for the level: "Elite Gold", "National". */
    level: varchar("level", { length: 40 }),
    colourKey: varchar("colour_key", { length: 12 }),
    /** The code a federation gave the team (a USAV team code). */
    externalCode: varchar("external_code", { length: 32 }),
    /** Optional: the training this team follows. */
    programId: uuid("program_id").references(() => trainingPrograms.id, {
      onDelete: "set null",
    }),
    /** The published program team this team is filled from. */
    trainingTeamId: uuid("training_team_id").references(
      () => trainingTeams.id,
      { onDelete: "set null" },
    ),
    status: varchar("status", { length: 12 }).notNull().default("active"),
    archivedAt: at("archived_at"),
    createdByPersonId: uuid("created_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("club_team_name_unique")
      .on(table.organizationId, sql`lower(${table.name})`)
      .where(sql`${table.status} = 'active'`),
    uniqueIndex("club_team_training_team_unique")
      .on(table.trainingTeamId)
      .where(sql`${table.trainingTeamId} IS NOT NULL`),
    index("club_team_program_idx").on(table.programId),
    check("club_team_name_filled", sql`length(trim(${table.name})) > 0`),
    check("club_team_kind_valid", oneOf(table.kind, clubTeamKinds)),
    check(
      "club_team_discipline_valid",
      oneOf(table.discipline, clubTeamDisciplines),
    ),
    check("club_team_gender_valid", nullOrOneOf(table.gender, clubTeamGenders)),
    check(
      "club_team_age_limit_valid",
      sql`${table.ageLimit} IS NULL OR ${table.ageLimit} BETWEEN 6 AND 23`,
    ),
    check(
      "club_team_colour_valid",
      nullOrOneOf(table.colourKey, trainingTeamColourKeys),
    ),
    check("club_team_status_valid", oneOf(table.status, clubTeamStatuses)),
    check(
      "club_team_archived_shape",
      sql`(${table.status} = 'archived') = (${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);

export const clubTeamMembers = pgTable(
  "club_team_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => clubTeams.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 16 }).notNull().default("player"),
    jerseyNumber: integer("jersey_number"),
    /** What they play on this team: "Setter", "Libero". */
    position: varchar("position", { length: 40 }),
    isCaptain: boolean("is_captain").notNull().default(false),
    startedOn: date("started_on", { mode: "string" }).notNull(),
    /** The first day they are no longer on the team. Null: still on it. */
    endedOn: date("ended_on", { mode: "string" }),
    endReason: varchar("end_reason", { length: 20 }),
    source: varchar("source", { length: 16 }).notNull().default("staff"),
    addedByPersonId: uuid("added_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("club_team_member_team_idx").on(table.teamId, table.startedOn),
    index("club_team_member_person_idx").on(table.personId, table.startedOn),
    index("club_team_member_org_idx").on(table.organizationId),
    check(
      "club_team_member_role_valid",
      oneOf(table.role, clubTeamMemberRoles),
    ),
    check(
      "club_team_member_source_valid",
      oneOf(table.source, clubTeamMemberSources),
    ),
    check(
      "club_team_member_jersey_valid",
      sql`${table.jerseyNumber} IS NULL OR (${table.role} = 'player' AND ${table.jerseyNumber} BETWEEN 0 AND 99)`,
    ),
    check(
      "club_team_member_captain_plays",
      sql`NOT ${table.isCaptain} OR ${table.role} = 'player'`,
    ),
    check(
      "club_team_member_dates_valid",
      sql`${table.endedOn} IS NULL OR ${table.endedOn} >= ${table.startedOn}`,
    ),
    check(
      "club_team_member_end_reason_valid",
      sql`(${table.endReason} IS NULL OR ${table.endedOn} IS NOT NULL) AND (${nullOrOneOf(table.endReason, clubTeamEndReasons)})`,
    ),
  ],
);

export const playerAthletics = pgTable(
  "player_athletics",
  {
    personId: uuid("person_id")
      .primaryKey()
      .references(() => people.id, { onDelete: "cascade" }),
    hsGraduationYear: integer("hs_graduation_year"),
    highSchoolName: varchar("high_school_name", { length: 160 }),
    /** Null: nobody has said. */
    commitmentStatus: varchar("commitment_status", { length: 16 }),
    committedCollegeName: varchar("committed_college_name", { length: 160 }),
    /** The same college catalog id as `people.college_id`. */
    committedCollegeId: varchar("committed_college_id", { length: 96 }),
    committedOn: date("committed_on", { mode: "string" }),
    source: varchar("source", { length: 12 }).notNull(),
    /** The club that said it, when `source` is `club`. */
    sourceOrganizationId: uuid("source_organization_id").references(
      () => organizations.id,
      { onDelete: "set null" },
    ),
    updatedByPersonId: uuid("updated_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("player_athletics_graduation_idx").on(table.hsGraduationYear),
    check(
      "player_athletics_graduation_valid",
      sql`${table.hsGraduationYear} IS NULL OR ${table.hsGraduationYear} BETWEEN 1950 AND 2100`,
    ),
    check(
      "player_athletics_commitment_valid",
      nullOrOneOf(table.commitmentStatus, collegeCommitmentStatuses),
    ),
    // A commitment always names the college, and nothing else does.
    check(
      "player_athletics_commitment_shape",
      sql`(coalesce(${table.commitmentStatus}, 'uncommitted') <> 'uncommitted') = (${table.committedCollegeName} IS NOT NULL)`,
    ),
    check(
      "player_athletics_college_id_named",
      sql`${table.committedCollegeId} IS NULL OR ${table.committedCollegeName} IS NOT NULL`,
    ),
    check(
      "player_athletics_source_valid",
      oneOf(table.source, playerAthleticsSources),
    ),
  ],
);
