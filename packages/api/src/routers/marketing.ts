/**
 * Router seam: marketing (owner: H-MARKETING). Mounted once in ../router.ts
 * as `operator.marketing`. Shapes: ../contracts/marketing.ts. Services:
 * ../services/marketing/ (docs/product/money-visibility.md for the payment
 * rule, docs/product/concierge.md for how a club's messages are sent).
 *
 * Audiences ("audiences:read" / "audiences:write"): the rule and members of
 * an audience on payment facts reach only actors who may see club money;
 * decided in ../audience-service.ts.
 *
 * Campaigns: read "messages:read"; prepare a review "messages:propose" (and
 * "audiences:read" to choose the audience); confirm "messages:write",
 * rate-limited per club and per sender, idempotent. A campaign is one
 * Concierge Send review per person; only `confirmCampaign`, by a signed-in
 * person, for the exact review hash they saw, sends.
 *
 * Demo mode answers from the demo club's people and keeps campaigns in
 * memory; it never calls a messaging provider.
 */
import { TRPCError } from "@trpc/server";
import { organizationProcedure, rateLimitMiddleware, router } from "../auth";
import {
  marketingArchiveAudienceInputSchema,
  marketingAudienceDetailSchema,
  marketingAudienceInputSchema,
  marketingAudiencePeopleSchema,
  marketingAudiencePreviewSchema,
  marketingAudienceSchema,
  marketingAudiencesSchema,
  marketingCampaignDetailSchema,
  marketingCampaignInputSchema,
  marketingCampaignReviewSchema,
  marketingCampaignsSchema,
  marketingChannelsSchema,
  marketingConfirmCampaignInputSchema,
  marketingPreviewAudienceInputSchema,
  marketingReviewCampaignInputSchema,
  marketingSaveAudienceInputSchema,
} from "../contracts/marketing";
import { executeIdempotent } from "../idempotency";
import {
  archiveMarketingAudience,
  guardedAudience,
  loadMarketingAudience,
  loadMarketingAudiencePeople,
  loadMarketingAudiences,
  previewMarketingAudience,
  saveMarketingAudience,
} from "../services/marketing/audiences";
import {
  cancelCampaign,
  confirmCampaign,
  listCampaigns,
  loadCampaign,
  loadMarketingChannels,
  MarketingCampaignError,
  reviewCampaign,
} from "../services/marketing/campaigns";
import {
  demoCampaign,
  demoCampaigns,
  demoCancelCampaign,
  demoConfirmCampaign,
  demoReviewCampaign,
} from "../services/marketing/demo";
import { guardedConcierge } from "../services/concierge";
import { usesDemoData } from "../services/data-source";

const readAudiences = organizationProcedure("audiences:read");
const writeAudiences = organizationProcedure("audiences:write");
const readCampaigns = organizationProcedure("messages:read");
const proposeCampaign = organizationProcedure("messages:propose").use(
  rateLimitMiddleware({
    id: "marketing-review",
    capacity: 10,
    refillPerMinute: 4,
    scope: "organization",
  }),
);
const sendCampaign = organizationProcedure("messages:write")
  .use(
    rateLimitMiddleware({
      id: "marketing-send",
      capacity: 5,
      refillPerMinute: 2,
      scope: "organization",
    }),
  )
  .use(
    rateLimitMiddleware({
      id: "marketing-send-person",
      capacity: 3,
      refillPerMinute: 1,
    }),
  );

/** Once per idempotency key; a replay answers what the first call did. */
async function once<T extends object>(input: {
  readonly key: string;
  readonly procedure: string;
  readonly request: object;
  readonly ctx: {
    readonly actor: { readonly personId: string };
    readonly organizationId: string;
    readonly now: Date;
  };
  readonly execute: () => Promise<T>;
}): Promise<T> {
  // Idempotency errors become tRPC answers in guardedConcierge.
  return guardedConcierge(
    async () =>
      (
        await executeIdempotent({
          key: input.key,
          procedure: input.procedure,
          personId: input.ctx.actor.personId,
          organizationId: input.ctx.organizationId,
          request: JSON.parse(JSON.stringify(input.request)),
          now: input.ctx.now,
          execute: input.execute,
        })
      ).result,
  );
}

/** Campaign and Concierge errors as tRPC answers written for people. */
async function guardedCampaign<T>(run: () => Promise<T>): Promise<T> {
  return guardedAudience(() =>
    guardedConcierge(async () => {
      try {
        return await run();
      } catch (error) {
        if (error instanceof MarketingCampaignError)
          throw new TRPCError({ code: error.code, message: error.message });
        throw error;
      }
    }),
  );
}

export const marketingOperatorRouter = router({
  /** The club's audiences: rule, size and a preview of who is in each. */
  audiences: readAudiences
    .output(marketingAudiencesSchema)
    .query(({ ctx }) =>
      guardedAudience(() => loadMarketingAudiences(ctx.actor)),
    ),

  /** One audience, its current definition and its revisions. */
  audience: readAudiences
    .input(marketingAudienceInputSchema)
    .output(marketingAudienceDetailSchema)
    .query(({ ctx, input }) =>
      guardedAudience(() => loadMarketingAudience(ctx.actor, input.audienceId)),
    ),

  /** The people an audience can be built from. */
  audiencePeople: readAudiences
    .output(marketingAudiencePeopleSchema)
    .query(({ ctx }) =>
      guardedAudience(() => loadMarketingAudiencePeople(ctx.actor)),
    ),

  /** Who a definition would include, before it is saved. Saves nothing. */
  previewAudience: writeAudiences
    .input(marketingPreviewAudienceInputSchema)
    .output(marketingAudiencePreviewSchema)
    .query(({ ctx, input }) =>
      guardedAudience(() =>
        previewMarketingAudience(ctx.actor, {
          ...input,
          ruleAst: input.ruleAst as never,
        }),
      ),
    ),

  /** Create an audience, or save a new revision of one. Sends nothing. */
  saveAudience: writeAudiences
    .input(marketingSaveAudienceInputSchema)
    .output(marketingAudienceSchema)
    .mutation(({ ctx, input }) =>
      once({
        key: input.idempotencyKey,
        procedure: "operator.marketing.saveAudience",
        request: input,
        ctx,
        execute: () =>
          guardedAudience(() =>
            saveMarketingAudience({
              actor: ctx.actor,
              ...(input.audienceId ? { audienceId: input.audienceId } : {}),
              name: input.name,
              mode: input.mode,
              ruleAst: input.ruleAst as never,
              includePersonIds: input.includePersonIds,
              excludePersonIds: input.excludePersonIds,
              now: ctx.now,
            }),
          ),
      }),
    ),

  /** Archive an audience: its revisions stay; it can't be chosen again. */
  archiveAudience: writeAudiences
    .input(marketingArchiveAudienceInputSchema)
    .output(marketingAudienceSchema)
    .mutation(({ ctx, input }) =>
      once({
        key: input.idempotencyKey,
        procedure: "operator.marketing.archiveAudience",
        request: input,
        ctx,
        execute: () =>
          guardedAudience(() =>
            archiveMarketingAudience(ctx.actor, input.audienceId, ctx.now),
          ),
      }),
    ),

  /** Which channels can carry a message here (the rest are "not set up"). */
  channels: readCampaigns
    .output(marketingChannelsSchema)
    .query(({ ctx }) => loadMarketingChannels(ctx.organizationId)),

  campaigns: readCampaigns
    .output(marketingCampaignsSchema)
    .query(async ({ ctx }) => ({
      campaigns: usesDemoData()
        ? demoCampaigns(ctx.organizationId)
        : await listCampaigns(ctx.organizationId),
    })),

  /** A campaign: its open review, or each person's delivery after a send. */
  campaign: readCampaigns
    .input(marketingCampaignInputSchema)
    .output(marketingCampaignDetailSchema)
    .query(({ ctx, input }) =>
      guardedCampaign(async () =>
        usesDemoData()
          ? demoCampaign(ctx.organizationId, input.campaignId, ctx.now)
          : loadCampaign({
              organizationId: ctx.organizationId,
              campaignId: input.campaignId,
              now: ctx.now,
            }),
      ),
    ),

  /**
   * Prepare the campaign's review: who gets it, on which channel, who can't
   * be reached and why. Sends nothing.
   */
  reviewCampaign: proposeCampaign
    .input(marketingReviewCampaignInputSchema)
    .output(marketingCampaignReviewSchema)
    .mutation(({ ctx, input }) =>
      guardedCampaign(() => {
        const request = {
          actor: ctx.actor,
          organizationId: ctx.organizationId,
          ...(input.campaignId ? { campaignId: input.campaignId } : {}),
          name: input.name,
          audienceId: input.audienceId,
          body: input.body,
          requestId: ctx.requestId,
          now: ctx.now,
        };
        if (usesDemoData()) {
          if (
            !ctx.actor.scopes.includes("*") &&
            !ctx.actor.scopes.includes("audiences:read")
          )
            throw new MarketingCampaignError(
              "FORBIDDEN",
              "Choosing an audience needs access to audiences.",
            );
          return demoReviewCampaign(request);
        }
        return reviewCampaign(request);
      }),
    ),

  /** A person presses Send. Valid only for the review hash they saw. */
  confirmCampaign: sendCampaign
    .input(marketingConfirmCampaignInputSchema)
    .output(marketingCampaignDetailSchema)
    .mutation(({ ctx, input }) =>
      guardedCampaign(async () => {
        if (usesDemoData())
          return demoConfirmCampaign({
            organizationId: ctx.organizationId,
            campaignId: input.campaignId,
            reviewHash: input.reviewHash,
            now: ctx.now,
          });
        const { result } = await executeIdempotent({
          key: input.idempotencyKey,
          procedure: "marketing.confirmCampaign",
          personId: ctx.actor.personId,
          organizationId: ctx.organizationId,
          request: {
            campaignId: input.campaignId,
            reviewHash: input.reviewHash,
          },
          now: ctx.now,
          execute: () =>
            confirmCampaign({
              actor: ctx.actor,
              organizationId: ctx.organizationId,
              campaignId: input.campaignId,
              reviewHash: input.reviewHash,
              requestId: ctx.requestId,
              now: ctx.now,
            }),
          hydrateReplay: () =>
            loadCampaign({
              organizationId: ctx.organizationId,
              campaignId: input.campaignId,
              now: ctx.now,
            }),
        });
        return result;
      }),
    ),

  /** Withdraw a campaign that hasn't been sent. */
  cancelCampaign: proposeCampaign
    .input(marketingCampaignInputSchema)
    .output(marketingCampaignDetailSchema)
    .mutation(({ ctx, input }) =>
      guardedCampaign(async () =>
        usesDemoData()
          ? demoCancelCampaign({
              organizationId: ctx.organizationId,
              campaignId: input.campaignId,
            })
          : cancelCampaign({
              actor: ctx.actor,
              organizationId: ctx.organizationId,
              campaignId: input.campaignId,
              requestId: ctx.requestId,
              now: ctx.now,
            }),
      ),
    ),
});
