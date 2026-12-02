/**
 * Router seam: club brand tools (owner: BRAND). A club's logo and its
 * generated membership card backgrounds (docs/product/club-brand.md).
 *
 * Mounted in ../router.ts:
 *   operator.brand   the studio read and every change that needs no file
 *                    storage. Reads need `sessions:read`; every change also
 *                    needs the owner or an admin (checked in the service)
 *                    and writes an audit row.
 *   player.brand     the published backgrounds for a member's cards.
 *
 * Changes that store files (the logo upload, its sizes, "Improve it",
 * inspiration media, the background job) are service functions the HQ
 * routes call with their storage: see ../services/brand.
 *
 * Without the image and video service, `requestCardBackground` answers the
 * honest not-configured state and nothing is called.
 */
import { brandStudioOutput } from "../router-outputs";
import { brandDemoAllowance, brandDemoColors } from "@duna/core/demo/brand";
import { TRPCError } from "@trpc/server";
import {
  organizationProcedure,
  protectedProcedure,
  rateLimitMiddleware,
  requireScope,
  router,
} from "../auth";
import type { ApiActor } from "../context";
import {
  clubIdentitySchema,
  cardBackgroundIdInputSchema,
  cardBackgroundSchema,
  publishCardBackgroundInputSchema,
  publishedCardBackgroundSchema,
  publishedCardBackgroundsInputSchema,
  removeBrandAssetInputSchema,
  requestCardBackgroundInputSchema,
  restoreCardBackgroundInputSchema,
} from "../contracts/brand";
import { screenPublicCommunityComment } from "../duna-ai-support";
import { isFeatureEnabled } from "../feature-flag-evaluator";
import {
  executeIdempotent,
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "../idempotency";
import { providerNotConfigured } from "../observability";
import { usesDemoData } from "../services/data-source";
import {
  brandStudioStatics,
  canEditBrand,
  discardCardBackground,
  isCardBackgroundServiceConfigured,
  loadBrandStudio,
  loadClubIdentities,
  loadPublishedCardBackgrounds,
  publishCardBackground,
  removeBrandAsset,
  requestCardBackground,
  restoreCardBackground,
  type BrandWriter,
  type PromptScreen,
} from "../services/brand";
import { z } from "zod";

const read = organizationProcedure("sessions:read");
const change = organizationProcedure("sessions:read").use(
  rateLimitMiddleware({
    id: "operator-brand-change",
    capacity: 30,
    refillPerMinute: 10,
    scope: "organization",
  }),
);

interface Ctx {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

export function brandWriter(ctx: Ctx): BrandWriter {
  return {
    personId: ctx.actor.personId,
    roles: ctx.actor.roles,
    organizationId: ctx.organizationId,
    requestId: ctx.requestId,
    ipAddress: ctx.ipAddress,
    now: ctx.now,
  };
}

/** The demo has no database: changes are kept by HQ's demo layer instead. */
function noDemo(): void {
  if (usesDemoData()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "This is demo data, so nothing was changed.",
    });
  }
}

async function once<T extends object>(
  ctx: Ctx,
  procedure: string,
  input: { readonly idempotencyKey: string },
  execute: () => Promise<T>,
): Promise<T> {
  try {
    const { result } = await executeIdempotent({
      key: input.idempotencyKey,
      procedure,
      personId: ctx.actor.personId,
      organizationId: ctx.organizationId,
      request: input as Record<string, unknown>,
      now: ctx.now,
      execute,
    });
    return result;
  } catch (error) {
    if (
      error instanceof IdempotencyConflictError ||
      error instanceof IdempotencyInProgressError
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This change is already in progress.",
      });
    }
    throw error;
  }
}

const generationEnabled = (ctx: Ctx) =>
  isFeatureEnabled("brand.cardBackgrounds", {
    organizationId: ctx.organizationId,
    context: ctx,
  });

/**
 * The existing moderation path for free text. `block` refuses the words; a
 * screen that could not run lets them through, because they are only ever
 * quoted as style notes under Duna's direction.
 */
const screenPrompt: PromptScreen = (prompt) =>
  screenPublicCommunityComment(prompt);

export const brandOperatorRouter = router({
  /** The logo, the card backgrounds, the allowance and what is set up. */
  studio: read.output(brandStudioOutput).query(async ({ ctx }) => {
    // Set up here, and not switched off (the flag is a kill switch).
    const configured =
      (await isCardBackgroundServiceConfigured()) &&
      (await generationEnabled(ctx));
    if (usesDemoData()) {
      return {
        canEdit: canEditBrand(ctx.actor.roles),
        colors: [...brandDemoColors],
        logo: {
          version: null,
          logos: {},
          assets: [],
          improveAvailable: configured,
        },
        cardBackground: {
          configured,
          allowance: { ...brandDemoAllowance },
          ...brandStudioStatics,
          inspirations: [],
          results: [],
          published: null,
          previous: null,
        },
      };
    }
    return loadBrandStudio({
      organizationId: ctx.organizationId,
      roles: ctx.actor.roles,
      now: ctx.now,
      configured,
    });
  }),

  /** This club's colour and logos, for surfaces that draw it (the HQ shell). */
  identity: read.output(clubIdentitySchema).query(async ({ ctx }) => {
    const none = { organizationId: ctx.organizationId, color: null, logos: {} };
    if (usesDemoData()) return none;
    return (await loadClubIdentities([ctx.organizationId]))[0] ?? none;
  }),

  /** Ask for a new card background. Queued; the background job makes it. */
  requestCardBackground: change
    .input(requestCardBackgroundInputSchema)
    .output(cardBackgroundSchema)
    .mutation(async ({ ctx, input }) => {
      noDemo();
      if (
        !(await isCardBackgroundServiceConfigured()) ||
        !(await generationEnabled(ctx))
      )
        providerNotConfigured("imageGeneration");
      return once(ctx, "operator.brand.requestCardBackground", input, () =>
        requestCardBackground({
          writer: brandWriter(ctx),
          providerKey: "higgsfield",
          motionStyle: input.motionStyle,
          prompt: input.prompt,
          inspirationAssetIds: input.inspirationAssetIds,
          screenPrompt,
        }),
      );
    }),

  /** Put a finished background on members' cards. */
  publishCardBackground: change
    .input(publishCardBackgroundInputSchema)
    .output(cardBackgroundSchema)
    .mutation(({ ctx, input }) => {
      noDemo();
      return once(ctx, "operator.brand.publishCardBackground", input, () =>
        publishCardBackground({
          writer: brandWriter(ctx),
          id: input.id,
          contrast: input.contrast,
        }),
      );
    }),

  discardCardBackground: change
    .input(cardBackgroundIdInputSchema)
    .output(cardBackgroundSchema)
    .mutation(({ ctx, input }) => {
      noDemo();
      return once(ctx, "operator.brand.discardCardBackground", input, () =>
        discardCardBackground({ writer: brandWriter(ctx), id: input.id }),
      );
    }),

  /** Go back to the earlier background, or to Duna's own art. */
  restoreCardBackground: change
    .input(restoreCardBackgroundInputSchema)
    .output(z.object({ published: cardBackgroundSchema.nullable() }))
    .mutation(({ ctx, input }) => {
      noDemo();
      return once(ctx, "operator.brand.restoreCardBackground", input, () =>
        restoreCardBackground({ writer: brandWriter(ctx), to: input.to }),
      );
    }),

  removeInspiration: change
    .input(removeBrandAssetInputSchema)
    .output(z.object({ removed: z.boolean() }))
    .mutation(({ ctx, input }) => {
      noDemo();
      return once(ctx, "operator.brand.removeInspiration", input, () =>
        removeBrandAsset({ writer: brandWriter(ctx), id: input.id }),
      );
    }),
});

export const brandPlayerRouter = router({
  /**
   * The colour and logos of these clubs, for the cards in a member's
   * wallet. A club's logo is public, like its club page.
   */
  clubIdentities: protectedProcedure
    .use(requireScope("wallet:read"))
    .input(publishedCardBackgroundsInputSchema)
    .output(z.array(clubIdentitySchema).readonly())
    .query(({ input }) => {
      if (usesDemoData()) return [];
      return loadClubIdentities(input.organizationIds);
    }),

  /**
   * The published card backgrounds of these clubs. A published background
   * is the club's public brand, like its logo: any signed-in person may
   * read it. Clubs without one are simply absent.
   */
  cardBackgrounds: protectedProcedure
    .use(requireScope("wallet:read"))
    .input(publishedCardBackgroundsInputSchema)
    .output(z.array(publishedCardBackgroundSchema).readonly())
    .query(({ input }) => {
      if (usesDemoData()) return [];
      return loadPublishedCardBackgrounds(input.organizationIds);
    }),
});
