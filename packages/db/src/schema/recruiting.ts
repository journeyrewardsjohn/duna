/**
 * Schema: recruiting (docs/product/recruiting.md). Players put a profile up,
 * colleges search and mark players, clubs see how their players are doing.
 *
 * - `universities`, `university_programs`: a school someone on Duna uses,
 *   and at what level each of its volleyball programs plays. The id is the
 *   college catalog's, the same one as `people.college_id`.
 * - `college_accounts`: what makes an organization a College/University.
 *   Several accounts may share one school. It sees no player until a person
 *   has confirmed that it speaks for the school.
 * - `college_join_requests`: asking a school's account to let you in.
 * - `recruiting_profiles`: the player's page. `live` needs an adult's own
 *   yes, or a verified guardian's for a junior.
 * - `recruiting_family_contacts`: a parent's or the player's email and
 *   mobile number, and who may see each.
 * - `recruiting_profile_colleges`: the player's list of colleges.
 * - `recruiting_club_contacts`: who colleges should call at a club.
 * - `recruiting_favorites`, `recruiting_lists`: a college's own marks.
 * - `recruiting_rulebooks`, `recruiting_rule_checks`: the NCAA and NAIA
 *   rules as approved by a person, and the weekly checks for changes.
 *
 * The graduation year, high school and commitment are the player's own
 * (`player_athletics`), and teams are `club_team_members`; neither is copied.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people } from "../schema";
import {
  at,
  createdAtColumn,
  nullOrOneOf,
  oneOf,
  updatedAtColumn,
} from "./_columns";

export const recruitingProgramValues = [
  "womens-indoor",
  "mens-indoor",
  "womens-beach",
] as const;
export const recruitingBodies = ["ncaa", "naia", "njcaa", "other"] as const;
export const recruitingDivisions = ["I", "II", "III"] as const;
/** `listed`: the 2019 federal filing. `checked`: Duna AI. `confirmed`: a person. */
export const affiliationStandings = ["listed", "checked", "confirmed"] as const;
export const collegeAccountStatuses = [
  "pending",
  "verified",
  "declined",
] as const;
export const collegeJoinStatuses = [
  "pending",
  "accepted",
  "declined",
  "withdrawn",
] as const;
export const recruitingProfileStatuses = ["draft", "live", "paused"] as const;
/** Who colleges are asked to write to first. */
export const recruitingContactRoutes = ["club", "parent", "player"] as const;
export const recruitingContactPeople = ["parent", "player"] as const;
export const playerCollegeStageValues = [
  "interested",
  "talking",
  "visited",
  "offer",
] as const;
export const collegeInterestValues = [
  "watching",
  "interested",
  "priority",
  "offer",
] as const;
export const recruitingRulebookStatuses = [
  "proposed",
  "in-force",
  "superseded",
  "dismissed",
] as const;
export const recruitingRuleCheckResults = [
  "no-change",
  "change-found",
  "failed",
] as const;

export interface RecruitingSource {
  readonly title: string;
  readonly url: string;
}
/** A video from the Film section, or a page somewhere else. */
export type RecruitingFilm =
  | { readonly title: string; readonly videoId: string }
  | { readonly title: string; readonly url: string };

const inPrograms = (column: unknown) =>
  sql`${column} <@ ARRAY['womens-indoor', 'mens-indoor', 'womens-beach']::text[]`;

export const universities = pgTable(
  "universities",
  {
    id: varchar("id", { length: 96 }).primaryKey(),
    name: varchar("name", { length: 200 }).notNull(),
    countryCode: varchar("country_code", { length: 2 }).notNull().default("US"),
    city: varchar("city", { length: 120 }),
    state: varchar("state", { length: 60 }),
    domains: text("domains")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The last time Duna looked its programs up. */
    checkedAt: at("checked_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check("university_country_shape", sql`${table.countryCode} ~ '^[A-Z]{2}$'`),
  ],
);

export const universityPrograms = pgTable(
  "university_programs",
  {
    universityId: varchar("university_id", { length: 96 })
      .notNull()
      .references(() => universities.id, { onDelete: "cascade" }),
    program: varchar("program", { length: 16 }).notNull(),
    offered: boolean("offered").notNull().default(true),
    governingBody: varchar("governing_body", { length: 8 }),
    division: varchar("division", { length: 3 }),
    standing: varchar("standing", { length: 12 }).notNull().default("listed"),
    sources: jsonb("sources")
      .$type<readonly RecruitingSource[]>()
      .notNull()
      .default([]),
    checkedAt: at("checked_at"),
    confirmedByPersonId: uuid("confirmed_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.universityId, table.program] }),
    check(
      "university_program_valid",
      oneOf(table.program, recruitingProgramValues),
    ),
    check(
      "university_program_body_valid",
      nullOrOneOf(table.governingBody, recruitingBodies),
    ),
    check(
      "university_program_division_valid",
      sql`${table.division} IS NULL OR (${table.governingBody} IN ('ncaa', 'njcaa') AND ${oneOf(table.division, recruitingDivisions)})`,
    ),
    check(
      "university_program_standing_valid",
      oneOf(table.standing, affiliationStandings),
    ),
  ],
);

export const collegeAccounts = pgTable(
  "college_accounts",
  {
    organizationId: uuid("organization_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    universityId: varchar("university_id", { length: 96 })
      .notNull()
      .references(() => universities.id),
    programs: text("programs").array().notNull(),
    status: varchar("status", { length: 12 }).notNull().default("pending"),
    /** The coach's page in the staff directory, for whoever reviews it. */
    staffPageUrl: text("staff_page_url"),
    roleTitle: varchar("role_title", { length: 80 }),
    reviewedByPersonId: uuid("reviewed_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    reviewedAt: at("reviewed_at"),
    /** Said to the college when it was not confirmed. */
    reviewNote: varchar("review_note", { length: 300 }),
    /** Whether players may learn that this college marked them. */
    sharesInterest: boolean("shares_interest").notNull().default(true),
    createdByPersonId: uuid("created_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("college_account_university_idx").on(table.universityId),
    index("college_account_status_idx").on(table.status, table.createdAt),
    check(
      "college_account_status_valid",
      oneOf(table.status, collegeAccountStatuses),
    ),
    check(
      "college_account_programs_valid",
      sql`cardinality(${table.programs}) >= 1 AND ${inPrograms(table.programs)}`,
    ),
    check(
      "college_account_reviewed",
      sql`(${table.status} = 'pending') = (${table.reviewedAt} IS NULL)`,
    ),
  ],
);

export const collegeJoinRequests = pgTable(
  "college_join_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The college account being asked. */
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    message: varchar("message", { length: 300 }),
    status: varchar("status", { length: 12 }).notNull().default("pending"),
    answeredByPersonId: uuid("answered_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    answeredAt: at("answered_at"),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("college_join_request_open_unique")
      .on(table.organizationId, table.personId)
      .where(sql`${table.status} = 'pending'`),
    index("college_join_request_person_idx").on(table.personId),
    check(
      "college_join_request_status_valid",
      oneOf(table.status, collegeJoinStatuses),
    ),
    check(
      "college_join_request_answered",
      sql`(${table.status} = 'pending') = (${table.answeredAt} IS NULL)`,
    ),
  ],
);

export const recruitingProfiles = pgTable(
  "recruiting_profiles",
  {
    personId: uuid("person_id")
      .primaryKey()
      .references(() => people.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 8 }).notNull().default("draft"),
    programs: text("programs")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    positions: text("positions")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    homeCountry: varchar("home_country", { length: 2 }),
    /** "CA" in the United States; the family's own words elsewhere. */
    homeState: varchar("home_state", { length: 60 }),
    /** On a 4.0 scale, as the family gives it. */
    gpa: numeric("gpa", { precision: 3, scale: 2 }),
    standingReachMm: integer("standing_reach_mm"),
    attackTouchMm: integer("attack_touch_mm"),
    blockTouchMm: integer("block_touch_mm"),
    academicInterests: varchar("academic_interests", { length: 160 }),
    about: varchar("about", { length: 1000 }),
    films: jsonb("films")
      .$type<readonly RecruitingFilm[]>()
      .notNull()
      .default([]),
    /** Colleges may see which tournaments they are entered in. */
    sharesSchedule: boolean("shares_schedule").notNull().default(true),
    /** Their club may see their list and which colleges are interested. */
    sharesWithClub: boolean("shares_with_club").notNull().default(true),
    /** On the open web page: first name and last initial for a junior. */
    listedPublicly: boolean("listed_publicly").notNull().default(false),
    /** The club colleges are sent to; the family chooses it. */
    clubOrganizationId: uuid("club_organization_id").references(
      () => organizations.id,
      { onDelete: "set null" },
    ),
    contactRoute: varchar("contact_route", { length: 8 })
      .notNull()
      .default("club"),
    /** Who said yes to colleges seeing it, and when. */
    allowedByPersonId: uuid("allowed_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    allowedAt: at("allowed_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("recruiting_profile_live_idx")
      .on(table.updatedAt)
      .where(sql`${table.status} = 'live'`),
    index("recruiting_profile_club_idx").on(table.clubOrganizationId),
    check(
      "recruiting_profile_status_valid",
      oneOf(table.status, recruitingProfileStatuses),
    ),
    check("recruiting_profile_programs_valid", inPrograms(table.programs)),
    check(
      "recruiting_profile_live_allowed",
      sql`${table.status} <> 'live' OR (${table.allowedAt} IS NOT NULL AND cardinality(${table.programs}) >= 1)`,
    ),
    check(
      "recruiting_profile_gpa_valid",
      sql`${table.gpa} IS NULL OR ${table.gpa} BETWEEN 0 AND 5`,
    ),
    check(
      "recruiting_profile_contact_valid",
      oneOf(table.contactRoute, recruitingContactRoutes),
    ),
    check(
      "recruiting_profile_country_shape",
      sql`${table.homeCountry} IS NULL OR ${table.homeCountry} ~ '^[A-Z]{2}$'`,
    ),
    check(
      "recruiting_profile_measures_valid",
      sql`coalesce(${table.standingReachMm}, 2000) BETWEEN 1000 AND 4500 AND coalesce(${table.attackTouchMm}, 2000) BETWEEN 1000 AND 4500 AND coalesce(${table.blockTouchMm}, 2000) BETWEEN 1000 AND 4500`,
    ),
  ],
);

/**
 * The family's own email and mobile number, each with who may see it. A
 * college still waits for the day its rules let it write to the class.
 */
export const recruitingFamilyContacts = pgTable(
  "recruiting_family_contacts",
  {
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    whose: varchar("whose", { length: 8 }).notNull(),
    name: varchar("name", { length: 120 }),
    email: varchar("email", { length: 254 }),
    phone: varchar("phone", { length: 20 }),
    emailToColleges: boolean("email_to_colleges").notNull().default(false),
    emailToClub: boolean("email_to_club").notNull().default(false),
    phoneToColleges: boolean("phone_to_colleges").notNull().default(false),
    phoneToClub: boolean("phone_to_club").notNull().default(false),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.personId, table.whose] }),
    check(
      "recruiting_family_contact_whose_valid",
      oneOf(table.whose, recruitingContactPeople),
    ),
    check(
      "recruiting_family_contact_shares_something",
      sql`(${table.email} IS NOT NULL OR NOT (${table.emailToColleges} OR ${table.emailToClub})) AND (${table.phone} IS NOT NULL OR NOT (${table.phoneToColleges} OR ${table.phoneToClub}))`,
    ),
  ],
);

export const recruitingProfileColleges = pgTable(
  "recruiting_profile_colleges",
  {
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    universityId: varchar("university_id", { length: 96 })
      .notNull()
      .references(() => universities.id),
    /** 1 is the top choice. */
    rank: integer("rank").notNull(),
    stage: varchar("stage", { length: 12 }).notNull().default("interested"),
    /** Only the player and their family read it. */
    note: varchar("note", { length: 500 }),
    /** The college may see it is on the list; never where. */
    visibleToCollege: boolean("visible_to_college").notNull().default(true),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.personId, table.universityId] }),
    index("recruiting_profile_college_university_idx").on(table.universityId),
    check(
      "recruiting_profile_college_rank_valid",
      sql`${table.rank} BETWEEN 1 AND 100`,
    ),
    check(
      "recruiting_profile_college_stage_valid",
      oneOf(table.stage, playerCollegeStageValues),
    ),
  ],
);

export const recruitingClubContacts = pgTable("recruiting_club_contacts", {
  organizationId: uuid("organization_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 120 }).notNull(),
  title: varchar("title", { length: 80 }),
  email: varchar("email", { length: 254 }).notNull(),
  phone: varchar("phone", { length: 24 }),
  updatedByPersonId: uuid("updated_by_person_id").references(() => people.id, {
    onDelete: "set null",
  }),
  updatedAt: updatedAtColumn(),
});

export const recruitingFavorites = pgTable(
  "recruiting_favorites",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    interest: varchar("interest", { length: 12 }).notNull().default("watching"),
    /** Off keeps this one mark to the college's own staff. */
    shared: boolean("shared").notNull().default(true),
    /** Only the college's staff read it. */
    note: varchar("note", { length: 2000 }),
    createdByPersonId: uuid("created_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.personId] }),
    index("recruiting_favorite_person_idx").on(table.personId),
    check(
      "recruiting_favorite_interest_valid",
      oneOf(table.interest, collegeInterestValues),
    ),
  ],
);

export const recruitingLists = pgTable(
  "recruiting_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 60 }).notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("recruiting_list_name_unique").on(
      table.organizationId,
      sql`lower(${table.name})`,
    ),
  ],
);

export const recruitingListPlayers = pgTable(
  "recruiting_list_players",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => recruitingLists.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.listId, table.personId] }),
    index("recruiting_list_player_person_idx").on(table.personId),
  ],
);

export const recruitingRulebooks = pgTable(
  "recruiting_rulebooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "ncaa-i-womens-indoor": see `rulebookKey` in @duna/core. */
    key: varchar("key", { length: 40 }).notNull(),
    /** This season and the next can be in force side by side. */
    seasonStart: date("season_start").notNull(),
    /** A RecruitingRulebook, read through its Zod schema. */
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    status: varchar("status", { length: 12 }).notNull().default("proposed"),
    /** What changed, in words, for the person who approves it. */
    summary: varchar("summary", { length: 2000 }).notNull(),
    sources: jsonb("sources")
      .$type<readonly RecruitingSource[]>()
      .notNull()
      .default([]),
    reviewedByPersonId: uuid("reviewed_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    reviewedAt: at("reviewed_at"),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("recruiting_rulebook_in_force_unique")
      .on(table.key, table.seasonStart)
      .where(sql`${table.status} = 'in-force'`),
    index("recruiting_rulebook_key_idx").on(table.key, table.createdAt),
    check(
      "recruiting_rulebook_status_valid",
      oneOf(table.status, recruitingRulebookStatuses),
    ),
    // Duna AI proposes; a rule never takes effect without a person.
    check(
      "recruiting_rulebook_person_approved",
      sql`${table.status} <> 'in-force' OR ${table.reviewedAt} IS NOT NULL`,
    ),
  ],
);

export const recruitingRuleChecks = pgTable(
  "recruiting_rule_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 40 }).notNull(),
    result: varchar("result", { length: 12 }).notNull(),
    summary: varchar("summary", { length: 2000 }).notNull(),
    /** SHA-256 of each official document read, by address. */
    documentHashes: jsonb("document_hashes")
      .$type<Readonly<Record<string, string>>>()
      .notNull()
      .default({}),
    proposedRulebookId: uuid("proposed_rulebook_id").references(
      () => recruitingRulebooks.id,
      { onDelete: "set null" },
    ),
    checkedAt: at("checked_at").notNull(),
  },
  (table) => [
    index("recruiting_rule_check_key_idx").on(table.key, table.checkedAt),
    check(
      "recruiting_rule_check_result_valid",
      oneOf(table.result, recruitingRuleCheckResults),
    ),
  ],
);
