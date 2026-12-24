/**
 * Contract: club-teams. A club's standing teams and their dated rosters, and
 * the roster import that fills them. Procedures: `operator.clubTeams.*` (HQ)
 * and, for a director signed in on the website, `player.clubEntries.rosters.*`.
 * Rules: docs/product/club-teams.md.
 *
 * A player's and a parent's email address only appears in the shapes staff
 * of the player's own club read.
 */
import {
  clubTeamDisciplines,
  clubTeamEndReasons,
  clubTeamGenders,
  clubTeamKinds,
  clubTeamMemberRoles,
  collegeCommitmentStatuses,
} from "@duna/db/schema";
import { z } from "zod";
import { w3DateTimeSchema, w3IdSchema } from "./w3-common";

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => value || undefined);
const emailField = z
  .union([z.literal(""), z.email().max(254)])
  .optional()
  .transform((value) => value?.trim().toLowerCase() || undefined);

export const clubTeamsKindSchema = z.enum(clubTeamKinds);
export const clubTeamsGenderSchema = z.enum(clubTeamGenders);
export const clubTeamsDisciplineSchema = z.enum(clubTeamDisciplines);
export const clubTeamsRoleSchema = z.enum(clubTeamMemberRoles);
export const clubTeamsEndReasonSchema = z.enum(clubTeamEndReasons);
export const clubTeamsCommitmentSchema = z.enum(collegeCommitmentStatuses);
export const clubTeamsJerseySchema = z.number().int().min(0).max(99);
export const clubTeamsGraduationYearSchema = z
  .number()
  .int()
  .min(1950)
  .max(2100);

export const clubTeamsTeamSchema = z.object({
  id: w3IdSchema,
  name: z.string(),
  kind: clubTeamsKindSchema,
  discipline: clubTeamsDisciplineSchema,
  gender: clubTeamsGenderSchema.optional(),
  ageLimit: z.number().int().optional(),
  level: z.string().optional(),
  externalCode: z.string().optional(),
  status: z.enum(["active", "archived"]),
  program: z.object({ id: w3IdSchema, name: z.string() }).optional(),
  players: z.number().int().nonnegative(),
  /** Players whose spot is held by someone with a Duna account. */
  onDuna: z.number().int().nonnegative(),
  coaches: z.array(z.string()),
});
export type ClubTeamsTeam = z.infer<typeof clubTeamsTeamSchema>;

export const clubTeamsInvitationStateSchema = z.enum([
  /** No address to write to yet. */
  "needs-email",
  "ready",
  "queued",
  "sent",
  "failed",
  "joined",
]);
export type ClubTeamsInvitationState = z.infer<
  typeof clubTeamsInvitationStateSchema
>;

export const clubTeamsMemberSchema = z.object({
  /** The spell on this team, not the person. */
  id: w3IdSchema,
  personId: w3IdSchema,
  displayName: z.string(),
  avatarUrl: z.string().optional(),
  role: clubTeamsRoleSchema,
  jerseyNumber: clubTeamsJerseySchema.optional(),
  position: z.string().optional(),
  isCaptain: z.boolean(),
  isMinor: z.boolean(),
  startedOn: z.string(),
  endedOn: z.string().optional(),
  endReason: clubTeamsEndReasonSchema.optional(),
  graduationYear: clubTeamsGraduationYearSchema.optional(),
  highSchool: z.string().optional(),
  commitment: clubTeamsCommitmentSchema.optional(),
  college: z.string().optional(),
  /** Their Duna account is linked to this club. */
  onDuna: z.boolean(),
});
export type ClubTeamsMember = z.infer<typeof clubTeamsMemberSchema>;

export const clubTeamsEventSchema = z.object({
  entryId: w3IdSchema,
  title: z.string(),
  slug: z.string(),
  startsAt: w3DateTimeSchema,
  endsAt: w3DateTimeSchema,
  timezone: z.string(),
  venue: z.string().optional(),
  divisionName: z.string(),
  status: z.enum(["held", "entered", "waitlisted", "withdrawn"]),
  rosterSubmitted: z.boolean(),
});

export const clubTeamsDetailSchema = z.object({
  team: clubTeamsTeamSchema,
  roster: z.array(clubTeamsMemberSchema),
  /** Everyone who left, latest first. */
  former: z.array(clubTeamsMemberSchema),
  events: z.array(clubTeamsEventSchema),
});
export type ClubTeamsDetail = z.infer<typeof clubTeamsDetailSchema>;

export const clubTeamsListSchema = z.object({
  teams: z.array(clubTeamsTeamSchema),
  /** Programs a team may follow. */
  programs: z.array(z.object({ id: w3IdSchema, name: z.string() })),
});
export type ClubTeamsList = z.infer<typeof clubTeamsListSchema>;

export const clubTeamsGetInputSchema = z.object({ teamId: w3IdSchema });

const teamFields = {
  name: text(80),
  kind: clubTeamsKindSchema,
  discipline: clubTeamsDisciplineSchema,
  gender: clubTeamsGenderSchema.optional(),
  ageLimit: z.number().int().min(6).max(23).optional(),
  level: optionalText(40),
  externalCode: optionalText(32),
  programId: w3IdSchema.optional(),
};
export const clubTeamsSaveInputSchema = z.object({
  /** Absent: a new team. */
  teamId: w3IdSchema.optional(),
  ...teamFields,
  idempotencyKey: z.string().min(8).max(128),
});
export const clubTeamsArchiveInputSchema = z.object({
  teamId: w3IdSchema,
  archived: z.boolean(),
  idempotencyKey: z.string().min(8).max(128),
});

const memberFields = {
  role: clubTeamsRoleSchema,
  jerseyNumber: clubTeamsJerseySchema.optional(),
  position: optionalText(40),
  isCaptain: z.boolean().default(false),
  graduationYear: clubTeamsGraduationYearSchema.optional(),
  highSchool: optionalText(160),
  commitment: clubTeamsCommitmentSchema.optional(),
  college: optionalText(160),
};
export const clubTeamsAddMemberInputSchema = z.object({
  teamId: w3IdSchema,
  person: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("existing"), personId: w3IdSchema }),
    z.object({ kind: z.literal("new"), name: text(120) }),
  ]),
  ...memberFields,
  startedOn: z.iso.date().optional(),
  idempotencyKey: z.string().min(8).max(128),
});
export const clubTeamsUpdateMemberInputSchema = z.object({
  memberId: w3IdSchema,
  ...memberFields,
  idempotencyKey: z.string().min(8).max(128),
});
export const clubTeamsEndMemberInputSchema = z.object({
  memberId: w3IdSchema,
  reason: clubTeamsEndReasonSchema,
  /** Joins this team of the same club on the same day. */
  moveToTeamId: w3IdSchema.optional(),
  endedOn: z.iso.date().optional(),
  idempotencyKey: z.string().min(8).max(128),
});

// ---------------------------------------------------------------------------
// Reading rosters
// ---------------------------------------------------------------------------

export const clubRosterProblemSchema = z.enum([
  "jersey-taken",
  "listed-twice",
  "no-parent-email",
  "no-email",
  "college-missing",
]);
export type ClubRosterProblem = z.infer<typeof clubRosterProblemSchema>;

/** One person as read, with the director's changes. */
export const clubRosterDraftPersonSchema = z.object({
  id: w3IdSchema,
  name: text(120),
  role: clubTeamsRoleSchema,
  jerseyNumber: clubTeamsJerseySchema.optional(),
  position: optionalText(40),
  isCaptain: z.boolean().default(false),
  birthDate: z.iso.date().optional(),
  graduationYear: clubTeamsGraduationYearSchema.optional(),
  highSchool: optionalText(160),
  commitment: clubTeamsCommitmentSchema.optional(),
  college: optionalText(160),
  playerEmail: emailField,
  parentName: optionalText(120),
  parentEmail: emailField,
  /** Already one of the club's people: the same record is used again. */
  personId: w3IdSchema.optional(),
});
export type ClubRosterDraftPerson = z.infer<typeof clubRosterDraftPersonSchema>;

export const clubRosterDraftTeamSchema = z.object({
  id: w3IdSchema,
  name: text(80),
  gender: clubTeamsGenderSchema.optional(),
  ageLimit: z.number().int().min(6).max(23).optional(),
  /** False: found, and left out by the director. */
  included: z.boolean().default(true),
  /** One of the club's teams: people are added to it or updated, never removed. */
  clubTeamId: w3IdSchema.optional(),
  /** The place in the tournament this roster is handed in for. */
  entryTeamId: w3IdSchema.optional(),
  people: z.array(clubRosterDraftPersonSchema).max(40),
});
export type ClubRosterDraftTeam = z.infer<typeof clubRosterDraftTeamSchema>;

export const clubRosterDraftSchema = z.object({
  teams: z.array(clubRosterDraftTeamSchema).max(200),
});
export type ClubRosterDraft = z.infer<typeof clubRosterDraftSchema>;

export const clubRosterSourceSchema = z.object({
  id: w3IdSchema,
  kind: z.enum(["file", "text", "website"]),
  name: z.string(),
  outcome: z.enum(["read", "nothing-found", "partly-read", "refused"]),
  teams: z.number().int().nonnegative(),
  people: z.number().int().nonnegative(),
  /** What a person should know, in words: a sheet that could not be read. */
  note: z.string().optional(),
  /** The site asks tools not to read it; the director may allow it. */
  needsPermission: z.boolean().optional(),
});
export type ClubRosterSource = z.infer<typeof clubRosterSourceSchema>;

export const clubRosterImportSchema = z.object({
  id: w3IdSchema,
  status: z.enum(["reading", "review", "applied", "failed", "cancelled"]),
  version: z.number().int().positive(),
  sources: z.array(clubRosterSourceSchema),
  draft: clubRosterDraftSchema,
  /** By draft person id. */
  problems: z.record(z.string(), z.array(clubRosterProblemSchema)),
  /** Draft person ids whose address belongs to a verified Duna account. */
  onDuna: z.array(z.string()),
  /** False: spreadsheets only; documents and photos need the reader. */
  readsDocuments: z.boolean(),
  readsWebsites: z.boolean(),
});
export type ClubRosterImport = z.infer<typeof clubRosterImportSchema>;

/** A file over this is refused before it is sent. */
export const CLUB_ROSTER_FILE_MAX_BYTES = 3_000_000;
export const CLUB_ROSTER_SOURCES_MAX = 20;

const importKey = {
  importId: w3IdSchema,
  version: z.number().int().positive(),
};
/** Opens the review under way for this entry (or for the club), or starts it. */
export const clubRosterOpenInputSchema = z.object({
  entryId: w3IdSchema.optional(),
});
/** Adds to whatever the draft holds by then, so it needs no version. */
export const clubRosterReadInputSchema = z.object({
  importId: w3IdSchema,
  source: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("file"),
      name: text(200),
      /** Base64 without a data: prefix. */
      content: z
        .string()
        .min(1)
        .max(Math.ceil(CLUB_ROSTER_FILE_MAX_BYTES / 3) * 4 + 8),
    }),
    z.object({
      kind: z.literal("text"),
      text: z.string().trim().min(3).max(60_000),
    }),
    z.object({
      kind: z.literal("website"),
      url: z.string().trim().min(4).max(2_000),
      allowReading: z.boolean().optional(),
    }),
  ]),
});
export const clubRosterSaveInputSchema = z.object({
  ...importKey,
  draft: clubRosterDraftSchema,
});
export const clubRosterCloseInputSchema = z.object({ importId: w3IdSchema });
export const clubRosterApplyInputSchema = z.object({
  ...importKey,
  idempotencyKey: z.string().min(8).max(128),
});
export const clubRosterApplyResultSchema = z.object({
  teams: z.number().int().nonnegative(),
  players: z.number().int().nonnegative(),
  rostersSubmitted: z.number().int().nonnegative(),
});
export type ClubRosterApplyResult = z.infer<typeof clubRosterApplyResultSchema>;
