import { usesDemoData, type AppRouter } from "@duna/api";
import {
  getWebsiteBilling,
  WEBSITE_MONTHLY_CREDITS,
  WEBSITE_MONTHLY_PRICE_MINOR,
  websitePermissions,
} from "@duna/api/website-billing";
import {
  attachmentFolder,
  WEBSITE_CHANGE_CREDITS,
  websiteWorkspaceSetup,
} from "@duna/api/website-workspace";
import { report } from "@duna/observability";
import type { inferRouterOutputs } from "@trpc/server";
import { cache } from "react";
import { getServerCaller, getServerContext } from "@/lib/api";
import { getHqSession } from "../shell/hq-session";

/**
 * Website's reads: the club's bespoke site, the changes asked for on it, its
 * versions, address and plan, from `operator.websiteWorkspace`. Each answers
 * as what it is: the site, "no site yet", "you need access", or a failure
 * with its reference. The service checks every role again on every write.
 */
type Workspace = inferRouterOutputs<AppRouter>["operator"]["websiteWorkspace"];
export type Site = Workspace["sites"]["sites"][number];
export type ChangeSummary = Workspace["changes"]["changes"][number];
export type Change = Workspace["change"];
export type SitePage = Workspace["pages"]["pages"][number];
export type Version = Workspace["versions"]["events"][number];
export type ApprovedDomain = Workspace["approvedDomains"]["domains"][number];
export type Attachment = Change["attachments"][number];

export interface Plan {
  readonly active: boolean;
  readonly ending: boolean;
  /** Duna gives the club this plan. */
  readonly comped: boolean;
  /** A card subscription the owner can manage or end. */
  readonly paysByCard: boolean;
  readonly priceMinor: number;
  readonly currency: string;
  readonly monthlyCredits: number;
  readonly creditsAvailable: number;
  readonly changeCredits: number;
  readonly periodEndsAt?: string;
  readonly checkoutConfigured: boolean;
}

export interface WebsiteFrame {
  readonly demo: boolean;
  readonly site: Site;
  /** The club's time zone, for every date on the screen. */
  readonly timeZone: string;
  /** Where this site's attachments are stored. */
  readonly uploadFolder: string;
  readonly plan: Plan;
  readonly setup: ReturnType<typeof websiteWorkspaceSetup>;
  readonly permissions: { readonly edit: boolean; readonly publish: boolean };
}
export interface WebsiteView extends WebsiteFrame {
  readonly sites: readonly Site[];
  readonly changes: readonly ChangeSummary[];
  readonly pages: readonly SitePage[];
  readonly versions: readonly Version[];
  readonly domains: readonly ApprovedDomain[];
}

type Failed =
  | { readonly state: "empty" }
  | { readonly state: "denied" }
  | { readonly state: "missing" }
  | { readonly state: "error"; readonly reference: string };

export const websiteContext = cache(async () => {
  const session = await getHqSession();
  return {
    session,
    organization: session.organization?.name ?? "your club",
    demo: usesDemoData(),
    permissions: websitePermissions(session.roles),
  };
});

async function frameOf(site: Site): Promise<WebsiteFrame> {
  const [context, { actor }] = await Promise.all([
    websiteContext(),
    getServerContext(),
  ]);
  const billing =
    context.demo || !actor
      ? undefined
      : await getWebsiteBilling(actor, site.siteId);
  return {
    demo: context.demo,
    site,
    timeZone: context.session.organization?.timezone ?? "UTC",
    uploadFolder: attachmentFolder(actor?.organizationId ?? "", site.siteId),
    permissions: context.permissions,
    setup: context.demo
      ? {
          editor: true,
          hosting: true,
          reader: true,
          uploads: true,
          onSite: false,
        }
      : websiteWorkspaceSetup(),
    plan: {
      active: billing?.active ?? context.demo,
      ending: !billing?.comped && (billing?.cancelAtPeriodEnd ?? false),
      comped: billing?.comped ?? false,
      paysByCard: billing?.paysByCard ?? false,
      priceMinor: WEBSITE_MONTHLY_PRICE_MINOR,
      currency: "usd",
      monthlyCredits: WEBSITE_MONTHLY_CREDITS,
      creditsAvailable: billing?.creditsAvailable ?? WEBSITE_MONTHLY_CREDITS,
      changeCredits: WEBSITE_CHANGE_CREDITS,
      periodEndsAt: billing?.periodEndsAt ?? undefined,
      checkoutConfigured: billing?.checkoutConfigured ?? false,
    },
  };
}

function failure(error: unknown): Failed {
  const code = (error as { code?: unknown } | undefined)?.code;
  if (code === "FORBIDDEN" || code === "UNAUTHORIZED")
    return { state: "denied" };
  if (code === "NOT_FOUND") return { state: "missing" };
  return {
    state: "error",
    reference: report(error, { event: "hq.website.load_failed" }),
  };
}

export const loadWebsite = cache(
  async (
    siteId?: string,
  ): Promise<{ readonly state: "ok"; readonly view: WebsiteView } | Failed> => {
    try {
      const api = (await getServerCaller()).operator.websiteWorkspace;
      const { sites } = await api.sites();
      const site = sites.find((entry) => entry.siteId === siteId) ?? sites[0];
      if (!site) return { state: "empty" };
      const of = { siteId: site.siteId };
      const [frame, { changes }, { pages }, { events }, { domains }] =
        await Promise.all([
          frameOf(site),
          api.changes(of),
          api.pages(of),
          api.versions(of),
          api.approvedDomains(of),
        ]);
      return {
        state: "ok",
        view: {
          ...frame,
          sites,
          changes,
          pages: pages.filter((page) => page.status !== "removed"),
          versions: events,
          domains,
        },
      };
    } catch (error) {
      return failure(error);
    }
  },
);

export async function loadChange(changeId: string): Promise<
  | {
      readonly state: "ok";
      readonly frame: WebsiteFrame;
      readonly change: Change;
    }
  | Failed
> {
  try {
    const api = (await getServerCaller()).operator.websiteWorkspace;
    const [change, { sites }] = await Promise.all([
      api.change({ changeId }),
      api.sites(),
    ]);
    const site = sites.find((entry) => entry.siteId === change.siteId);
    if (!site) return { state: "missing" };
    return { state: "ok", change, frame: await frameOf(site) };
  } catch (error) {
    return failure(error);
  }
}
