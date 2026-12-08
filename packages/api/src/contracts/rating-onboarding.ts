/**
 * Shapes for Duna Rating onboarding (`player.ratingOnboarding`): the few
 * answers that set a new player's starting Duna Rating.
 */
import { z } from "zod";

export const competitionLevelSchema = z.enum([
  "professional",
  "collegiate",
  "local-tournaments",
  "pickup",
]);

export const proTourSelectionSchema = z.object({
  tourId: z.string().min(1).max(64),
  discipline: z.enum(["beach", "indoor"]),
});

export const instagramProfileSchema = z.object({
  handle: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  /** Posts on the profile; absent from older lookups. */
  posts: z.number().nullable().optional(),
  followers: z.number().nullable(),
  following: z.number().nullable(),
});

export const ratingOnboardingSubjectSchema = z.object({
  personId: z.string().uuid(),
  displayName: z.string(),
  self: z.boolean(),
  isMinor: z.boolean(),
  level: competitionLevelSchema.nullable(),
  yearsPlaying: z.number().int().nullable(),
  playedIndoorPrior: z.boolean().nullable(),
  collegeId: z.string().nullable(),
  collegeName: z.string().nullable(),
  proTours: z.array(proTourSelectionSchema),
  /** Never present for a minor. */
  instagram: z
    .object({
      handle: z.string(),
      profile: z
        .object({
          name: z.string().nullable(),
          avatarUrl: z.string().nullable(),
          followers: z.number().nullable(),
          following: z.number().nullable(),
          checkedAt: z.string(),
        })
        .nullable(),
      confirmedAt: z.string().nullable(),
    })
    .nullable(),
  experienceSummary: z.string().nullable(),
  onboardingStatus: z.string(),
  profileClaimStatus: z.string(),
  legalGivenName: z.string().nullable(),
  legalFamilyName: z.string().nullable(),
  hasBirthDate: z.boolean(),
  /** The subject's own date of birth (YYYY-MM-DD) when Duna holds it. */
  birthDate: z.string().nullable(),
});

/**
 * "About you", asked early: the legal name (for claims and payouts) and the
 * date of birth (for age-appropriate matches and junior safety). A date of
 * birth is locked once recorded.
 */
export const ratingOnboardingIdentityInputSchema = z.object({
  legalGivenName: z.string().trim().min(1).max(80),
  legalFamilyName: z.string().trim().min(1).max(80),
  birthDate: z.iso.date().optional(),
});

export const ratingOnboardingStateSchema = z.object({
  subjects: z.array(ratingOnboardingSubjectSchema),
});

export const universitySchema = z.object({
  id: z.string(),
  name: z.string(),
  country: z.string(),
  state: z.string().optional(),
  /** Known for the schools with a volleyball program. */
  city: z.string().optional(),
  /** The volleyball program: "D1 · Beach & Indoor". */
  program: z.string().optional(),
  /** The common name the search matched: "Cal", "Long Beach State". */
  shortName: z.string().optional(),
});

export const instagramLookupSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("found"), profile: instagramProfileSchema }),
  z.object({
    status: z.enum(["not-found", "unavailable", "not-configured"]),
    handle: z.string(),
    message: z.string(),
  }),
]);

export const ratingOnboardingSaveInputSchema = z.object({
  subjectPersonId: z.string().uuid().optional(),
  level: competitionLevelSchema.nullable().optional(),
  yearsPlaying: z.number().int().min(0).max(80).nullable().optional(),
  playedIndoorPrior: z.boolean().nullable().optional(),
  collegeId: z.string().max(96).nullable().optional(),
  proTours: z
    .array(z.object({ tourId: z.string().max(64) }))
    .max(12)
    .optional(),
  instagramHandle: z.string().trim().max(31).nullable().optional(),
  instagramConfirmed: z.boolean().optional(),
  experienceSummary: z.string().trim().max(1_500).nullable().optional(),
  idempotencyKey: z.string().uuid(),
});

/** One event on a playing-history card. */
const playingHistoryEventSchema = z.object({
  name: z.string(),
  date: z.string().nullable(),
  partner: z.string().nullable(),
  finish: z.string().nullable(),
  place: z.number().int().nullable(),
});

/**
 * "Is this your playing history?": an unclaimed imported profile that may
 * be the player's, with a snapshot of its results. Never names a source.
 */
export const playingHistoryCandidateSchema = z.object({
  personId: z.string().uuid(),
  handle: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  region: z.string().nullable(),
  snapshot: z.object({
    firstYear: z.number().int().nullable(),
    lastYear: z.number().int().nullable(),
    events: z.number().int(),
    matches: z.number().int(),
    wins: z.number().int(),
    bestFinish: z
      .object({
        place: z.number().int(),
        label: z.string(),
        event: z.string(),
        year: z.number().int().nullable(),
      })
      .nullable(),
    recentEvents: z.array(playingHistoryEventSchema),
    partners: z.array(z.object({ name: z.string(), events: z.number().int() })),
  }),
  /** This player already asked for it; it is waiting for review. */
  requested: z.boolean(),
  /** Pro-tour history or a Duna Rating of 6 or more: a pro claim. */
  professional: z.boolean(),
  strength: z.enum(["strong", "possible"]),
});

export const playingHistoryQuerySchema = z.object({
  name: z.string().trim().max(120).optional(),
  /** A `?claimProfile=handle` link: that profile is shown first if claimable. */
  handle: z.string().trim().min(2).max(48).optional(),
  level: competitionLevelSchema.nullable().optional(),
  yearsPlaying: z.number().int().min(0).max(80).nullable().optional(),
  tourIds: z.array(z.string().max(64)).max(12).optional(),
  collegeName: z.string().trim().max(200).nullable().optional(),
});

export const claimPlayingHistoryInputSchema = z.object({
  targetHandles: z.array(z.string().trim().min(2).max(48)).min(1).max(6),
  legalGivenName: z.string().trim().min(1).max(80).optional(),
  legalFamilyName: z.string().trim().min(1).max(80).optional(),
  birthDate: z.iso.date().optional(),
  idempotencyKey: z.string().uuid(),
});

export const publicCompetitionSchema = z.object({
  level: competitionLevelSchema.nullable(),
  yearsPlaying: z.number().int().nullable(),
  collegeName: z.string().nullable(),
  proTours: z.array(
    z.object({ id: z.string(), name: z.string(), shortName: z.string() }),
  ),
  instagramHandle: z.string().nullable(),
});

export type PublicCompetition = z.infer<typeof publicCompetitionSchema>;
export type RatingOnboardingState = z.infer<typeof ratingOnboardingStateSchema>;
export type RatingOnboardingSubject = z.infer<
  typeof ratingOnboardingSubjectSchema
>;
export type InstagramLookupResult = z.infer<typeof instagramLookupSchema>;
export type PlayingHistoryCandidate = z.infer<
  typeof playingHistoryCandidateSchema
>;
export type UniversityResult = z.infer<typeof universitySchema>;
