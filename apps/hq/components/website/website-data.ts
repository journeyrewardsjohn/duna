import { hasDunaAiGatewayCredential } from "@duna/api";
import * as websiteBilling from "@duna/api/website-billing";
import { validateWebsiteDocument } from "@duna/api/website-document";
import * as websiteProvisioning from "@duna/api/website-provisioning";
import * as websiteService from "@duna/api/website-service";
import { log, report } from "@duna/observability";
import { cache } from "react";
import { getServerContext } from "@/lib/api";
import { getHqSession } from "../shell/hq-session";
import type { ShellSession } from "../shell/session-types";
import {
  capabilitiesFrom,
  procedureNames,
  type WebsiteCapabilities,
} from "./website-capabilities";
import {
  DEMO_WEBSITE_SITE_ID,
  demoBaseDocument,
  demoChanges,
  demoContext,
  demoVersions,
  isDemoWebsite,
  readDemoWebsite,
} from "./website-demo";
import type { WebsiteDocument } from "./website-model";
import type { ChangeStatus, WebsiteChange, WebsiteView } from "./website-view";

/**
 * Website's reads (H-WEBSITE): the club's site, its live and working
 * versions, its changes, address and plan, turned into an honest result:
 * the site; "no site yet"; "you need access"; "not set up" (the service is
 * not served); or a failure with its reference. Role rules come from the
 * service (`websitePermissions`), which also enforces them on every write.
 * Logs carry ids and counts, never a site's words.
 */

const WORKING = new Set(["preparing", "queued", "generating", "generated"]);
const BUILT = new Set(["draft", "published", "deploying"]);
/** Documents handed to the screen (the newest versions). */
const DOCUMENTS = 12;

export interface PlanTable {
  readonly priceMinor: number;
  readonly currency: string;
  readonly monthlyCredits: number;
  readonly editCredits: number;
}

/** The website plan from the plan table in code; never typed into copy. */
export const websitePlanTable: PlanTable = {
  priceMinor: websiteBilling.WEBSITE_MONTHLY_PRICE_MINOR,
  currency: "usd",
  monthlyCredits: websiteBilling.WEBSITE_MONTHLY_CREDITS,
  editCredits: websiteService.WEBSITE_EDIT_CREDITS,
};

export type WebsiteLoaded =
  | { readonly state: "ok"; readonly view: WebsiteView }
  | {
      readonly state: "empty";
      readonly generation: boolean;
      readonly plan: PlanTable;
    }
  | { readonly state: "denied" }
  | { readonly state: "not-configured" }
  | { readonly state: "error"; readonly reference: string };

export interface WebsiteContext {
  readonly session: ShellSession;
  readonly organization: string;
  readonly demo: boolean;
  readonly permissions: { readonly edit: boolean; readonly publish: boolean };
  readonly capabilities: WebsiteCapabilities;
}

/** The website procedures served right now. */
export function websiteProcedureNames(): string[] {
  return procedureNames({
    "website-service": websiteService,
    "website-provisioning": websiteProvisioning,
    "website-billing": websiteBilling,
  });
}

export const websiteContext = cache(async (): Promise<WebsiteContext> => {
  const session = await getHqSession();
  return {
    session,
    organization: session.organization?.name ?? "your club",
    demo: isDemoWebsite(),
    permissions: websiteBilling.websitePermissions(session.roles),
    capabilities: capabilitiesFrom(websiteProcedureNames()),
  };
});

function parsed(value: unknown): WebsiteDocument | undefined {
  try {
    return validateWebsiteDocument(value);
  } catch {
    return undefined;
  }
}

/** The demo club's site (website-demo.ts). */
async function loadDemo(context: WebsiteContext): Promise<WebsiteView> {
  const club = context.organization;
  const state = await readDemoWebsite();
  const base = demoBaseDocument(club);
  const versions = demoVersions(state, base);
  const changes = demoChanges(state, base);
  const draftRow = changes.find((change) => change.document);
  return {
    demo: true,
    organization: club,
    sites: [{ id: DEMO_WEBSITE_SITE_ID, name: club }],
    site: {
      id: DEMO_WEBSITE_SITE_ID,
      name: club,
      brief: "[What the site should lead with, in a sentence or two.]",
      inspirationUrls: [],
      publishing: false,
      needsAttention: false,
      hosted: false,
    },
    context: demoContext(club),
    live: {
      id: state.liveId,
      document: versions.get(state.liveId) ?? base,
    },
    draft: draftRow?.document
      ? { id: draftRow.id, document: draftRow.document }
      : undefined,
    changes,
    plan: {
      active: false,
      ending: false,
      status: "inactive",
      priceMinor: websitePlanTable.priceMinor,
      currency: websitePlanTable.currency,
      monthlyCredits: websitePlanTable.monthlyCredits,
      creditsAvailable: 0,
      editCredits: websitePlanTable.editCredits,
      checkoutConfigured: false,
    },
    setup: { generation: true, hosting: true },
    permissions: context.permissions,
    capabilities: context.capabilities,
    canCreateAnother: false,
  };
}

type Revision = Awaited<
  ReturnType<typeof websiteService.getClubWebsite>
>["revisions"][number];

function statusOf(
  revision: Revision,
  site: {
    publishedRevisionId: string | null;
    publishingRevisionId: string | null;
  },
  liveCreatedAt: number | undefined,
): ChangeStatus {
  if (WORKING.has(revision.status)) return "working";
  if (revision.status === "discarded") return "discarded";
  if (
    revision.status === "deploying" ||
    revision.id === site.publishingRevisionId
  )
    return revision.id === site.publishedRevisionId ? "live" : "publishing";
  if (revision.id === site.publishedRevisionId) return "live";
  if (revision.status === "failed")
    return parsed(revision.document) ? "earlier" : "failed";
  if (
    revision.status === "draft" &&
    (liveCreatedAt === undefined ||
      revision.createdAt.getTime() > liveCreatedAt)
  )
    return "unpublished";
  return "earlier";
}

async function loadReal(
  context: WebsiteContext,
  siteId: string | undefined,
): Promise<WebsiteLoaded> {
  const { actor } = await getServerContext();
  if (!actor) return { state: "denied" };
  const sites = await websiteService.listClubWebsites(actor);
  if (!sites.length) {
    return {
      state: "empty",
      generation: hasDunaAiGatewayCredential(),
      plan: websitePlanTable,
    };
  }
  const chosen = sites.find((site) => site.id === siteId) ?? sites[0]!;
  let status:
    | Awaited<ReturnType<typeof websiteProvisioning.readPublishStatus>>
    | undefined;
  if (chosen.publishedRevisionId || chosen.provisioningStatus === "deploying")
    status = await websiteProvisioning
      .readPublishStatus(actor, chosen.id)
      .catch((error: unknown) => {
        report(error, { event: "hq.website.publish_status_failed" });
        return undefined;
      });
  const detail = await websiteService.getClubWebsite(actor, chosen.id);
  const { site, revisions, billing } = detail;
  const liveRevision = revisions.find((r) => r.id === site.publishedRevisionId);
  const liveCreatedAt = liveRevision?.createdAt.getTime();
  let documents = 0;
  const changes: WebsiteChange[] = revisions.map((revision) => {
    const document =
      BUILT.has(revision.status) || revision.status === "failed"
        ? documents < DOCUMENTS || revision.id === site.publishedRevisionId
          ? parsed(revision.document)
          : undefined
        : undefined;
    if (document) documents += 1;
    const raw = revision.document as {
      origin?: string;
      changeSummary?: string;
    };
    return {
      id: revision.id,
      request: revision.brief,
      summary:
        typeof raw?.changeSummary === "string" ? raw.changeSummary : undefined,
      origin: raw?.origin === "hand" ? "hand" : "duna",
      status: statusOf(revision, site, liveCreatedAt),
      createdAt: revision.createdAt.toISOString(),
      error: revision.error ?? undefined,
      document,
    };
  });
  const draftRow = changes.find(
    (change) =>
      change.document &&
      change.status !== "discarded" &&
      change.status !== "failed",
  );
  const liveDocument = liveRevision ? parsed(liveRevision.document) : undefined;
  const snapshotSource = revisions.find((r) => BUILT.has(r.status));
  const snapshot = (snapshotSource?.document ?? {}) as {
    publicContext?: WebsiteView["context"];
  };
  const working = changes.find((change) => change.status === "working");
  const hosting = websiteProvisioning.websiteHostingReadiness().configured;
  return {
    state: "ok",
    view: {
      demo: false,
      organization: context.organization,
      sites: sites.map((entry) => ({ id: entry.id, name: entry.name })),
      site: {
        id: site.id,
        name: site.name,
        brief: site.brief,
        sourceUrl: site.sourceUrl ?? undefined,
        inspirationUrls: site.inspirationUrls ?? [],
        domain: site.domain ?? undefined,
        liveUrl:
          status?.url &&
          /^https:\/\//.test(status.url) &&
          site.publishedRevisionId
            ? status.url
            : undefined,
        publishing: site.provisioningStatus === "deploying",
        needsAttention: site.provisioningStatus === "needs-attention",
        hosted: Boolean(site.vercelProjectId),
      },
      context:
        snapshot.publicContext ??
        (await websiteService.websitePublicContext(actor, site.id)),
      live:
        liveRevision && liveDocument
          ? { id: liveRevision.id, document: liveDocument }
          : undefined,
      draft: draftRow?.document
        ? { id: draftRow.id, document: draftRow.document }
        : undefined,
      changes,
      working: working
        ? { id: working.id, request: working.request }
        : undefined,
      plan: {
        active: billing.active,
        ending: billing.cancelAtPeriodEnd,
        status: billing.status,
        priceMinor: billing.monthlyPriceMinor,
        currency: billing.currency,
        monthlyCredits: billing.monthlyCredits,
        creditsAvailable: billing.creditsAvailable,
        editCredits: detail.editCredits,
        periodEndsAt: billing.periodEndsAt ?? undefined,
        checkoutConfigured: billing.checkoutConfigured,
      },
      setup: { generation: detail.generationAvailable, hosting },
      permissions: context.permissions,
      capabilities: context.capabilities,
      canCreateAnother: sites.length < 3,
    },
  };
}

export const loadWebsite = cache(
  async (siteId?: string): Promise<WebsiteLoaded> => {
    const context = await websiteContext();
    if (!context.permissions.edit) return { state: "denied" };
    if (!context.capabilities.view) {
      log.info("hq.website.not_configured", {});
      return { state: "not-configured" };
    }
    if (context.demo) return { state: "ok", view: await loadDemo(context) };
    try {
      return await loadReal(context, siteId);
    } catch (error) {
      if (
        error instanceof Error &&
        /authorized club owner/i.test(error.message)
      )
        return { state: "denied" };
      const reference = report(error, { event: "hq.website.load_failed" });
      return { state: "error", reference };
    }
  },
);
