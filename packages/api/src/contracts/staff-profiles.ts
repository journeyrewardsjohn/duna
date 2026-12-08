/**
 * Contracts: staff profiles (owner: STAFF-PROFILE). A team member's photo,
 * their playing and coaching gallery (each item also in the club media
 * library) and the Duna player profile they connected.
 */
import { z } from "zod";

export const staffMediaKindSchema = z.enum(["playing", "coaching", "other"]);
export type StaffMediaKind = z.infer<typeof staffMediaKindSchema>;

export const staffMediaTypeSchema = z.enum(["image", "video"]);

const personIdInput = z.object({ personId: z.string().uuid() });

export const staffProfilePersonInputSchema = personIdInput;

export const staffProfilePortraitSchema = z.object({
  id: z.string().uuid(),
  url: z.string(),
  altText: z.string().nullable(),
  updatedAt: z.string(),
});
export type StaffProfilePortrait = z.infer<typeof staffProfilePortraitSchema>;

export const staffProfileMediaItemSchema = z.object({
  id: z.string().uuid(),
  libraryAssetId: z.string().uuid(),
  url: z.string(),
  mediaType: staffMediaTypeSchema,
  kind: staffMediaKindSchema,
  caption: z.string().nullable(),
  altText: z.string().nullable(),
  showOnProfile: z.boolean(),
  showsMinors: z.boolean(),
  createdAt: z.string(),
});
export type StaffProfileMediaItem = z.infer<typeof staffProfileMediaItemSchema>;

/** What a connected player shows: public facts only, never a junior's. */
export const staffLinkedPlayerSchema = z.object({
  personId: z.string().uuid(),
  displayName: z.string(),
  handle: z.string(),
  avatarUrl: z.string().nullable(),
  /** Duna Rating aged to today, two decimals; absent without rated play. */
  rating: z
    .object({
      display: z.number(),
      confidence: z.string(),
      ratedMatches: z.number().int().nonnegative(),
    })
    .nullable(),
  /** The public player page, when the player made their profile public. */
  profileUrl: z.string().nullable(),
});
export type StaffLinkedPlayer = z.infer<typeof staffLinkedPlayerSchema>;

export const staffPlayerLinkSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("none") }),
  z.object({
    state: z.literal("pending"),
    expiresAt: z.string(),
  }),
  z.object({
    state: z.literal("linked"),
    method: z.enum(["same-person", "confirmed"]),
    linkedAt: z.string(),
    player: staffLinkedPlayerSchema,
  }),
]);
export type StaffPlayerLink = z.infer<typeof staffPlayerLinkSchema>;

export const staffProfileShowcaseSchema = z.object({
  organizationId: z.string().uuid(),
  staffProfileId: z.string().uuid(),
  personId: z.string().uuid(),
  /** The viewer is this member. Only they connect a player profile. */
  isSelf: z.boolean(),
  /** The member themselves, or an owner or manager. */
  canEdit: z.boolean(),
  /** Unlink: the member, or an owner or manager. */
  canUnlink: z.boolean(),
  /** A junior on the team: nothing of theirs is ever shown publicly. */
  isMinor: z.boolean(),
  portrait: staffProfilePortraitSchema.nullable(),
  gallery: z.array(staffProfileMediaItemSchema).readonly(),
  playerLink: staffPlayerLinkSchema,
  /** The viewer's own account has played on Duna (a rating or a profile). */
  selfHasPlayerProfile: z.boolean(),
  /** Gallery limit, for the "x of y" line. */
  galleryLimit: z.number().int().positive(),
});
export type StaffProfileShowcase = z.infer<typeof staffProfileShowcaseSchema>;

export const staffMediaUploadContextSchema = z.object({
  organizationId: z.string().uuid(),
  staffProfileId: z.string().uuid(),
});

const fileFields = {
  url: z.url().max(2_048),
  contentType: z.string().min(3).max(64),
  bytes: z.number().int().positive(),
  width: z.number().int().positive().max(20_000).optional(),
  height: z.number().int().positive().max(20_000).optional(),
};

export const staffSetPortraitInputSchema = personIdInput.extend({
  ...fileFields,
  altText: z.string().trim().max(200).optional(),
});

export const staffAddMediaInputSchema = personIdInput.extend({
  ...fileFields,
  kind: staffMediaKindSchema,
  caption: z.string().trim().max(280).optional(),
  altText: z.string().trim().max(200).optional(),
  showOnProfile: z.boolean().default(false),
  showsMinors: z.boolean().default(false),
});

export const staffUpdateMediaInputSchema = personIdInput.extend({
  mediaId: z.string().uuid(),
  kind: staffMediaKindSchema.optional(),
  caption: z.string().trim().max(280).nullable().optional(),
  altText: z.string().trim().max(200).nullable().optional(),
  showOnProfile: z.boolean().optional(),
  showsMinors: z.boolean().optional(),
});

export const staffReorderMediaInputSchema = personIdInput.extend({
  order: z.array(z.string().uuid()).min(1).max(60),
});

export const staffMediaIdInputSchema = personIdInput.extend({
  mediaId: z.string().uuid(),
});

export const staffStartPlayerLinkInputSchema = personIdInput.extend({
  /** "same": this signed-in account is the player; "other": another one. */
  account: z.enum(["same", "other"]),
});

export const staffStartPlayerLinkResultSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("linked") }),
  z.object({
    state: z.literal("pending"),
    /** Shown once, to the member who asked; only its hash is kept. */
    confirmUrl: z.string(),
    expiresAt: z.string(),
  }),
]);
export type StaffStartPlayerLinkResult = z.infer<
  typeof staffStartPlayerLinkResultSchema
>;

export const staffLinkTokenInputSchema = z.object({
  token: z.string().min(20).max(128),
});

/** What the player account sees before confirming. */
export const staffLinkInvitationSchema = z.object({
  state: z.enum(["pending", "expired", "used", "same-person"]),
  organizationName: z.string(),
  staffDisplayName: z.string(),
  expiresAt: z.string().nullable(),
});
export type StaffLinkInvitation = z.infer<typeof staffLinkInvitationSchema>;

export const staffConfirmLinkResultSchema = z.object({
  state: z.literal("linked"),
  organizationName: z.string(),
});

export const publicCoachShowcaseInputSchema = z.object({
  handle: z.string().trim().min(1).max(64),
  organizationSlug: z.string().trim().min(1).max(64).optional(),
});

export const publicCoachShowcaseSchema = z.object({
  portraitUrl: z.string().nullable(),
  gallery: z
    .array(
      z.object({
        id: z.string().uuid(),
        url: z.string(),
        mediaType: staffMediaTypeSchema,
        kind: staffMediaKindSchema,
        caption: z.string().nullable(),
        altText: z.string().nullable(),
      }),
    )
    .readonly(),
  player: staffLinkedPlayerSchema.nullable(),
});
export type PublicCoachShowcase = z.infer<typeof publicCoachShowcaseSchema>;

export const clubMediaLibraryInputSchema = z.object({
  /** Only media of this team member. */
  personId: z.string().uuid().optional(),
  /** Leave out media with juniors in it (for a public page). */
  publicOnly: z.boolean().default(false),
});

/** The club media library: files the club may reuse on its site and offerings. */
export const clubMediaLibrarySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        url: z.string(),
        mediaType: staffMediaTypeSchema,
        caption: z.string().nullable(),
        altText: z.string().nullable(),
        showsMinors: z.boolean(),
        width: z.number().int().nullable(),
        height: z.number().int().nullable(),
        /** The team member it shows. */
        subject: z
          .object({ personId: z.string().uuid(), displayName: z.string() })
          .nullable(),
        createdAt: z.string(),
      }),
    )
    .readonly(),
});
export type ClubMediaLibrary = z.infer<typeof clubMediaLibrarySchema>;
