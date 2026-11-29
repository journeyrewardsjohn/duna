import type {
  MarketingAudienceDetail,
  MarketingAudiences,
  MarketingCampaignDetail,
  MarketingCampaignSummary,
  MarketingChannels,
  MarketingAudiencePerson,
  PromoCodeWorkspace,
} from "@duna/api";
import { log, report } from "@duna/observability";
import { cache } from "react";
import { getServerCaller } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { isNotConfiguredAnswer } from "../money/money-data";
import { procedurePaths } from "../people/people-data";
import { getHqSession, hasScope } from "../shell/hq-session";
import type { ShellSession } from "../shell/session-types";
import {
  capabilitiesFrom,
  type MarketingCapabilities,
} from "./marketing-capabilities";
import { MARKETING_SCOPES, type RuleReference } from "./marketing-model";

/**
 * Marketing's reads (H-MARKETING). Each procedure is read once per request
 * and turned into an honest result a block can render: the data; "you need
 * access"; "not configured yet"; not found; or a failure with its reference.
 * A block never fails the whole page. Promo codes (sales and discounts) are
 * read only for a person who may see club money; the API refuses anyone else
 * too.
 */
export type Loaded<T> =
  | { readonly state: "ok"; readonly data: T }
  | { readonly state: "denied" }
  | { readonly state: "not-configured" }
  | { readonly state: "not-found" }
  | { readonly state: "error"; readonly reference: string };

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

export async function settle<T>(
  read: () => Promise<T>,
  block: string,
): Promise<Loaded<T>> {
  try {
    return { state: "ok", data: await read() };
  } catch (error) {
    if (isPermissionDenied(error)) return { state: "denied" };
    if (isNotConfiguredAnswer(error)) {
      log.info("hq.marketing.block_not_configured", { block });
      return { state: "not-configured" };
    }
    if (codeOf(error) === "NOT_FOUND") return { state: "not-found" };
    const reference = report(error, {
      event: "hq.marketing.block_failed",
      tags: { block },
    });
    return { state: "error", reference };
  }
}

export interface MarketingContext {
  readonly session: ShellSession;
  readonly organization: string;
  readonly scopes: readonly string[];
  readonly canReadCampaigns: boolean;
  readonly canProposeCampaigns: boolean;
  readonly canSendCampaigns: boolean;
  readonly canReadAudiences: boolean;
  readonly canWriteAudiences: boolean;
  readonly canSeeMoney: boolean;
  readonly canWritePromoCodes: boolean;
  readonly capabilities: MarketingCapabilities;
}

export const marketingContext = cache(async (): Promise<MarketingContext> => {
  const session = await getHqSession();
  const can = (scope: string) => hasScope(session, scope);
  return {
    session,
    organization: session.organization?.name ?? "your club",
    scopes: session.scopes,
    canReadCampaigns: can(MARKETING_SCOPES.messagesRead),
    canProposeCampaigns:
      can(MARKETING_SCOPES.messagesPropose) &&
      can(MARKETING_SCOPES.audiencesRead),
    canSendCampaigns: can(MARKETING_SCOPES.messagesWrite),
    canReadAudiences: can(MARKETING_SCOPES.audiencesRead),
    canWriteAudiences: can(MARKETING_SCOPES.audiencesWrite),
    canSeeMoney:
      can(MARKETING_SCOPES.paymentsRead) || can(MARKETING_SCOPES.paymentsWrite),
    canWritePromoCodes: can(MARKETING_SCOPES.paymentsWrite),
    capabilities: capabilitiesFrom(procedurePaths()),
  };
});

export const loadAudiences = cache(
  async (): Promise<Loaded<MarketingAudiences>> => {
    const { capabilities } = await marketingContext();
    if (!capabilities.audiences) return { state: "not-configured" };
    return settle(
      async () => (await getServerCaller()).operator.marketing.audiences(),
      "audiences",
    );
  },
);

export const loadAudience = cache(
  async (audienceId: string): Promise<Loaded<MarketingAudienceDetail>> => {
    const { capabilities } = await marketingContext();
    if (!capabilities.audiences) return { state: "not-configured" };
    if (!/^[0-9a-f-]{36}$/i.test(audienceId)) return { state: "not-found" };
    return settle(
      async () =>
        (await getServerCaller()).operator.marketing.audience({ audienceId }),
      "audience",
    );
  },
);

export const loadAudiencePeople = cache(
  async (): Promise<Loaded<readonly MarketingAudiencePerson[]>> => {
    const { capabilities } = await marketingContext();
    if (!capabilities.audiences) return { state: "not-configured" };
    return settle(
      async () =>
        (await (await getServerCaller()).operator.marketing.audiencePeople())
          .people,
      "audience-people",
    );
  },
);

export const loadCampaigns = cache(
  async (): Promise<Loaded<readonly MarketingCampaignSummary[]>> => {
    const { capabilities } = await marketingContext();
    if (!capabilities.campaigns) return { state: "not-configured" };
    return settle(
      async () =>
        (await (await getServerCaller()).operator.marketing.campaigns())
          .campaigns,
      "campaigns",
    );
  },
);

export const loadCampaign = cache(
  async (campaignId: string): Promise<Loaded<MarketingCampaignDetail>> => {
    const { capabilities } = await marketingContext();
    if (!capabilities.campaigns) return { state: "not-configured" };
    if (!/^[0-9a-f-]{36}$/i.test(campaignId)) return { state: "not-found" };
    return settle(
      async () =>
        (await getServerCaller()).operator.marketing.campaign({ campaignId }),
      "campaign",
    );
  },
);

export const loadChannels = cache(
  async (): Promise<Loaded<MarketingChannels["channels"]>> => {
    const { capabilities } = await marketingContext();
    if (!capabilities.channels) return { state: "not-configured" };
    return settle(
      async () =>
        (await (await getServerCaller()).operator.marketing.channels())
          .channels,
      "channels",
    );
  },
);

/** Events and offerings a "registered for" rule can name (empty if unreadable). */
export const loadAudienceReferences = cache(
  async (): Promise<readonly RuleReference[]> => {
    const loaded = await settle(
      async () => (await getServerCaller()).operator.workspace(),
      "audience-references",
    );
    if (loaded.state !== "ok") return [];
    const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });
    return [
      ...loaded.data.sessions.map((session) => ({
        id: session.id,
        title: session.title,
        kind: "event" as const,
        detail: day.format(new Date(session.startsAt)),
      })),
      ...loaded.data.catalog.map((item) => ({
        id: item.id,
        title: item.title,
        kind: "product" as const,
        detail: item.type.replaceAll("-", " "),
      })),
    ];
  },
);

/** Journey drafts saved on the old Marketing page (read-only). */
export interface JourneyDraft {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly status: string;
}

export const loadJourneyDrafts = cache(
  async (): Promise<Loaded<readonly JourneyDraft[]>> =>
    settle(async () => {
      const workspace = await (await getServerCaller()).operator.workspace();
      return workspace.marketingFlows.map((flow) => ({
        id: flow.id,
        name: flow.name,
        ...(flow.description ? { description: flow.description } : {}),
        status: flow.status,
      }));
    }, "journeys"),
);

/**
 * The club's promo codes with their sales and discounts: only for a person
 * who may see club money. Everyone else is refused before the API is asked.
 */
export const loadPromoCodes = cache(
  async (): Promise<Loaded<PromoCodeWorkspace>> => {
    const context = await marketingContext();
    if (!context.canSeeMoney) {
      log.info("hq.marketing.promo_codes_refused", { reason: "missing-scope" });
      return { state: "denied" };
    }
    if (!context.capabilities.promoCodes) return { state: "not-configured" };
    return settle(
      async () => (await getServerCaller()).operator.promoCodeWorkspace(),
      "promo-codes",
    );
  },
);
