/**
 * Router seam: training-drills (owners: B5 library and storefront, B6a scene
 * model). Shapes are frozen in ../contracts/training-drills.ts (W3-0).
 *
 * Mounted once in ../router.ts:
 *   operator.trainingDrills  organizationProcedure("training:read" | "training:write")
 *   player.trainingDrills    protectedProcedure (drills shared with the athlete; read-only)
 *   public.trainingDrills    publicProcedure (the store; read-only)
 *
 * Every procedure returns its fixture from @duna/core/demo/training-drills
 * in demo mode and calls the B5 service in ../services/training-drills/
 * otherwise (the library and drill detail are for coaches: the service
 * checks "training:write"). The store and purchases honour
 * the `training.storefront` kill switch. Nothing here takes a payment: a
 * paid purchase stays pending until the person completes checkout.
 */
import {
  trainingDrillsDetailOutput,
  trainingDrillsListingOutput,
  trainingDrillsStoreOutput,
} from "../router-outputs";
import { trainingDrillsDemo } from "@duna/core/demo/training-drills";
import { TRPCError } from "@trpc/server";
import {
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiActor, ApiContext } from "../context";
import {
  trainingDrillsArchiveInputSchema,
  trainingDrillsDescribeAvailabilitySchema,
  trainingDrillsDescribeInputSchema,
  trainingDrillsInterpretationSchema,
  trainingDrillsInterpretInputSchema,
  trainingDrillsDrillInputSchema,
  trainingDrillsLibraryInputSchema,
  trainingDrillsLibrarySchema,
  trainingDrillsListingInputSchema,
  trainingDrillsPurchaseInputSchema,
  trainingDrillsPurchaseSchema,
  trainingDrillsPurchasesSchema,
  trainingDrillsProposalSchema,
  trainingDrillsSaveListingInputSchema,
  trainingDrillsSaveVersionInputSchema,
  trainingDrillsSetScopeInputSchema,
  trainingDrillsStoreInputSchema,
  trainingDrillsStoreItemSchema,
  trainingDrillsSubmitForReviewInputSchema,
} from "../contracts/training-drills";
import { isFeatureEnabled } from "../feature-flag-evaluator";
import { redactMoney } from "../money-visibility";
import { PROVIDER_NOT_CONFIGURED_MESSAGE } from "../observability/trpc";
import { usesDemoData } from "../services/data-source";
import * as service from "../services/training-drills";
import {
  followedPeople,
  type TrainingContext,
} from "../services/training-programs";
import {
  draftTrainingDrillWithModel,
  trainingModelConfigured,
} from "../training-service";
import { domainSeamStatus, domainSeamStatusSchema } from "./seam-status";

const DOMAIN = "training-drills";
const read = organizationProcedure("training:read");
const write = organizationProcedure("training:write");
const demo = trainingDrillsDemo;

function trainingContext(ctx: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
}): TrainingContext {
  return {
    actor: ctx.actor,
    organizationId: ctx.organizationId,
    requestId: ctx.requestId,
    now: ctx.now,
    ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
  };
}

function demoDetail(drillId: string) {
  if (drillId === demo.detail.id) return demo.detail;
  const summary = demo.summaries.find((item) => item.id === drillId);
  if (!summary) throw new TRPCError({ code: "NOT_FOUND" });
  const base = { ...demo.detail, listing: undefined, scene: undefined };
  const listing = demo.listings.find((item) => item.drillId === drillId);
  return {
    ...base,
    ...summary,
    reviewChecks:
      summary.reviewState === "not-submitted" ? [] : demo.reviewChecks,
    ...(listing ? { listing } : {}),
  };
}

function demoListing(listingId: string) {
  const listing =
    demo.listings.find((item) => item.id === listingId) ??
    demo.store.find((item) => item.listing.id === listingId)?.listing;
  if (!listing) throw new TRPCError({ code: "NOT_FOUND" });
  return listing;
}

async function storefrontEnabled(ctx: ApiContext): Promise<boolean> {
  return isFeatureEnabled("training.storefront", {
    organizationId: ctx.actor?.organizationId,
    context: ctx,
  });
}

async function describeEnabled(ctx: ApiContext): Promise<boolean> {
  return isFeatureEnabled("training.describeDrill", {
    organizationId: ctx.actor?.organizationId,
    context: ctx,
  });
}

async function demoStore(ctx: ApiContext) {
  const enabled = await storefrontEnabled(ctx);
  return { enabled, items: enabled ? [...demo.store] : [] };
}

export const trainingDrillsOperatorRouter = router({
  status: read
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus(DOMAIN)),

  /** Library by scope: My drills, Our club, Duna library, Purchased (DL-Library). */
  library: read
    .input(trainingDrillsLibraryInputSchema)
    .output(trainingDrillsLibrarySchema)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          scope: input.scope,
          items: demo.summaries.filter(
            (item) =>
              (input.archived
                ? item.status === "archived"
                : item.status !== "archived") &&
              (input.scope === "purchased"
                ? item.purchased
                : !item.purchased && item.scope === input.scope),
          ),
        };
      }
      return service.library(trainingContext(ctx), input);
    }),

  /** Drill detail with versions, scene, review checks and listing (DL-Detail). */
  drill: read
    .input(trainingDrillsDrillInputSchema)
    .output(trainingDrillsDetailOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) return demoDetail(input.drillId);
      return service.drillDetail(trainingContext(ctx), input.drillId);
    }),

  /** Create a drill or save a new version (scene validated by packages/training-scene). */
  saveVersion: write
    .input(trainingDrillsSaveVersionInputSchema)
    .output(trainingDrillsDetailOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return demoDetail(input.drillId ?? demo.summaries[1]!.id);
      }
      return service.saveVersion(trainingContext(ctx), input);
    }),

  /** "Private → Our club". */
  setScope: write
    .input(trainingDrillsSetScopeInputSchema)
    .output(trainingDrillsDetailOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return { ...demoDetail(input.drillId), scope: input.scope };
      }
      return service.setScope(trainingContext(ctx), input);
    }),

  /** Archive or restore (H-DRILL): the people who may edit it. Plans keep their versions. */
  archive: write
    .input(trainingDrillsArchiveInputSchema)
    .output(trainingDrillsDetailOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const detail = demoDetail(input.drillId);
        if (detail.scope === "duna" || detail.purchased) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message:
              "Duna and purchased drills are read-only. Copy it to change it.",
          });
        }
        return {
          ...detail,
          status: input.archived
            ? ("archived" as const)
            : detail.scope === "club"
              ? ("published" as const)
              : ("draft" as const),
        };
      }
      return service.setArchived(trainingContext(ctx), input);
    }),

  /** Whether "Describe a drill" can run here: kill switch, Duna's AI, demo. */
  describeAvailability: write
    .output(trainingDrillsDescribeAvailabilitySchema)
    .query(async ({ ctx }) => ({
      enabled: await describeEnabled(ctx),
      configured: usesDemoData() || trainingModelConfigured(),
      demo: usesDemoData(),
    })),

  /**
   * "Describe a drill" (H-DRILL): the coach's words in, Duna's proposed
   * scene out, validated by the scene model. Saves nothing; the coach saves
   * with saveVersion. Off: PRECONDITION_FAILED; no model: not configured.
   */
  describe: write
    .use(
      rateLimitMiddleware({
        id: "training-drill-describe",
        capacity: 12,
        refillPerMinute: 4,
        scope: "organization",
      }),
    )
    .input(trainingDrillsDescribeInputSchema)
    .output(trainingDrillsProposalSchema)
    .mutation(async ({ input, ctx }) => {
      if (!(await describeEnabled(ctx))) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Describing a drill is switched off here.",
        });
      }
      if (usesDemoData()) {
        return service.demoProposal(service.readDescription(input.description));
      }
      if (!trainingModelConfigured()) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: PROVIDER_NOT_CONFIGURED_MESSAGE,
        });
      }
      return service.describeDrill(
        { description: input.description, organizationId: ctx.organizationId },
        (modelInput) => draftTrainingDrillWithModel(modelInput, ctx.now),
      );
    }),

  /**
   * "Write the coaching notes" (H-DRILL; the classic "Interpret with Sol"):
   * the drawing in words in, coaching words out. Saves nothing. Same kill
   * switch and AI as describe.
   */
  interpret: write
    .use(
      rateLimitMiddleware({
        id: "training-drill-interpret",
        capacity: 12,
        refillPerMinute: 4,
        scope: "organization",
      }),
    )
    .input(trainingDrillsInterpretInputSchema)
    .output(trainingDrillsInterpretationSchema)
    .mutation(async ({ input, ctx }) => {
      if (!(await describeEnabled(ctx))) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Duna's drill writing is switched off here.",
        });
      }
      if (usesDemoData()) return service.demoInterpretation(input);
      if (!trainingModelConfigured()) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: PROVIDER_NOT_CONFIGURED_MESSAGE,
        });
      }
      return service.interpretDrill(
        { ...input, organizationId: ctx.organizationId },
        (modelInput) => draftTrainingDrillWithModel(modelInput, ctx.now),
      );
    }),

  /** Start the checks a public listing needs (scene, no personal data, Duna review). */
  submitForReview: write
    .input(trainingDrillsSubmitForReviewInputSchema)
    .output(trainingDrillsDetailOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          ...demoDetail(input.drillId),
          reviewState: "checks-running" as const,
          reviewChecks: demo.reviewChecks,
        };
      }
      return service.submitForReview(trainingContext(ctx), input);
    }),

  /** Create or change the listing (DL-Share); it is listed only once approved. */
  saveListing: write
    .input(trainingDrillsSaveListingInputSchema)
    .output(trainingDrillsListingOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const existing = demo.listings.find(
          (item) => item.drillId === input.drillId,
        );
        return {
          ...(existing ?? demo.listings[1]!),
          drillId: input.drillId,
          drillVersionId: input.drillVersionId,
          pricing: input.pricing,
          price: input.price,
          licenseTerms: input.licenseTerms,
          listedAs: input.listedAs,
          status: "pending-review" as const,
        };
      }
      return service.saveListing(
        trainingContext(ctx),
        input,
        await storefrontEnabled(ctx),
      );
    }),

  delist: write
    .input(trainingDrillsListingInputSchema)
    .output(trainingDrillsListingOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          ...demoListing(input.listingId),
          status: "delisted" as const,
          delistedAt: "2026-11-27T18:30:00.000Z",
        };
      }
      return service.delist(trainingContext(ctx), input.listingId);
    }),

  /** The Duna store: listed drills from every club (DL-Store). */
  store: read
    .input(trainingDrillsStoreInputSchema)
    .output(trainingDrillsStoreOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) return demoStore(ctx);
      return service.store(
        { actor: ctx.actor, organizationId: ctx.organizationId },
        input,
        await storefrontEnabled(ctx),
      );
    }),

  /** Free: complete at once. Paid: pending until the person completes checkout. */
  purchase: write
    .input(trainingDrillsPurchaseInputSchema)
    .output(trainingDrillsPurchaseSchema)
    .mutation(async ({ input, ctx }) => {
      if (!(await storefrontEnabled(ctx))) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "The drill store is switched off.",
        });
      }
      if (usesDemoData()) {
        const listing = demoListing(input.listingId);
        const paid = listing.price.amountMinor > 0;
        return redactMoney(
          "trainingDrillPurchase",
          {
            id: demo.purchases[paid ? 2 : 1]!.id,
            listingId: listing.id,
            drillId: listing.drillId,
            status: paid ? ("pending" as const) : ("complete" as const),
            price: listing.price,
            buyer: {
              kind: input.buyAs,
              id:
                input.buyAs === "organization"
                  ? ctx.actor!.organizationId!
                  : ctx.actor!.personId,
            },
            checkoutRequired: paid,
            ...(paid ? {} : { completedAt: "2026-11-27T18:30:00.000Z" }),
          },
          ctx.actor!,
        );
      }
      return redactMoney(
        "trainingDrillPurchase",
        await service.purchase(trainingContext(ctx), input, true),
        ctx.actor!,
      );
    }),

  purchases: read
    .output(trainingDrillsPurchasesSchema)
    .query(async ({ ctx }) =>
      redactMoney(
        "trainingDrillPurchases",
        usesDemoData()
          ? { items: [...demo.purchases] }
          : await service.purchases(trainingContext(ctx)),
        ctx.actor!,
      ),
    ),
});

export const trainingDrillsPlayerRouter = router({
  status: protectedProcedure
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus(DOMAIN)),

  /** A drill a coach shared with the athlete (read-only, published only). */
  drill: protectedProcedure
    .input(trainingDrillsDrillInputSchema)
    .output(trainingDrillsDetailOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const detail = demoDetail(input.drillId);
        if (detail.status !== "published") {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        return detail;
      }
      return service.playerDrill(
        ctx.actor,
        input.drillId,
        await followedPeople(ctx.actor),
        ctx.now,
      );
    }),
});

export const trainingDrillsPublicRouter = router({
  status: publicProcedure
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus(DOMAIN)),

  /** The public store (listed drills only). */
  store: publicProcedure
    .input(trainingDrillsStoreInputSchema)
    .output(trainingDrillsStoreOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) return demoStore(ctx);
      return service.store({}, input, await storefrontEnabled(ctx));
    }),

  /** One public listing with its drill summary. */
  listing: publicProcedure
    .input(trainingDrillsListingInputSchema)
    .output(trainingDrillsStoreItemSchema)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const item = demo.store.find(
          (entry) => entry.listing.id === input.listingId,
        );
        if (!item) throw new TRPCError({ code: "NOT_FOUND" });
        return item;
      }
      return service.publicListing(
        input.listingId,
        await storefrontEnabled(ctx),
      );
    }),
});
