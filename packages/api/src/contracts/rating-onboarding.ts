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
});

export const ratingOnboardingStateSchema = z.object({
  subjects: z.array(ratingOnboardingSubjectSchema),
});

export const universitySchema = z.object({
  id: z.string(),
  name: z.string(),
  country: z.string(),
  state: z.string().optional(),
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

export const proMatchSchema = z.object({
  personId: z.string().uuid(),
  handle: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  countryCode: z.string().nullable(),
  tours: z.array(z.object({ id: z.string(), shortName: z.string() })),
  rating: z.number().nullable(),
  worldRank: z.number().nullable(),
  recent: z.object({
    played: z.number().int(),
    won: z.number().int(),
    lastPlayedAt: z.string().nullable(),
  }),
  claimPending: z.boolean(),
  strength: z.enum(["strong", "possible"]),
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
export type ProMatch = z.infer<typeof proMatchSchema>;
export type UniversityResult = z.infer<typeof universitySchema>;
