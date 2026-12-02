/**
 * Contract: training-teams (TEAMS-A). Tryouts on a training program, the
 * program's team set (draft → scheduled → published), the reveal and the
 * team page. Procedures: `operator.trainingTeams.*` (HQ and Pro) and
 * `player.trainingTeams.*` (Player, native and web). The full list with
 * inputs, outputs and errors is in docs/plan/tryouts-teams.md.
 *
 * Privacy is part of the shape: coach scores and tryout notes exist only in
 * the operator attendee and draft schemas. No player schema has a field for
 * them, and tRPC parses every output, so an extra field could never leave.
 */
import {
  trainingTeamCoachRoles,
  trainingTeamColourKeys,
  trainingTeamResultOutcomes,
  trainingTeamSetStatuses,
  trainingTryoutAttendanceStates,
  trainingTryoutSignupSources,
} from "@duna/db/schema";
import { z } from "zod";
import { w3DateTimeSchema, w3IdSchema, w3PersonRefSchema } from "./w3-common";

export const trainingTeamsColourKeySchema = z.enum(trainingTeamColourKeys);
export const trainingTeamsCoachRoleSchema = z.enum(trainingTeamCoachRoles);
export const trainingTeamsSetStatusSchema = z.enum(trainingTeamSetStatuses);
export const trainingTeamsAttendanceSchema = z.enum(
  trainingTryoutAttendanceStates,
);
export const trainingTeamsSignupSourceSchema = z.enum(
  trainingTryoutSignupSources,
);
export const trainingTeamsOutcomeSchema = z.enum(trainingTeamResultOutcomes);
export const trainingTeamsPersonSchema = w3PersonRefSchema;

/** A coach score: 1 to 5 in half steps. */
export const trainingTeamsScoreSchema = z
  .number()
  .min(1)
  .max(5)
  .refine((value) => Number.isInteger(value * 2), "Use half steps.");

const textField = (max: number) => z.string().trim().min(1).max(max);

// ------------------------------------------------------------------ tryouts

export const trainingTeamsTryoutSchema = z.object({
  id: w3IdSchema,
  programId: w3IdSchema,
  title: z.string().min(1),
  startsAt: w3DateTimeSchema,
  endsAt: w3DateTimeSchema,
  timezone: z.string().min(1),
  venueId: w3IdSchema.optional(),
  venueName: z.string().optional(),
  placeNote: z.string().optional(),
  note: z.string().optional(),
  signupOpen: z.boolean(),
  status: z.enum(["scheduled", "cancelled"]),
  cancellationReason: z.string().optional(),
  counts: z.object({
    signedUp: z.number().int().min(0),
    attended: z.number().int().min(0),
    absent: z.number().int().min(0),
  }),
});

export const trainingTeamsTryoutsSchema = z.object({
  programId: w3IdSchema,
  programTitle: z.string(),
  timezone: z.string(),
  items: z.array(trainingTeamsTryoutSchema),
});

export const trainingTeamsProgramInputSchema = z.object({
  programId: w3IdSchema,
});
export const trainingTeamsTryoutInputSchema = z.object({
  tryoutId: w3IdSchema,
});

export const trainingTeamsCreateTryoutInputSchema = z
  .object({
    programId: w3IdSchema,
    title: textField(120).optional(),
    startsAt: w3DateTimeSchema,
    endsAt: w3DateTimeSchema,
    venueId: w3IdSchema.optional(),
    placeNote: textField(240).optional(),
    note: textField(2_000).optional(),
    signupOpen: z.boolean().default(true),
  })
  .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    message: "A tryout ends after it starts.",
    path: ["endsAt"],
  });

export const trainingTeamsUpdateTryoutInputSchema = z.object({
  tryoutId: w3IdSchema,
  title: textField(120).optional(),
  startsAt: w3DateTimeSchema.optional(),
  endsAt: w3DateTimeSchema.optional(),
  venueId: w3IdSchema.nullable().optional(),
  placeNote: textField(240).nullable().optional(),
  note: textField(2_000).nullable().optional(),
  signupOpen: z.boolean().optional(),
});

export const trainingTeamsCancelTryoutInputSchema = z.object({
  tryoutId: w3IdSchema,
  reason: textField(500),
});

/** Staff-only: a person on a tryout's list with attendance, score and note. */
export const trainingTeamsAttendeeSchema = z.object({
  person: trainingTeamsPersonSchema,
  isMinor: z.boolean(),
  source: trainingTeamsSignupSourceSchema,
  attendance: trainingTeamsAttendanceSchema,
  score: z.number().min(1).max(5).optional(),
  note: z.string().optional(),
  signedUpAt: w3DateTimeSchema,
});

export const trainingTeamsAttendeesSchema = z.object({
  tryoutId: w3IdSchema,
  items: z.array(trainingTeamsAttendeeSchema),
});

export const trainingTeamsAttendeeInputSchema = z.object({
  tryoutId: w3IdSchema,
  personId: w3IdSchema,
});

export const trainingTeamsMarkAttendanceInputSchema = z.object({
  tryoutId: w3IdSchema,
  personId: w3IdSchema,
  attendance: trainingTeamsAttendanceSchema,
});

/** `null` clears; leaving a field out keeps it. */
export const trainingTeamsScoreAttendeeInputSchema = z.object({
  tryoutId: w3IdSchema,
  personId: w3IdSchema,
  score: trainingTeamsScoreSchema.nullable().optional(),
  note: textField(2_000).nullable().optional(),
});

// ------------------------------------------------------------------- draft

export const trainingTeamsTeamCoachSchema = z.object({
  person: trainingTeamsPersonSchema,
  role: trainingTeamsCoachRoleSchema,
});

export const trainingTeamsDraftPlayerSchema = z.object({
  person: trainingTeamsPersonSchema,
  isMinor: z.boolean(),
  /** Attended at least one of the program's tryouts. */
  attended: z.boolean(),
  /** Staff-only: the average coach score across the program's tryouts. */
  averageScore: z.number().min(1).max(5).optional(),
});

export const trainingTeamsDraftTeamSchema = z.object({
  id: w3IdSchema,
  name: z.string().min(1),
  colourKey: trainingTeamsColourKeySchema,
  playerLimit: z.number().int().min(1).max(60).optional(),
  sortOrder: z.number().int(),
  status: z.enum(["draft", "active"]),
  coaches: z.array(trainingTeamsTeamCoachSchema),
  players: z.array(trainingTeamsDraftPlayerSchema),
});

export const trainingTeamsNotPlacedSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("note"),
    note: textField(1_000),
    nextProgramId: w3IdSchema.optional(),
  }),
  z.object({ mode: z.literal("do-not-notify") }),
]);

/**
 * The team builder. `version` is 0 until the first change creates the set;
 * every write sends the version it saw.
 */
export const trainingTeamsDraftSchema = z.object({
  programId: w3IdSchema,
  programTitle: z.string(),
  timezone: z.string(),
  setId: w3IdSchema.optional(),
  status: trainingTeamsSetStatusSchema,
  version: z.number().int().min(0),
  publishAt: w3DateTimeSchema.optional(),
  publishedAt: w3DateTimeSchema.optional(),
  publishedBy: trainingTeamsPersonSchema.optional(),
  notPlaced: trainingTeamsNotPlacedSchema.optional(),
  /** Whether the caller may publish (owner, manager, program lead coach). */
  canPublish: z.boolean(),
  teams: z.array(trainingTeamsDraftTeamSchema),
  /** Everyone on a tryout list who is on no team, "did not attend" included. */
  unplaced: z.array(trainingTeamsDraftPlayerSchema),
});

/** A draft write: saved, or refused as stale with the draft as it is now. */
export const trainingTeamsDraftWriteSchema = z.object({
  outcome: z.enum(["saved", "stale"]),
  draft: trainingTeamsDraftSchema,
});

const versioned = { programId: w3IdSchema, version: z.number().int().min(0) };

export const trainingTeamsCreateTeamInputSchema = z.object({
  ...versioned,
  name: textField(60),
  colourKey: trainingTeamsColourKeySchema,
  playerLimit: z.number().int().min(1).max(60).optional(),
});
export const trainingTeamsRenameTeamInputSchema = z.object({
  ...versioned,
  teamId: w3IdSchema,
  name: textField(60),
});
export const trainingTeamsRecolourTeamInputSchema = z.object({
  ...versioned,
  teamId: w3IdSchema,
  colourKey: trainingTeamsColourKeySchema,
});
export const trainingTeamsSetTeamLimitInputSchema = z.object({
  ...versioned,
  teamId: w3IdSchema,
  playerLimit: z.number().int().min(1).max(60).nullable(),
});
export const trainingTeamsTeamInputSchema = z.object({
  ...versioned,
  teamId: w3IdSchema,
});
export const trainingTeamsSetCoachInputSchema = z.object({
  ...versioned,
  teamId: w3IdSchema,
  personId: w3IdSchema,
  role: trainingTeamsCoachRoleSchema,
});
export const trainingTeamsRemoveCoachInputSchema = z.object({
  ...versioned,
  teamId: w3IdSchema,
  personId: w3IdSchema,
});
export const trainingTeamsPlacePlayerInputSchema = z.object({
  ...versioned,
  teamId: w3IdSchema,
  personId: w3IdSchema,
});
export const trainingTeamsMovePlayerInputSchema = z.object({
  ...versioned,
  personId: w3IdSchema,
  toTeamId: w3IdSchema,
});
/** After publishing, `note` (staff-only) is required. */
export const trainingTeamsUnplacePlayerInputSchema = z.object({
  ...versioned,
  personId: w3IdSchema,
  note: textField(1_000).optional(),
});

// ----------------------------------------------------------------- publish

export const trainingTeamsPublishProblemSchema = z.object({
  code: z.enum([
    "no-teams",
    "team-without-head-coach",
    "team-without-players",
    "team-over-limit",
    "not-placed-choice-required",
    "already-published",
  ]),
  teamId: w3IdSchema.optional(),
  message: z.string(),
});

export const trainingTeamsPublishCheckSchema = z.object({
  ready: z.boolean(),
  /** Problems that block publishing when no not-placed choice is sent. */
  problems: z.array(trainingTeamsPublishProblemSchema),
  counts: z.object({
    teams: z.number().int().min(0),
    placed: z.number().int().min(0),
    attendedNotPlaced: z.number().int().min(0),
  }),
  attendedNotPlaced: z.array(trainingTeamsPersonSchema),
  /**
   * Verified guardians who get their own notice: those of the placed
   * juniors, and of everyone told when the club's note goes to the people
   * who came and were not placed. Each guardian counts once.
   */
  guardians: z
    .object({
      placed: z.number().int().min(0),
      withNotPlaced: z.number().int().min(0),
    })
    .optional(),
});

export const trainingTeamsPublishNowInputSchema = z.object({
  ...versioned,
  notPlaced: trainingTeamsNotPlacedSchema.optional(),
});
export const trainingTeamsSchedulePublishInputSchema = z.object({
  ...versioned,
  /** An instant; the UI picks it in the program's timezone (`draft.timezone`). */
  publishAt: w3DateTimeSchema,
  notPlaced: trainingTeamsNotPlacedSchema.optional(),
});
export const trainingTeamsVersionInputSchema = z.object(versioned);

export const trainingTeamsChangeSchema = z.object({
  id: w3IdSchema,
  kind: z.enum([
    "added",
    "moved",
    "removed",
    "coach-set",
    "coach-removed",
    "renamed",
    "recoloured",
  ]),
  teamId: w3IdSchema.optional(),
  fromTeamId: w3IdSchema.optional(),
  person: trainingTeamsPersonSchema.optional(),
  coachRole: trainingTeamsCoachRoleSchema.optional(),
  /** Staff-only (the removal note). */
  note: z.string().optional(),
  noticeCount: z.number().int().min(0),
  actor: trainingTeamsPersonSchema.optional(),
  createdAt: w3DateTimeSchema,
});
export const trainingTeamsChangesSchema = z.object({
  items: z.array(trainingTeamsChangeSchema),
});

// ---------------------------------------------------------- team (shared)

/** A teammate as other players see them: juniors as "Ada L.", photo only if shown to the club. */
export const trainingTeamsTeammateSchema = z.object({
  personId: w3IdSchema,
  displayName: z.string().min(1),
  initials: z.string().min(1).max(3).optional(),
  avatarUrl: z.url().optional(),
});

export const trainingTeamsPracticeSchema = z.object({
  id: w3IdSchema,
  title: z.string(),
  startsAt: w3DateTimeSchema,
  endsAt: w3DateTimeSchema,
  timezone: z.string(),
  venueName: z.string().optional(),
});

export const trainingTeamsTeamPageSchema = z.object({
  teamId: w3IdSchema,
  /**
   * Player view only: the result that put the person this page is read for
   * on this team, for "Replay the reveal". Absent when they have none.
   */
  resultId: w3IdSchema.optional(),
  programId: w3IdSchema,
  programTitle: z.string(),
  organizationName: z.string(),
  name: z.string(),
  colourKey: trainingTeamsColourKeySchema,
  headCoach: trainingTeamsPersonSchema.optional(),
  assistants: z.array(trainingTeamsPersonSchema),
  players: z.array(trainingTeamsTeammateSchema),
  nextPractices: z.array(trainingTeamsPracticeSchema),
});

/** Pro: the published teams the caller coaches. */
export const trainingTeamsMyTeamsSchema = z.object({
  items: z.array(
    trainingTeamsTeamPageSchema.extend({
      role: trainingTeamsCoachRoleSchema,
    }),
  ),
});

// ------------------------------------------------------------------ player

export const trainingTeamsActorInputSchema = z.object({
  /** A junior the caller is a verified guardian of; the caller by default. */
  personId: w3IdSchema.optional(),
});

export const trainingTeamsOpenTryoutsInputSchema = z.object({
  programId: w3IdSchema.optional(),
});

export const trainingTeamsOpenTryoutSchema = z.object({
  id: w3IdSchema,
  programId: w3IdSchema,
  programTitle: z.string(),
  organizationName: z.string(),
  title: z.string(),
  startsAt: w3DateTimeSchema,
  endsAt: w3DateTimeSchema,
  timezone: z.string(),
  venueName: z.string().optional(),
  placeNote: z.string().optional(),
  note: z.string().optional(),
  signupOpen: z.boolean(),
  /** The caller and each junior they act for: signed up or not. */
  people: z.array(
    z.object({
      personId: w3IdSchema,
      displayName: z.string(),
      self: z.boolean(),
      signedUp: z.boolean(),
    }),
  ),
});
export const trainingTeamsOpenTryoutsSchema = z.object({
  items: z.array(trainingTeamsOpenTryoutSchema),
});

export const trainingTeamsSignUpInputSchema = z.object({
  tryoutId: w3IdSchema,
  personId: w3IdSchema.optional(),
});

/** One result card: sealed until opened; never a team name while sealed. */
export const trainingTeamsResultCardSchema = z.object({
  resultId: w3IdSchema,
  programId: w3IdSchema,
  programTitle: z.string(),
  organizationName: z.string(),
  person: z.object({ personId: w3IdSchema, displayName: z.string() }),
  /** True when the caller is the junior's verified guardian. */
  actingAsGuardian: z.boolean(),
  state: z.enum(["sealed", "opened", "not-placed"]),
  publishedAt: w3DateTimeSchema,
  /** The program's timezone, for the time on the card. */
  timezone: z.string().min(1).optional(),
  /** Present once opened, for the "replay" link. */
  teamId: w3IdSchema.optional(),
});
export const trainingTeamsMyResultsSchema = z.object({
  items: z.array(trainingTeamsResultCardSchema),
});

export const trainingTeamsResultInputSchema = z.object({
  resultId: w3IdSchema,
});

export const trainingTeamsRevealSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("made"),
    resultId: w3IdSchema,
    person: z.object({ personId: w3IdSchema, displayName: z.string() }),
    team: trainingTeamsTeamPageSchema,
    firstPractice: trainingTeamsPracticeSchema.optional(),
  }),
  z.object({
    outcome: z.literal("not-placed"),
    resultId: w3IdSchema,
    person: z.object({ personId: w3IdSchema, displayName: z.string() }),
    programTitle: z.string(),
    organizationName: z.string(),
    note: z.string(),
    /**
     * The club's next-step program. `href` is present only when a page for
     * it exists: the club's public offering page for the program.
     */
    nextProgram: z
      .object({
        programId: w3IdSchema,
        title: z.string(),
        href: z
          .string()
          .regex(/^\/clubs\/[^/]+\/products\/[^/]+$/)
          .optional(),
      })
      .optional(),
    /**
     * Present when the player can message the club (its contact page is
     * published): the club's public slug and name, which is what
     * `messaging.contactClub` takes. Never a staff member's own details.
     */
    club: z.object({ slug: z.string().min(1), name: z.string() }).optional(),
  }),
]);

/** Staff only: what one placed player would see from the current draft. */
export const trainingTeamsRevealPreviewInputSchema = z.object({
  programId: w3IdSchema,
  personId: w3IdSchema,
});
export const trainingTeamsRevealPreviewSchema = z.object({
  person: z.object({ personId: w3IdSchema, displayName: z.string() }),
  /** The team as that player would see it (juniors as "Ada L."). */
  team: trainingTeamsTeamPageSchema,
  firstPractice: trainingTeamsPracticeSchema.optional(),
});

export const trainingTeamsTeamPageInputSchema = z.object({
  teamId: w3IdSchema,
  personId: w3IdSchema.optional(),
});

/** In-app notices. Results notices are neutral; moves name the new team. */
export const trainingTeamsNoticeSchema = z.object({
  id: w3IdSchema,
  kind: z.enum(["results", "moved", "coach-changed"]),
  title: z.string(),
  body: z.string(),
  aboutPersonId: w3IdSchema,
  resultId: w3IdSchema.optional(),
  teamId: w3IdSchema.optional(),
  createdAt: w3DateTimeSchema,
  readAt: w3DateTimeSchema.optional(),
});
export const trainingTeamsNoticesSchema = z.object({
  items: z.array(trainingTeamsNoticeSchema),
});
export const trainingTeamsNoticeInputSchema = z.object({
  noticeId: w3IdSchema,
});

// ----------------------------------------------------------- named outputs
// Named so the app router's declaration refers to them by name (see
// ../router-outputs.ts and scripts/verify-declaration-size.ts).
/* eslint-disable @typescript-eslint/no-empty-object-type */

export interface TrainingTeamsDraft extends z.infer<
  typeof trainingTeamsDraftSchema
> {}
export interface TrainingTeamsDraftWrite extends z.infer<
  typeof trainingTeamsDraftWriteSchema
> {}
export interface TrainingTeamsTryouts extends z.infer<
  typeof trainingTeamsTryoutsSchema
> {}
export interface TrainingTeamsTryout extends z.infer<
  typeof trainingTeamsTryoutSchema
> {}
export interface TrainingTeamsAttendees extends z.infer<
  typeof trainingTeamsAttendeesSchema
> {}
export interface TrainingTeamsAttendee extends z.infer<
  typeof trainingTeamsAttendeeSchema
> {}
export interface TrainingTeamsPublishCheck extends z.infer<
  typeof trainingTeamsPublishCheckSchema
> {}
export interface TrainingTeamsChanges extends z.infer<
  typeof trainingTeamsChangesSchema
> {}
export interface TrainingTeamsMyTeams extends z.infer<
  typeof trainingTeamsMyTeamsSchema
> {}
export interface TrainingTeamsOpenTryouts extends z.infer<
  typeof trainingTeamsOpenTryoutsSchema
> {}
export interface TrainingTeamsOpenTryout extends z.infer<
  typeof trainingTeamsOpenTryoutSchema
> {}
export interface TrainingTeamsMyResults extends z.infer<
  typeof trainingTeamsMyResultsSchema
> {}
export interface TrainingTeamsTeamPage extends z.infer<
  typeof trainingTeamsTeamPageSchema
> {}
export interface TrainingTeamsNotices extends z.infer<
  typeof trainingTeamsNoticesSchema
> {}
export type TrainingTeamsReveal = z.infer<typeof trainingTeamsRevealSchema>;
export interface TrainingTeamsRevealPreview extends z.infer<
  typeof trainingTeamsRevealPreviewSchema
> {}

export const trainingTeamsDraftOutput: z.ZodType<
  TrainingTeamsDraft,
  z.input<typeof trainingTeamsDraftSchema>
> = trainingTeamsDraftSchema;
export const trainingTeamsDraftWriteOutput: z.ZodType<
  TrainingTeamsDraftWrite,
  z.input<typeof trainingTeamsDraftWriteSchema>
> = trainingTeamsDraftWriteSchema;
export const trainingTeamsTryoutsOutput: z.ZodType<
  TrainingTeamsTryouts,
  z.input<typeof trainingTeamsTryoutsSchema>
> = trainingTeamsTryoutsSchema;
export const trainingTeamsTryoutOutput: z.ZodType<
  TrainingTeamsTryout,
  z.input<typeof trainingTeamsTryoutSchema>
> = trainingTeamsTryoutSchema;
export const trainingTeamsAttendeesOutput: z.ZodType<
  TrainingTeamsAttendees,
  z.input<typeof trainingTeamsAttendeesSchema>
> = trainingTeamsAttendeesSchema;
export const trainingTeamsAttendeeOutput: z.ZodType<
  TrainingTeamsAttendee,
  z.input<typeof trainingTeamsAttendeeSchema>
> = trainingTeamsAttendeeSchema;
export const trainingTeamsPublishCheckOutput: z.ZodType<
  TrainingTeamsPublishCheck,
  z.input<typeof trainingTeamsPublishCheckSchema>
> = trainingTeamsPublishCheckSchema;
export const trainingTeamsChangesOutput: z.ZodType<
  TrainingTeamsChanges,
  z.input<typeof trainingTeamsChangesSchema>
> = trainingTeamsChangesSchema;
export const trainingTeamsMyTeamsOutput: z.ZodType<
  TrainingTeamsMyTeams,
  z.input<typeof trainingTeamsMyTeamsSchema>
> = trainingTeamsMyTeamsSchema;
export const trainingTeamsOpenTryoutsOutput: z.ZodType<
  TrainingTeamsOpenTryouts,
  z.input<typeof trainingTeamsOpenTryoutsSchema>
> = trainingTeamsOpenTryoutsSchema;
export const trainingTeamsOpenTryoutOutput: z.ZodType<
  TrainingTeamsOpenTryout,
  z.input<typeof trainingTeamsOpenTryoutSchema>
> = trainingTeamsOpenTryoutSchema;
export const trainingTeamsMyResultsOutput: z.ZodType<
  TrainingTeamsMyResults,
  z.input<typeof trainingTeamsMyResultsSchema>
> = trainingTeamsMyResultsSchema;
export const trainingTeamsTeamPageOutput: z.ZodType<
  TrainingTeamsTeamPage,
  z.input<typeof trainingTeamsTeamPageSchema>
> = trainingTeamsTeamPageSchema;
export const trainingTeamsNoticesOutput: z.ZodType<
  TrainingTeamsNotices,
  z.input<typeof trainingTeamsNoticesSchema>
> = trainingTeamsNoticesSchema;
export const trainingTeamsRevealOutput: z.ZodType<
  TrainingTeamsReveal,
  z.input<typeof trainingTeamsRevealSchema>
> = trainingTeamsRevealSchema;
export const trainingTeamsRevealPreviewOutput: z.ZodType<
  TrainingTeamsRevealPreview,
  z.input<typeof trainingTeamsRevealPreviewSchema>
> = trainingTeamsRevealPreviewSchema;
