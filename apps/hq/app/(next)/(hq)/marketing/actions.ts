"use server";

import { notSetUpMessage } from "@/lib/setup-message";
import type {
  MarketingAudience,
  MarketingAudiencePreview,
  MarketingCampaignDetail,
  MarketingCampaignReview,
} from "@duna/api";
import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { isNotConfiguredAnswer } from "@/components/money/money-data";
import {
  MESSAGE_LIMIT,
  type PromoDraft,
  promoProblems,
  promotionInput,
} from "@/components/marketing/marketing-model";
import type { MarketingResult } from "@/components/marketing/marketing-result";

/**
 * Marketing's changes (H-MARKETING). Each is a person's own action from a
 * Marketing screen; the API checks the permission again. A campaign is only
 * ever sent by `confirmCampaignAction`, with the review hash the person saw,
 * after the confirmation dialog. Every call answers a result instead of
 * throwing, so the screen can say what happened with the reference support
 * needs. Logs carry the action's name and outcome only, never message text,
 * names or amounts.
 */

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

/** Codes whose message the API writes for people. */
const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
]);

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value: string | undefined) =>
  value && uuidPattern.test(value) ? value : crypto.randomUUID();

async function run<T>(
  action: string,
  perform: () => Promise<T>,
  options: {
    readonly nothing?: string;
    readonly revalidate?: boolean;
  } = {},
): Promise<MarketingResult<T>> {
  const nothing = options.nothing ?? "Nothing was changed.";
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    if (options.revalidate !== false) revalidatePath("/marketing", "layout");
    log.info("hq.marketing.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = codeOf(error);
    if (isPermissionDenied(error)) {
      log.info("hq.marketing.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message: `Your role at the club can't do this. ${nothing}`,
        reference: requestId,
      };
    }
    if (isNotConfiguredAnswer(error)) {
      log.info("hq.marketing.action_not_configured", { action });
      return {
        ok: false,
        code: "not-configured",
        message: await notSetUpMessage({ nothing }),
        reference: requestId,
      };
    }
    log.warn("hq.marketing.action_failed", {
      action,
      code: code ?? "unknown",
    });
    return {
      ok: false,
      code: code === "CONFLICT" ? "conflict" : "failed",
      message:
        code && plainCodes.has(code) && error instanceof Error && error.message
          ? `${error.message} ${nothing}`
          : `Something went wrong on our side. ${nothing} Try again.`,
      reference: requestId,
    };
  }
}

function invalid<T>(message: string): MarketingResult<T> {
  return { ok: false, code: "invalid", message };
}

/* ---------------------------------------------------------------- Campaigns */

/** Prepares the review: who gets it, on which channel, who can't be reached. Sends nothing. */
export async function reviewCampaignAction(input: {
  readonly campaignId?: string;
  readonly name: string;
  readonly audienceId: string;
  readonly body: string;
}): Promise<MarketingResult<MarketingCampaignReview>> {
  const name = input.name.trim();
  const body = input.body.trim();
  if (name.length < 2) return invalid("Give the campaign a name.");
  if (!body) return invalid("Write the message.");
  if (body.length > MESSAGE_LIMIT)
    return invalid(`Keep the message under ${MESSAGE_LIMIT} characters.`);
  if (input.audienceId !== "everyone" && !uuidPattern.test(input.audienceId))
    return invalid("Choose who it goes to.");
  return run(
    "reviewCampaign",
    async () =>
      (await getServerCaller()).operator.marketing.reviewCampaign({
        ...(input.campaignId && uuidPattern.test(input.campaignId)
          ? { campaignId: input.campaignId }
          : {}),
        name,
        audienceId: input.audienceId,
        body,
      }),
    { nothing: "Nothing was sent." },
  );
}

/** A person pressed Send on the confirmation: sends exactly the reviewed campaign. */
export async function confirmCampaignAction(input: {
  readonly campaignId: string;
  readonly reviewHash: string;
  readonly idempotencyKey?: string;
}): Promise<MarketingResult<MarketingCampaignDetail>> {
  if (
    !uuidPattern.test(input.campaignId) ||
    !/^[0-9a-f]{64}$/.test(input.reviewHash)
  )
    return invalid("Review the campaign again before sending.");
  return run(
    "confirmCampaign",
    async () =>
      (await getServerCaller()).operator.marketing.confirmCampaign({
        campaignId: input.campaignId,
        reviewHash: input.reviewHash,
        idempotencyKey: uuid(input.idempotencyKey),
      }),
    { nothing: "Nothing was sent." },
  );
}

export async function cancelCampaignAction(input: {
  readonly campaignId: string;
}): Promise<MarketingResult<MarketingCampaignDetail>> {
  if (!uuidPattern.test(input.campaignId))
    return invalid("Campaign not found.");
  return run("cancelCampaign", async () =>
    (await getServerCaller()).operator.marketing.cancelCampaign({
      campaignId: input.campaignId,
    }),
  );
}

/* ---------------------------------------------------------------- Audiences */

interface AudienceDefinition {
  readonly mode: "static" | "dynamic" | "hybrid";
  readonly ruleAst: unknown;
  readonly includePersonIds: readonly string[];
  readonly excludePersonIds: readonly string[];
}

/** Who a definition would include, before it is saved. */
export async function previewAudienceAction(
  input: AudienceDefinition,
): Promise<MarketingResult<MarketingAudiencePreview>> {
  return run(
    "previewAudience",
    async () =>
      (await getServerCaller()).operator.marketing.previewAudience({
        mode: input.mode,
        ruleAst: input.ruleAst as never,
        includePersonIds: [...input.includePersonIds],
        excludePersonIds: [...input.excludePersonIds],
      }),
    { revalidate: false, nothing: "" },
  );
}

/** Creates an audience, or saves a new revision of one. Sends nothing. */
export async function saveAudienceAction(
  input: AudienceDefinition & {
    readonly audienceId?: string;
    readonly name: string;
    readonly idempotencyKey?: string;
  },
): Promise<MarketingResult<MarketingAudience>> {
  const name = input.name.trim();
  if (name.length < 2)
    return invalid("Give the audience a name of at least two letters.");
  if (input.mode === "static" && input.includePersonIds.length === 0)
    return invalid("Choose at least one person.");
  return run("saveAudience", async () =>
    (await getServerCaller()).operator.marketing.saveAudience({
      ...(input.audienceId && uuidPattern.test(input.audienceId)
        ? { audienceId: input.audienceId }
        : {}),
      name,
      mode: input.mode,
      ruleAst: input.ruleAst as never,
      includePersonIds: [...input.includePersonIds],
      excludePersonIds: [...input.excludePersonIds],
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

export async function archiveAudienceAction(input: {
  readonly audienceId: string;
  readonly idempotencyKey?: string;
}): Promise<MarketingResult<MarketingAudience>> {
  if (!uuidPattern.test(input.audienceId))
    return invalid("Audience not found.");
  return run("archiveAudience", async () =>
    (await getServerCaller()).operator.marketing.archiveAudience({
      audienceId: input.audienceId,
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

/* -------------------------------------------------------------- Promo codes */

export interface PromoSaved {
  readonly id: string;
  readonly code: string;
  readonly checkout: "synced" | "pending" | "failed" | "not-applicable";
  /** A new version: whether the previous code was turned off. */
  readonly previousRetired?: boolean;
}

/** Creates a promo code and turns it on, or replaces one with a new version. */
export async function savePromoCodeAction(input: {
  readonly draft: PromoDraft;
  readonly currency: string;
  /** Present: a new version of this code (the old one is turned off once it is ready). */
  readonly revisePromoCodeId?: string;
  readonly idempotencyKey?: string;
}): Promise<MarketingResult<PromoSaved>> {
  const problems = promoProblems(input.draft);
  if (Object.keys(problems).length)
    return invalid("Check the highlighted answers. Nothing was saved.");
  const promotion = promotionInput(input.draft, input.currency);
  return run(
    "savePromoCode",
    async () => {
      const caller = await getServerCaller();
      const idempotencyKey = uuid(input.idempotencyKey);
      if (
        input.revisePromoCodeId &&
        uuidPattern.test(input.revisePromoCodeId)
      ) {
        const saved = await caller.operator.revisePromoCode({
          ...promotion,
          promoCodeId: input.revisePromoCodeId,
          idempotencyKey,
        });
        return {
          id: saved.id,
          code: saved.code,
          checkout: saved.stripeSyncStatus,
          previousRetired: saved.predecessorRetired,
        };
      }
      const saved = await caller.operator.createPromoCode({
        ...promotion,
        idempotencyKey,
      });
      return {
        id: saved.id,
        code: saved.code,
        checkout: saved.stripeSyncStatus,
      };
    },
    { nothing: "Nothing was saved." },
  );
}

/** Turns a code off: no new redemptions; its history stays. */
export async function deactivatePromoCodeAction(input: {
  readonly promoCodeId: string;
  readonly idempotencyKey?: string;
}): Promise<MarketingResult<{ readonly id: string }>> {
  if (!uuidPattern.test(input.promoCodeId))
    return invalid("Promo code not found.");
  return run("deactivatePromoCode", async () => {
    const result = await (
      await getServerCaller()
    ).operator.deactivatePromoCode({
      promoCodeId: input.promoCodeId,
      idempotencyKey: uuid(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

/** A copy of a code under a new code, with the same rules. */
export async function duplicatePromoCodeAction(input: {
  readonly promoCodeId: string;
  readonly code: string;
  readonly idempotencyKey?: string;
}): Promise<MarketingResult<PromoSaved>> {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,48}$/.test(code))
    return invalid("Use 3 to 48 capital letters, numbers or dashes.");
  if (!uuidPattern.test(input.promoCodeId))
    return invalid("Promo code not found.");
  return run(
    "duplicatePromoCode",
    async () => {
      const saved = await (
        await getServerCaller()
      ).operator.duplicatePromoCode({
        promoCodeId: input.promoCodeId,
        code,
        idempotencyKey: uuid(input.idempotencyKey),
      });
      return {
        id: saved.id,
        code: saved.code,
        checkout: saved.stripeSyncStatus,
      };
    },
    { nothing: "Nothing was saved." },
  );
}
