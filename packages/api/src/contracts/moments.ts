/**
 * Contracts: Moments (MOMENTS). What a person is shown once when something
 * good (or quietly not) happened, the once-only ledger behind it, the medal
 * shelf and the share link. The rules are in ../services/moments/rules.ts
 * and docs/product/moments.md.
 *
 * Nothing in these shapes is money: no price, amount, credit value or
 * health figure. `prize.label` is the prize a club already publishes beside
 * a final place; it never appears on a share card.
 */
import { z } from "zod";

const id = z.uuid();
const dateTime = z.iso.datetime();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const momentsPlayerKinds = [
  "match-won",
  "match-lost",
  "advanced",
  "placed",
  "division-won",
  "league-won",
  "season-over",
  "rating-milestone",
  "first-match",
  "streak",
  "program-finished",
  "membership-joined",
  "team-made",
] as const;
export const momentsEverydayKinds = [
  "checked-in",
  "booking-confirmed",
  "credits-added",
  "team-complete",
  "pick-won",
  "first-film",
] as const;
export const momentsStaffKinds = [
  "session-filled",
  "first-paid-booking",
  "event-published",
  "tournament-finished",
  "player-rating-milestone",
] as const;
export const momentsKinds = [
  ...momentsPlayerKinds,
  ...momentsEverydayKinds,
  ...momentsStaffKinds,
] as const;

export const momentsKindSchema = z.enum(momentsKinds);
/** The powder celebration. `none`: no dust at all. */
export const momentsSizeSchema = z.enum(["none", "puff", "burst", "bloom"]);
/** `lead`: sharing is the first action. `quiet`: offered, not pushed. */
export const momentsShareSchema = z.enum(["lead", "quiet", "none"]);
export const momentsSurfaceSchema = z.enum(["player", "pro", "hq", "web"]);
export const momentsMetalSchema = z.enum(["gold", "silver", "bronze"]);
export const momentsMarkSchema = z.enum([
  "Finalist",
  "Semi-finalist",
  "Quarter-finalist",
  "Pool winner",
  "Personal best finish",
]);
/** Why a win gets the larger burst. */
export const momentsReasonSchema = z.enum([
  "upset",
  "comeback",
  "deciding-set",
]);
export const momentsSubjectTypeSchema = z.enum([
  "match",
  "division",
  "league",
  "season",
  "rating",
  "streak",
  "program",
  "membership",
  "team",
  "session",
  "booking",
  "credits",
  "pick",
  "video",
  "event",
  "person",
]);

export const momentsSubjectSchema = z.object({
  type: momentsSubjectTypeSchema,
  id: z.string().min(1).max(96),
});

export const momentsOrganizationSchema = z.object({
  id,
  name: z.string(),
  colour: hex.optional(),
  monogram: z.string().max(4).optional(),
});

export const momentsMedalSchema = z.object({
  /** Null from 4th place down: a clean place chip, no medal. */
  metal: momentsMetalSchema.nullable(),
  place: z.number().int().positive(),
  /** Shared with another team ("3rd, shared"). */
  shared: z.boolean(),
  /** "1st", "3rd, shared". */
  label: z.string(),
  fieldSize: z.number().int().positive().optional(),
  marks: z.array(momentsMarkSchema),
});

export const momentsMomentSchema = z.object({
  /** Stable and unique per person per event, e.g. `match-won:<matchId>`. */
  key: z.string().min(3).max(160),
  kind: momentsKindSchema,
  size: momentsSizeSchema,
  /** A larger burst (an upset, a comeback, a deciding set). */
  lift: z.boolean(),
  reasons: z.array(momentsReasonSchema),
  share: momentsShareSchema,
  /** Club colour for club moments. */
  tone: hex.optional(),
  title: z.string(),
  detail: z.string(),
  accessibilityLabel: z.string(),
  subject: momentsSubjectSchema,
  occurredAt: dateTime,
  organization: momentsOrganizationSchema.optional(),
  medal: momentsMedalSchema.optional(),
  /** Only a prize the club already publishes beside the place. */
  prize: z.object({ label: z.string() }).optional(),
  next: z.object({ label: z.string(), href: z.string().optional() }).optional(),
});
export type MomentsMoment = z.infer<typeof momentsMomentSchema>;
export type MomentsKind = z.infer<typeof momentsKindSchema>;
export type MomentsSize = z.infer<typeof momentsSizeSchema>;
export type MomentsShare = z.infer<typeof momentsShareSchema>;
export type MomentsSurface = z.infer<typeof momentsSurfaceSchema>;
export type MomentsMetal = z.infer<typeof momentsMetalSchema>;
export type MomentsMark = z.infer<typeof momentsMarkSchema>;
export type MomentsReason = z.infer<typeof momentsReasonSchema>;
export type MomentsMedal = z.infer<typeof momentsMedalSchema>;
export type MomentsOrganization = z.infer<typeof momentsOrganizationSchema>;

// --- Pending and the once-only ledger ----------------------------------------

export const momentsPendingInputSchema = z.object({
  /** Only the moment about this thing (the screen that is open). */
  subject: momentsSubjectSchema.optional(),
  surface: momentsSurfaceSchema,
});
export const momentsOperatorPendingInputSchema = z
  .object({ surface: momentsSurfaceSchema.default("hq") })
  .optional();
export const momentsPendingSchema = z.object({
  /** Unseen, newest first, at most five, from the last 14 days. */
  moments: z.array(momentsMomentSchema).max(5),
});
export const momentsMarkSeenInputSchema = z.object({
  keys: z.array(z.string().min(3).max(160)).min(1).max(50),
  surface: momentsSurfaceSchema.optional(),
});
export const momentsMarkSeenSchema = z.object({
  /** How many of the keys are now recorded as seen (repeats included). */
  seen: z.number().int().nonnegative(),
});

// --- The medal shelf ---------------------------------------------------------

export const momentsShelfInputSchema = z
  .object({ personId: id.optional() })
  .optional();
export const momentsShelfMedalSchema = z.object({
  key: z.string(),
  metal: momentsMetalSchema,
  place: z.number().int().positive(),
  shared: z.boolean(),
  label: z.string(),
  event: z.string(),
  division: z.string(),
  occurredAt: dateTime,
  organization: momentsOrganizationSchema.optional(),
});
export const momentsShelfSchema = z.object({
  /** False: this profile is hidden from the caller; nothing is listed. */
  visible: z.boolean(),
  medals: z.array(momentsShelfMedalSchema),
  counts: z.object({
    gold: z.number().int().nonnegative(),
    silver: z.number().int().nonnegative(),
    bronze: z.number().int().nonnegative(),
  }),
});
export type MomentsShelf = z.infer<typeof momentsShelfSchema>;

// --- Share links -------------------------------------------------------------

export const momentsCardPersonSchema = z.object({
  name: z.string(),
  /** The owner's own rating, and only when they asked for it. */
  rating: z.number().optional(),
});
export const momentsCardSideSchema = z.object({
  /** A team name, or "Opponents" when the other side is not named. */
  name: z.string().optional(),
  won: z.boolean().optional(),
  people: z.array(momentsCardPersonSchema),
  /** Points per set for this side. */
  sets: z.array(z.number().int().nonnegative()).optional(),
});
/**
 * What a share link shows. Built and cleaned on the server and stored as a
 * snapshot; the public page reads nothing else.
 */
export const momentsCardSchema = z
  .object({
    kind: momentsKindSchema,
    headline: z.string(),
    club: z
      .object({
        name: z.string(),
        colour: hex.optional(),
        monogram: z.string().max(4).optional(),
        /** The club's square logo for a dark ground, when it has one. */
        logoUrl: z.url({ protocol: /^https$/ }).optional(),
      })
      .strict()
      .optional(),
    event: z.string().optional(),
    division: z.string().optional(),
    /**
     * Who the moment belongs to, in large type: the team's name on fours and
     * sixes, or the owner and their named partners ("Mara Lewis / Jo Park").
     */
    team: z.string().optional(),
    /** The owner's partners who are named in public (a junior: short name). */
    partners: z.array(z.string()).max(5).optional(),
    dateLabel: z.string(),
    /** The calendar day, `YYYY-MM-DD`. */
    occurredOn: z.iso.date(),
    sides: z.array(momentsCardSideSchema.strict()).max(2).optional(),
    medal: momentsMedalSchema.strict().optional(),
    memberNumber: z.string().optional(),
    rating: z
      .object({ value: z.number(), delta: z.number().optional() })
      .strict()
      .optional(),
    /** Where "See it on Duna" goes. */
    seePath: z.string().startsWith("/"),
    accessibilityLabel: z.string(),
  })
  .strict();
export type MomentsCard = z.infer<typeof momentsCardSchema>;
export type MomentsCardSide = z.infer<typeof momentsCardSideSchema>;

export const momentsShareOptionsSchema = z.object({
  showRating: z.boolean(),
  hideOpponents: z.boolean(),
});
export type MomentsShareOptions = z.infer<typeof momentsShareOptionsSchema>;

export const momentsShareCreateInputSchema = z.object({
  key: z.string().min(3).max(160),
  showRating: z.boolean().default(false),
  hideOpponents: z.boolean().default(false),
  /** A junior the caller is the verified guardian of. */
  personId: id.optional(),
});
const token = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/);
export const momentsShareLinkSchema = z.object({
  token,
  /** `/s/<token>`. */
  path: z.string().startsWith("/s/"),
  card: momentsCardSchema,
});
export const momentsShareTokenInputSchema = z.object({ token });
export const momentsShareRevokeSchema = z.object({ revoked: z.boolean() });
export const momentsShareListInputSchema = z
  .object({ personId: id.optional() })
  .optional();
export const momentsShareListSchema = z.object({
  shares: z.array(
    z.object({
      token,
      path: z.string().startsWith("/s/"),
      key: z.string(),
      kind: momentsKindSchema,
      headline: z.string(),
      options: momentsShareOptionsSchema,
      createdAt: dateTime,
    }),
  ),
});
export const momentsPublicShareSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("active"), card: momentsCardSchema }),
  z.object({ state: z.literal("revoked") }),
  z.object({ state: z.literal("not-found") }),
]);

// Named outputs: the app router's declaration refers to these by name
// (see ../router-outputs.ts and scripts/verify-declaration-size.ts).
/* eslint-disable @typescript-eslint/no-empty-object-type */
export interface MomentsPendingOutput extends z.infer<
  typeof momentsPendingSchema
> {}
export const momentsPendingOutput: z.ZodType<
  MomentsPendingOutput,
  z.input<typeof momentsPendingSchema>
> = momentsPendingSchema;
export interface MomentsShelfOutput extends z.infer<
  typeof momentsShelfSchema
> {}
export const momentsShelfOutput: z.ZodType<
  MomentsShelfOutput,
  z.input<typeof momentsShelfSchema>
> = momentsShelfSchema;
export interface MomentsShareLinkOutput extends z.infer<
  typeof momentsShareLinkSchema
> {}
export const momentsShareLinkOutput: z.ZodType<
  MomentsShareLinkOutput,
  z.input<typeof momentsShareLinkSchema>
> = momentsShareLinkSchema;
export interface MomentsShareListOutput extends z.infer<
  typeof momentsShareListSchema
> {}
export const momentsShareListOutput: z.ZodType<
  MomentsShareListOutput,
  z.input<typeof momentsShareListSchema>
> = momentsShareListSchema;
export type MomentsPublicShareOutput = z.infer<typeof momentsPublicShareSchema>;
export const momentsPublicShareOutput: z.ZodType<
  MomentsPublicShareOutput,
  z.input<typeof momentsPublicShareSchema>
> = momentsPublicShareSchema;
/* eslint-enable @typescript-eslint/no-empty-object-type */
