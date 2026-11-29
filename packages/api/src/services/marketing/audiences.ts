/**
 * Marketing audiences (H-MARKETING): the audience service's answers in the
 * shape HQ Marketing reads, with the payment-rule restriction applied by
 * `audience-service.ts` (a rule on payment facts, and the people it holds,
 * reach only actors who may see club money).
 */
import type { AudienceRuleAst } from "@duna/core";
import { TRPCError } from "@trpc/server";
import {
  archiveAudience,
  AudienceServiceError,
  type AudienceSummary,
  canUseDynamic,
  createAudience,
  getAudienceBuilderWorkspace,
  getAudienceDetail,
  listAudiences,
  previewAudienceRule,
  reviseAudience,
} from "../../audience-service";
import type { ApiActor } from "../../context";
import type {
  MarketingAudience,
  MarketingAudienceDetail,
  MarketingAudiencePreview,
  MarketingAudiences,
} from "../../contracts/marketing";
import { canSeeClubMoney } from "../../money-visibility";

/** Audience service errors as tRPC answers HQ can put into words. */
export async function guardedAudience<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AudienceServiceError) {
      throw new TRPCError({
        code:
          error.code === "NOT_FOUND"
            ? "NOT_FOUND"
            : error.code === "FORBIDDEN"
              ? "FORBIDDEN"
              : error.code === "DATABASE_REQUIRED"
                ? "NOT_IMPLEMENTED"
                : "BAD_REQUEST",
        message: error.message,
      });
    }
    throw error;
  }
}

export function toMarketingAudience(
  audience: AudienceSummary,
): MarketingAudience {
  return {
    id: audience.id,
    name: audience.name,
    mode: audience.mode,
    status: audience.status,
    revision: audience.revision,
    estimatedSize: Math.max(0, audience.estimatedSize),
    projectionStatus: audience.projectionStatus,
    unavailableFactKeys: audience.unavailableFactKeys,
    updatedAt: audience.updatedAt,
    members: audience.restricted ? [] : audience.members,
    ...(!audience.restricted && audience.ruleAst
      ? { ruleAst: audience.ruleAst }
      : {}),
    usesPaymentFacts: audience.usesPaymentFacts,
    restricted: audience.restricted,
  };
}

export async function loadMarketingAudiences(
  actor: ApiActor,
): Promise<MarketingAudiences> {
  const [audiences, builder] = await Promise.all([
    listAudiences(actor),
    getAudienceBuilderWorkspace(actor),
  ]);
  return {
    audiences: audiences.map(toMarketingAudience),
    everyoneCount: builder.candidateCount,
    canUseRules: canUseDynamic(actor),
    canSeePaymentRules: canSeeClubMoney(actor),
  };
}

export async function loadMarketingAudience(
  actor: ApiActor,
  audienceId: string,
): Promise<MarketingAudienceDetail> {
  const detail = await getAudienceDetail(actor, audienceId);
  const { ruleAst: rule, ...summary } = detail;
  void rule; // returned below only when the actor may see it
  return {
    ...toMarketingAudience(summary),
    ...(detail.restricted || !detail.ruleAst
      ? {}
      : { ruleAst: detail.ruleAst }),
    includePersonIds: detail.restricted ? [] : detail.includePersonIds,
    excludePersonIds: detail.restricted ? [] : detail.excludePersonIds,
    history: detail.history,
  };
}

export async function loadMarketingAudiencePeople(actor: ApiActor) {
  const builder = await getAudienceBuilderWorkspace(actor);
  return {
    people: builder.people.map((person) => ({
      id: person.id,
      displayName: person.displayName,
      initials: person.initials,
      ...(person.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
      ...(person.homeMarket ? { homeMarket: person.homeMarket } : {}),
      isMinor: person.isMinor,
      roles: person.roles,
    })),
  };
}

export async function previewMarketingAudience(
  actor: ApiActor,
  input: {
    readonly mode: "static" | "dynamic" | "hybrid";
    readonly ruleAst: AudienceRuleAst;
    readonly includePersonIds: readonly string[];
    readonly excludePersonIds: readonly string[];
  },
): Promise<MarketingAudiencePreview> {
  const preview = await previewAudienceRule(actor, input);
  return {
    candidateCount: preview.candidateCount,
    estimatedSize: Math.max(0, preview.estimatedSize),
    unavailableFactKeys: preview.unavailableFactKeys,
    memberIds: preview.members.map((member) => member.personId),
  };
}

export async function saveMarketingAudience(input: {
  readonly actor: ApiActor;
  readonly audienceId?: string;
  readonly name: string;
  readonly mode: "static" | "dynamic" | "hybrid";
  readonly ruleAst: AudienceRuleAst;
  readonly includePersonIds: readonly string[];
  readonly excludePersonIds: readonly string[];
  readonly now: Date;
}): Promise<MarketingAudience> {
  const saved = input.audienceId
    ? await reviseAudience({
        actor: input.actor,
        audienceId: input.audienceId,
        ruleAst: input.ruleAst,
        includePersonIds: input.includePersonIds,
        excludePersonIds: input.excludePersonIds,
        now: input.now,
      })
    : await createAudience({
        actor: input.actor,
        name: input.name,
        mode: input.mode,
        ruleAst: input.ruleAst,
        includePersonIds: input.includePersonIds,
        excludePersonIds: input.excludePersonIds,
        now: input.now,
      });
  return toMarketingAudience(saved);
}

export async function archiveMarketingAudience(
  actor: ApiActor,
  audienceId: string,
  now: Date,
): Promise<MarketingAudience> {
  return toMarketingAudience(await archiveAudience(actor, audienceId, now));
}
