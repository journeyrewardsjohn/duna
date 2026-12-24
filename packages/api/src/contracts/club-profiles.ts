/**
 * Contract: club player profiles (owner's ask, 2026-12-22). A club's own
 * page about its player: number, position, photo, film and the fields the
 * club adds. The Duna profile stays the player's and goes with them; this
 * one stays with the club. Rules: docs/product/club-profiles.md.
 *
 *   operator.clubProfiles  fields (owners and managers), profiles (also the
 *                          coaches of that player)
 *   player.clubProfiles    the player's own, and a verified guardian's junior's
 *   public.clubProfiles    only what the family said yes to
 */
import { z } from "zod";
import { isSecureLink } from "@duna/core";

const id = z.string().uuid();
const iso = z.iso.datetime();
const key = z.string().uuid();
const link = z
  .string()
  .trim()
  .max(1000)
  .refine(isSecureLink, "Use a full link that starts with https://");

export const CLUB_PROFILE_MAX_FIELDS = 30;

export const clubProfileFieldKindSchema = z.enum([
  "short-text",
  "long-text",
  "number",
  "choice",
  "link",
]);
export const clubProfileFillerSchema = z.enum(["player", "staff"]);
export const clubProfileAudienceSchema = z.enum(["staff", "family", "public"]);
export const clubProfileSharingSchema = z.enum([
  "private",
  "asked",
  "shared",
  "changed",
  "declined",
]);

/* Fields ----------------------------------------------------------------- */

export const clubProfileFieldSchema = z.object({
  id,
  label: z.string(),
  help: z.string().optional(),
  kind: clubProfileFieldKindSchema,
  options: z.array(z.string()).readonly(),
  unit: z.string().optional(),
  filledBy: clubProfileFillerSchema,
  audience: clubProfileAudienceSchema,
  retired: z.boolean(),
  /** How many players have an answer. */
  answers: z.number().int().min(0),
});
export const clubProfileFieldsSchema = z.object({
  fields: z.array(clubProfileFieldSchema).readonly(),
  canEdit: z.boolean(),
});

export const clubProfileSaveFieldInputSchema = z
  .object({
    /** Left out for a new field. The kind never changes once it exists. */
    id: id.optional(),
    label: z.string().trim().min(1, "Name the field.").max(60),
    help: z.string().trim().max(160).optional(),
    kind: clubProfileFieldKindSchema,
    options: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    unit: z.string().trim().max(12).optional(),
    filledBy: clubProfileFillerSchema,
    audience: clubProfileAudienceSchema,
    idempotencyKey: key,
  })
  .superRefine((input, context) => {
    if (input.kind === "choice" && new Set(input.options).size < 2) {
      context.addIssue({
        code: "custom",
        path: ["options"],
        message: "Add at least two different choices.",
      });
    }
    if (new Set(input.options).size !== input.options.length) {
      context.addIssue({
        code: "custom",
        path: ["options"],
        message: "Each choice can be there once.",
      });
    }
    if (input.kind !== "choice" && input.options.length) {
      context.addIssue({
        code: "custom",
        path: ["options"],
        message: "Only a pick-one field has choices.",
      });
    }
    if (input.filledBy === "player" && input.audience === "staff") {
      context.addIssue({
        code: "custom",
        path: ["audience"],
        message: "A player can see what they fill in themselves.",
      });
    }
  });
export const clubProfileRetireFieldInputSchema = z.object({
  id,
  retired: z.boolean(),
  idempotencyKey: key,
});
export const clubProfileOrderFieldsInputSchema = z.object({
  ids: z.array(id).min(1).max(100),
  idempotencyKey: key,
});

/* One profile ------------------------------------------------------------ */

export const clubProfileSharedSchema = z.object({
  jerseyNumber: z.number().int().optional(),
  position: z.string().optional(),
  headline: z.string().optional(),
  photoUrl: z.string().optional(),
  filmUrl: z.string().optional(),
  /** The club teams they were on when the club asked. */
  teams: z
    .array(z.object({ teamId: id, name: z.string() }))
    .readonly()
    .optional(),
  values: z
    .array(z.object({ fieldId: id, label: z.string(), value: z.string() }))
    .readonly(),
});

export const clubProfileAnswerSchema = clubProfileFieldSchema
  .omit({ answers: true, retired: true })
  .extend({ value: z.string().optional() });

export const clubProfileSchema = z.object({
  organization: z.object({
    id,
    name: z.string(),
    slug: z.string(),
    logoUrl: z.string().optional(),
  }),
  person: z.object({
    personId: id,
    displayName: z.string(),
    initials: z.string(),
    avatarUrl: z.string().optional(),
    isMinor: z.boolean(),
    /** Live from the Duna profile, in words. */
    height: z.string().optional(),
  }),
  jerseyNumber: z.number().int().optional(),
  position: z.string().optional(),
  headline: z.string().optional(),
  photoUrl: z.string().optional(),
  filmUrl: z.string().optional(),
  answers: z.array(clubProfileAnswerSchema).readonly(),
  sharing: z.object({
    state: clubProfileSharingSchema,
    /** Waiting for a yes, exactly as the website would show it. */
    asked: clubProfileSharedSchema.optional(),
    askedAt: iso.optional(),
    /** On the website now. */
    shared: clubProfileSharedSchema.optional(),
    sharedAt: iso.optional(),
    /** Something the website would show has changed since the last ask. */
    newer: z.boolean(),
    /** Whether the reader may say yes or no: an adult, or a verified guardian. */
    canAnswer: z.boolean(),
  }),
  /** They left the club: read only. */
  leftAt: iso.optional(),
  /** Whether the reader may change this page (staff), or fill it in (player). */
  canEdit: z.boolean(),
});

const answersInput = z
  .array(z.object({ fieldId: id, value: z.string().max(2000) }))
  .max(CLUB_PROFILE_MAX_FIELDS)
  .default([]);

export const clubProfilePersonInputSchema = z.object({ personId: id });
export const clubProfileSaveInputSchema = z.object({
  personId: id,
  jerseyNumber: z.number().int().min(0).max(99).nullable(),
  position: z.string().trim().max(40),
  headline: z.string().trim().max(120),
  photoUrl: link.nullable(),
  filmUrl: link.nullable(),
  answers: answersInput,
  idempotencyKey: key,
});
export const clubProfileAskInputSchema = z.object({
  personId: id,
  confirmed: z.literal(true),
  idempotencyKey: key,
});
export const clubProfileLeftInputSchema = z.object({
  personId: id,
  left: z.boolean(),
  confirmed: z.literal(true),
  idempotencyKey: key,
});

/* The player's side ------------------------------------------------------ */

export const clubProfileMineSchema = z
  .array(
    z.object({
      organizationId: id,
      organizationName: z.string(),
      logoUrl: z.string().optional(),
      personId: id,
      displayName: z.string(),
      isSelf: z.boolean(),
      jerseyNumber: z.number().int().optional(),
      position: z.string().optional(),
      photoUrl: z.string().optional(),
      sharing: clubProfileSharingSchema,
      /** Empty fields the player can fill in. */
      toFill: z.number().int().min(0),
      leftAt: iso.optional(),
    }),
  )
  .readonly();
export const clubProfileGetInputSchema = z.object({
  organizationId: id,
  /** A junior you are the verified guardian of; yourself when left out. */
  personId: id.optional(),
});
export const clubProfileFillInputSchema = clubProfileGetInputSchema.extend({
  answers: answersInput,
});
export const clubProfileAnswerSharingInputSchema =
  clubProfileGetInputSchema.extend({
    answer: z.enum(["yes", "no"]),
    /** The ask that was on the screen; a newer one is refused. */
    askedAt: iso,
  });

/* The website ------------------------------------------------------------ */

export const clubProfilePublicInputSchema = z.object({
  organizationSlug: z.string().trim().min(1).max(64),
});
export const clubProfilePublicListSchema = z.object({
  players: z
    .array(
      z.object({
        id,
        /** A junior is a first name and a last initial. */
        displayName: z.string(),
        jerseyNumber: z.number().int().optional(),
        position: z.string().optional(),
        headline: z.string().optional(),
        photoUrl: z.string().optional(),
        filmUrl: z.string().optional(),
        /**
         * Team names the family said yes to, while the player is still on
         * that team. A club site puts the player on that team's page.
         */
        teams: z.array(z.string()).readonly(),
        facts: z
          .array(z.object({ label: z.string(), value: z.string() }))
          .readonly(),
      }),
    )
    .readonly(),
});

export type ClubProfileField = z.infer<typeof clubProfileFieldSchema>;
export type ClubProfileFields = z.infer<typeof clubProfileFieldsSchema>;
export type ClubProfile = z.infer<typeof clubProfileSchema>;
export type ClubProfileMine = z.infer<typeof clubProfileMineSchema>;
export type ClubProfilePublicList = z.infer<typeof clubProfilePublicListSchema>;
