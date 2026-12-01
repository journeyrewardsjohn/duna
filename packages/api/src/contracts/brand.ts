/**
 * Contracts: club brand tools (owner: BRAND). A club's logo with its shapes
 * and sizes, and its generated membership card backgrounds
 * (docs/product/club-brand.md).
 */
import { z } from "zod";

export const brandLogoGroundSchema = z.enum(["transparent", "light", "dark"]);
export type BrandLogoGround = z.infer<typeof brandLogoGroundSchema>;

export const brandAssetSchema = z.object({
  id: z.string(),
  kind: z.enum([
    "logo-original",
    "logo-improved",
    "inspiration-image",
    "inspiration-video",
  ]),
  url: z.string(),
  contentType: z.string(),
  bytes: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  /** For a video: the still frame Duna reads. */
  frameUrl: z.string().nullable(),
  createdAt: z.string(),
});
export type BrandAsset = z.infer<typeof brandAssetSchema>;

export const clubLogoEntrySchema = z.object({
  url: z.string(),
  vectorUrl: z.string().optional(),
  backing: brandLogoGroundSchema,
  tone: z.enum(["light", "dark", "mixed"]).optional(),
});

/** `ClubLogoSet` in @duna/tideline-core: up to four logos, by slot. */
export const clubLogoSetSchema = z.object({
  "square-light": clubLogoEntrySchema.optional(),
  "square-dark": clubLogoEntrySchema.optional(),
  "wide-light": clubLogoEntrySchema.optional(),
  "wide-dark": clubLogoEntrySchema.optional(),
});

/** What a surface needs to draw a club: its colour and its logos. */
export const clubIdentitySchema = z.object({
  organizationId: z.string(),
  color: z.string().nullable(),
  logos: clubLogoSetSchema,
});
export type ClubIdentity = z.infer<typeof clubIdentitySchema>;

export const brandLogoVersionSchema = z.object({
  id: z.string(),
  sourceAssetId: z.string(),
  squareGround: brandLogoGroundSchema,
  wideGround: brandLogoGroundSchema,
  /** Width in px → address, per shape. */
  sizes: z.object({
    square: z.record(z.string(), z.string()),
    wide: z.record(z.string(), z.string()),
  }),
  /** The slots this version filled itself; an absent slot is automatic. */
  slots: z.record(
    z.string(),
    z.object({
      assetId: z.string(),
      backing: brandLogoGroundSchema,
      sizes: z.record(z.string(), z.string()),
      vectorUrl: z.string().optional(),
      tone: z.enum(["light", "dark", "mixed"]).optional(),
    }),
  ),
  createdAt: z.string(),
});
export type BrandLogoVersion = z.infer<typeof brandLogoVersionSchema>;

export const cardMotionStyleSchema = z.enum([
  "sand-drift",
  "water-light",
  "dusk-sky",
  "abstract-colour",
]);

export const cardBackgroundStatusSchema = z.enum([
  "queued",
  "making",
  "ready",
  "failed",
  "discarded",
]);

/** The scrim measured on a poster (`CardContrast` in @duna/tideline-core). */
export const cardContrastSchema = z.object({
  text: z.enum(["salt", "night"]),
  scrim: z.string().regex(/^#[0-9a-f]{6}$/i),
  glow: z.string().regex(/^#[0-9a-f]{6}$/i),
  top: z.number().min(0).max(1),
  bottom: z.number().min(0).max(1),
  ratio: z.number().min(1).max(21),
});

export const cardBackgroundSchema = z.object({
  id: z.string(),
  status: cardBackgroundStatusSchema,
  motionStyle: cardMotionStyleSchema,
  prompt: z.string().nullable(),
  requestedAt: z.string(),
  completedAt: z.string().nullable(),
  /** Present when it failed: what to quote, and why in plain words. */
  failure: z.object({ reference: z.string(), reason: z.string() }).nullable(),
  loopUrl: z.string().nullable(),
  loopBytes: z.number().int().nullable(),
  posterUrl: z.string().nullable(),
  stillUrl: z.string().nullable(),
  contrast: cardContrastSchema.nullable(),
  /** On members' cards now. */
  published: z.boolean(),
});
export type CardBackground = z.infer<typeof cardBackgroundSchema>;

export const brandStudioSchema = z.object({
  /** The reader may change the brand (owner or admin). */
  canEdit: z.boolean(),
  /** The club's colours, as the request will use them. */
  colors: z.array(z.string()).readonly(),
  logo: z.object({
    version: brandLogoVersionSchema.nullable(),
    /** What every surface resolves from (saved slots, or the older fields). */
    logos: clubLogoSetSchema,
    /** The uploads behind the saved slots, to crop one again. */
    assets: z.array(brandAssetSchema).readonly(),
    /** "Improve it" can be offered (the image service is set up). */
    improveAvailable: z.boolean(),
  }),
  cardBackground: z.object({
    /** The video service is set up here. */
    configured: z.boolean(),
    allowance: z.object({
      limit: z.number().int(),
      used: z.number().int(),
      left: z.number().int(),
      /** The first instant of next month (UTC). */
      resetsAt: z.string(),
    }),
    motionStyles: z
      .array(
        z.object({
          key: cardMotionStyleSchema,
          label: z.string(),
          description: z.string(),
        }),
      )
      .readonly(),
    inspirations: z.array(brandAssetSchema).readonly(),
    /** Newest first; discarded ones are left out. */
    results: z.array(cardBackgroundSchema).readonly(),
    published: cardBackgroundSchema.nullable(),
    /** The one the published background replaced, kept to go back to. */
    previous: cardBackgroundSchema.nullable(),
    limits: z.object({
      promptMaxLength: z.number().int(),
      inspirationMax: z.number().int(),
    }),
  }),
});
export type BrandStudio = z.infer<typeof brandStudioSchema>;

const confirmed = {
  confirmed: z.literal(true),
  idempotencyKey: z.uuid(),
};

export const requestCardBackgroundInputSchema = z.object({
  motionStyle: cardMotionStyleSchema,
  /** The person's own words. Cleaned and capped on the server. */
  prompt: z.string().max(2_000).optional(),
  inspirationAssetIds: z.array(z.uuid()).max(3).default([]),
  ...confirmed,
});

export const publishCardBackgroundInputSchema = z.object({
  id: z.uuid(),
  /** The scrim the preview measured, used only when the server has none. */
  contrast: cardContrastSchema.optional(),
  ...confirmed,
});

export const cardBackgroundIdInputSchema = z.object({
  id: z.uuid(),
  ...confirmed,
});

export const restoreCardBackgroundInputSchema = z.object({
  /** Go back to the one before, or to Duna's own art. */
  to: z.enum(["previous", "none"]),
  ...confirmed,
});

export const removeBrandAssetInputSchema = z.object({
  id: z.uuid(),
  ...confirmed,
});

export const publishedCardBackgroundSchema = z.object({
  organizationId: z.string(),
  loopUrl: z.string(),
  loopBytes: z.number().int(),
  posterUrl: z.string(),
  stillUrl: z.string(),
  contrast: cardContrastSchema.nullable(),
});

export const publishedCardBackgroundsInputSchema = z.object({
  organizationIds: z.array(z.uuid()).max(40),
});
