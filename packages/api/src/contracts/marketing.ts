/**
 * Contract: marketing (owner: H-MARKETING). HQ Marketing's audiences and
 * campaigns (`operator.marketing.*`). Promo codes keep their existing
 * procedures (`operator.promoCodeWorkspace`, `createPromoCode`, …).
 *
 * Audiences: an audience built on payment facts shows its rule and its
 * members only to actors who may see club money (`payments:read` or
 * `payments:write`); everyone else gets `restricted: true`, the name and
 * the size, and never the rule or a person (docs/product/money-visibility.md).
 *
 * Campaigns: a campaign is ONE Concierge Send review per person (each in
 * their own club ↔ person thread), reviewed together and confirmed by a
 * person. Nothing is sent before `confirmCampaign`; Concierge chooses each
 * person's one channel, holds quiet hours and honours STOP; a person who
 * said no to club marketing on that channel is left out
 * (docs/product/concierge.md).
 */
import {
  conciergeChannels,
  conciergeDeliveryStatuses,
  conciergeUnreachableReasons,
} from "@duna/db/schema";
import { z } from "zod";
import { audienceRuleAstSchema } from "../contracts";
import { w3IdempotencyKeySchema } from "./w3-common";

const uuid = z.string().uuid();
const isoDateTime = z.iso.datetime();

export const marketingAudienceModeSchema = z.enum([
  "static",
  "dynamic",
  "hybrid",
]);

export const marketingAudienceMemberSchema = z.object({
  id: uuid,
  displayName: z.string(),
  initials: z.string(),
  avatarUrl: z.string().optional(),
});

export const marketingAudienceSchema = z.object({
  id: uuid,
  name: z.string(),
  mode: marketingAudienceModeSchema,
  status: z.enum(["active", "archived"]),
  revision: z.number().int().nonnegative(),
  estimatedSize: z.number().int().nonnegative(),
  projectionStatus: z.enum(["complete", "partial", "unavailable"]),
  unavailableFactKeys: z.array(z.string()).readonly(),
  updatedAt: isoDateTime,
  /** A preview of who is in it: empty when `restricted`. */
  members: z.array(marketingAudienceMemberSchema).readonly(),
  /** The current rule, absent when `restricted`. */
  ruleAst: z.unknown().optional(),
  usesPaymentFacts: z.boolean(),
  restricted: z.boolean(),
});

export const marketingAudiencesSchema = z.object({
  audiences: z.array(marketingAudienceSchema).readonly(),
  /** Everyone active at the club right now (the "Everyone" audience). */
  everyoneCount: z.number().int().nonnegative(),
  /** Owners and managers may build live-rule audiences; others pick people. */
  canUseRules: z.boolean(),
  /** May see club money, so payment rules and their members too. */
  canSeePaymentRules: z.boolean(),
});

export const marketingAudienceInputSchema = z.object({ audienceId: uuid });

export const marketingAudienceDetailSchema = marketingAudienceSchema.extend({
  includePersonIds: z.array(uuid).readonly(),
  excludePersonIds: z.array(uuid).readonly(),
  history: z
    .array(
      z.object({
        revision: z.number().int(),
        createdAt: isoDateTime,
        current: z.boolean(),
      }),
    )
    .readonly(),
});

export const marketingAudiencePersonSchema = z.object({
  id: uuid,
  displayName: z.string(),
  initials: z.string(),
  avatarUrl: z.string().optional(),
  homeMarket: z.string().optional(),
  isMinor: z.boolean(),
  roles: z.array(z.enum(["player", "member", "parent"])).readonly(),
});

export const marketingAudiencePeopleSchema = z.object({
  people: z.array(marketingAudiencePersonSchema).readonly(),
});

const audienceDefinition = {
  mode: marketingAudienceModeSchema,
  ruleAst: audienceRuleAstSchema,
  includePersonIds: z.array(uuid).max(5_000),
  excludePersonIds: z.array(uuid).max(5_000),
};

export const marketingPreviewAudienceInputSchema = z.object(audienceDefinition);
export const marketingAudiencePreviewSchema = z.object({
  candidateCount: z.number().int().nonnegative(),
  estimatedSize: z.number().int().nonnegative(),
  unavailableFactKeys: z.array(z.string()).readonly(),
  /** Up to ten people the definition includes, by id (names from `people`). */
  memberIds: z.array(uuid).readonly(),
});

export const marketingSaveAudienceInputSchema = z.object({
  /** Present: save a new revision of this audience. */
  audienceId: uuid.optional(),
  name: z.string().trim().min(2).max(140),
  ...audienceDefinition,
  idempotencyKey: uuid,
});

export const marketingArchiveAudienceInputSchema = z.object({
  audienceId: uuid,
  idempotencyKey: uuid,
});

/* ---------------------------------------------------------------- Campaigns */

export const marketingChannelSchema = z.enum(conciergeChannels);
export const marketingChannelsSchema = z.object({
  channels: z
    .array(
      z.object({
        channel: marketingChannelSchema,
        availability: z.enum([
          "available",
          "not-enabled",
          "provider-not-configured",
        ]),
      }),
    )
    .readonly(),
});

/** Why someone in the audience is not reached. */
export const marketingUnreachableReasonSchema = z.enum([
  ...conciergeUnreachableReasons,
  /** Said no to club marketing on the channel they would be reached on. */
  "marketing-opt-out",
]);

/** `"everyone"`: every active person at the club. */
export const marketingCampaignAudienceRefSchema = z.union([
  uuid,
  z.literal("everyone"),
]);

export const marketingCampaignRecipientSchema = z.object({
  personId: uuid,
  displayName: z.string(),
  /** Set when this person is reached as the guardian of a junior. */
  guardianOf: z.string().optional(),
  channel: marketingChannelSchema,
});

export const marketingCampaignUnreachableSchema = z.object({
  personId: uuid,
  displayName: z.string(),
  guardianOf: z.string().optional(),
  reason: marketingUnreachableReasonSchema,
});

export const marketingCampaignStatusSchema = z.enum([
  "draft",
  "ready",
  "sending",
  "sent",
  "cancelled",
]);

export const marketingCampaignSummarySchema = z.object({
  campaignId: uuid,
  name: z.string(),
  status: marketingCampaignStatusSchema,
  audienceName: z.string().optional(),
  /** People the review reaches; absent for a draft saved before reviews existed. */
  recipientCount: z.number().int().nonnegative().optional(),
  /** People it was sent to. */
  sentCount: z.number().int().nonnegative().optional(),
  createdAt: isoDateTime,
  sentAt: isoDateTime.optional(),
});

export const marketingCampaignsSchema = z.object({
  campaigns: z.array(marketingCampaignSummarySchema).readonly(),
});

export const marketingReviewCampaignInputSchema = z.object({
  /** Present: replace this draft's review (its old reviews are withdrawn). */
  campaignId: uuid.optional(),
  name: z.string().trim().min(2).max(120),
  audienceId: marketingCampaignAudienceRefSchema,
  body: z.string().trim().min(1).max(4000),
});

export const marketingCampaignReviewSchema = z.object({
  campaignId: uuid,
  name: z.string(),
  body: z.string(),
  audience: z.object({
    id: marketingCampaignAudienceRefSchema,
    name: z.string(),
    revision: z.number().int().nonnegative().optional(),
    /** Some rule facts are not connected yet, so the count may be short. */
    partial: z.boolean(),
  }),
  /** SHA-256 over the text and every person's reviewed send. */
  reviewHash: z.string().regex(/^[0-9a-f]{64}$/),
  expiresAt: isoDateTime,
  recipients: z.array(marketingCampaignRecipientSchema).readonly(),
  unreachable: z.array(marketingCampaignUnreachableSchema).readonly(),
  recipientCount: z.number().int().nonnegative(),
  unreachableCount: z.number().int().nonnegative(),
  guardianNote: z.string().optional(),
});

export const marketingConfirmCampaignInputSchema = z.object({
  campaignId: uuid,
  reviewHash: z.string().regex(/^[0-9a-f]{64}$/),
  idempotencyKey: w3IdempotencyKeySchema,
});

export const marketingCampaignInputSchema = z.object({ campaignId: uuid });

export const marketingCampaignDeliverySchema = z.object({
  personId: uuid,
  displayName: z.string(),
  guardianOf: z.string().optional(),
  channel: marketingChannelSchema.optional(),
  /** Concierge's delivery state, or `not-sent` with the reason. */
  status: z.union([z.enum(conciergeDeliveryStatuses), z.literal("not-sent")]),
  reason: z
    .enum([
      ...conciergeUnreachableReasons,
      "marketing-opt-out",
      "changed-since-review",
    ])
    .optional(),
  at: isoDateTime.optional(),
});

export const marketingCampaignDetailSchema =
  marketingCampaignSummarySchema.extend({
    body: z.string(),
    audienceId: marketingCampaignAudienceRefSchema.optional(),
    /** The open review of a draft that can still be sent. */
    review: marketingCampaignReviewSchema.optional(),
    /** Each person after a send: their channel and what happened. */
    deliveries: z.array(marketingCampaignDeliverySchema).readonly(),
  });

export type MarketingAudience = z.infer<typeof marketingAudienceSchema>;
export type MarketingAudiences = z.infer<typeof marketingAudiencesSchema>;
export type MarketingAudienceDetail = z.infer<
  typeof marketingAudienceDetailSchema
>;
export type MarketingAudiencePerson = z.infer<
  typeof marketingAudiencePersonSchema
>;
export type MarketingAudiencePreview = z.infer<
  typeof marketingAudiencePreviewSchema
>;
export type MarketingChannels = z.infer<typeof marketingChannelsSchema>;
export type MarketingCampaignSummary = z.infer<
  typeof marketingCampaignSummarySchema
>;
export type MarketingCampaignReview = z.infer<
  typeof marketingCampaignReviewSchema
>;
export type MarketingCampaignDetail = z.infer<
  typeof marketingCampaignDetailSchema
>;
export type MarketingCampaignDelivery = z.infer<
  typeof marketingCampaignDeliverySchema
>;
export type MarketingUnreachableReason = z.infer<
  typeof marketingUnreachableReasonSchema
>;
