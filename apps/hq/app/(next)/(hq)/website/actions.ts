"use server";

import { notSetUpMessage } from "@/lib/setup-message";
import { hasDunaAiGatewayCredential } from "@duna/api";
import {
  cancelWebsiteSubscription,
  openWebsiteBillingPortal,
  startWebsiteCheckout,
} from "@duna/api/website-billing";
import { validateWebsiteDocument } from "@duna/api/website-document";
import {
  connectWebsiteDomain,
  publishWebsiteRevision,
  websiteHostingReadiness,
} from "@duna/api/website-provisioning";
import {
  createClubWebsite,
  discardWebsiteChanges,
  getClubWebsite,
  processWebsiteRevision,
  requestWebsiteRevision,
  saveWebsiteEdit,
  updateWebsiteBrief,
  websitePublishPages,
} from "@duna/api/website-service";
import { hqHref } from "@duna/core/hq-routes";
import { log, report } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getServerContext } from "@/lib/api";
import type { WebsiteCapability } from "@/components/website/website-capabilities";
import { websiteContext } from "@/components/website/website-data";
import {
  DEMO_WEBSITE_SITE_ID,
  demoBaseDocument,
  demoEditsBetween,
  demoProposal,
  demoVersions,
  readDemoWebsite,
  writeDemoWebsite,
} from "@/components/website/website-demo";
import {
  applyEdit,
  checkFields,
  editSummary,
  sectionRefFrom,
  starterDocument,
  type SectionFields,
  type TopFields,
  type WebsiteDocument,
} from "@/components/website/website-model";
import type { WebsiteActionResult } from "@/components/website/website-result";

/**
 * Website's writes (H-WEBSITE). Every one checks, on the server, that the
 * person may do it (the role table via `websitePermissions`; the service
 * asserts it again) and that its procedure is served. Edits and Duna's
 * proposals are saved unpublished; only `publishAction`, with the person's
 * confirmation, publishes. Logs carry the action and an outcome code, never
 * the site's words, a domain or a person.
 */

type Fail = Extract<WebsiteActionResult<never>, { ok: false }>;

/** Service messages written for people; anything else becomes a generic line. */
const PUBLIC_MESSAGES = new Set([
  "Website hosting connection could not be verified. Contact Duna before starting your subscription.",
  "Website publishing could not finish. Check publishing status to resume safely.",
  "Website hosting is not connected yet. Contact Duna to finish hosting setup.",
  "Activate your website subscription before publishing.",
  "Activate your website subscription before connecting a domain.",
  "Website publishing is already in progress. Check its status shortly.",
  "Publish your website before connecting its domain.",
  "The website is built but its live health check has not passed yet. Check again shortly.",
  "Use a public HTTPS website address.",
  "Enter a domain you own, such as club.example.com, without a URL or path.",
  "Website not found in this club.",
  "Website was not found in this club.",
  "This club already has three websites. Open an existing site to continue editing.",
  "Wait for the current edit to finish before changing website references.",
  "Website generation is temporarily unavailable. Your saved site is unchanged.",
  "Please wait before starting another website edit.",
  "An edit is already in progress. Review it before starting another.",
  "Free preview attempts refresh after 24 hours. Your saved website is unchanged.",
  "Website import is unavailable. Remove reference URLs or try again later.",
  "Choose a completed preview to publish.",
  "This website already has a subscription. Open billing management.",
  "Website billing is not active yet.",
  "An active website subscription is required for AI edits.",
  "Not enough website AI credits. Your published website stays online.",
  "Duna is still making a change. Wait for it to finish before editing.",
  "Duna is still making a change. Wait for it to finish before discarding.",
  "That change is no longer waiting to be published.",
]);

async function reference(): Promise<string | undefined> {
  return (await getServerContext()).requestId;
}

async function refuse(
  action: string,
  code: Fail["code"],
  message: string,
): Promise<Fail> {
  log.info("hq.website.action_refused", { action, code });
  return { ok: false, code, message, reference: await reference() };
}

function failed(action: string, error: unknown): Fail {
  const message = error instanceof Error ? error.message : "";
  if (/authorized club owner/i.test(message))
    return {
      ok: false,
      code: "denied",
      message:
        "Your role can't do this on the club's website. Nothing changed.",
    };
  if (PUBLIC_MESSAGES.has(message))
    return { ok: false, code: "conflict", message };
  if (error && typeof error === "object" && "issues" in error)
    return {
      ok: false,
      code: "invalid",
      message: "Check the details and try again. Nothing changed.",
    };
  const logged = report(error, { event: `hq.website.${action}_failed` });
  return {
    ok: false,
    code: "failed",
    message: "Duna couldn't finish that. Nothing was published. Try again.",
    reference: logged,
  };
}

/** The role and switch every write checks first. */
async function gate(
  action: string,
  capability: WebsiteCapability,
  role: "edit" | "publish",
): Promise<Fail | undefined> {
  const context = await websiteContext();
  if (!context.permissions[role])
    return refuse(
      action,
      "denied",
      role === "publish"
        ? "Only a club owner can do this. Your changes are saved for them to review."
        : "You need access to the club's website to do this. Nothing changed.",
    );
  if (!context.capabilities[capability]) {
    log.info("hq.website.action_needs_api", { action });
    return refuse(
      action,
      "not-configured",
      "This part of Website isn't switched on yet. Nothing changed.",
    );
  }
  return undefined;
}

async function actor() {
  const { actor } = await getServerContext();
  if (!actor) throw new Error("An authorized club owner is required.");
  return actor;
}

const done = () => revalidatePath(hqHref("website"));

/** The newest built version: what an edit builds on and what Publish publishes. */
async function currentVersion(
  siteId: string,
): Promise<{ id: string; document: WebsiteDocument } | undefined> {
  const context = await websiteContext();
  if (context.demo) {
    const state = await readDemoWebsite();
    const versions = demoVersions(
      state,
      demoBaseDocument(context.organization),
    );
    const id = [...versions.keys()].at(-1)!;
    return { id, document: versions.get(id)! };
  }
  const { revisions } = await getClubWebsite(await actor(), siteId);
  for (const revision of revisions) {
    if (!["draft", "published", "deploying"].includes(revision.status))
      continue;
    return {
      id: revision.id,
      document: validateWebsiteDocument(revision.document),
    };
  }
  return undefined;
}

/** Saves a person's edit to one section as an unpublished version. */
export async function saveSectionAction(
  input: {
    readonly siteId: string;
    readonly section: string;
    readonly baseVersionId: string;
    readonly fields: Partial<TopFields & SectionFields>;
  },
  idempotencyKey: string,
): Promise<WebsiteActionResult<{ readonly versionId: string }>> {
  const blocked = await gate("edit", "edit", "edit");
  if (blocked) return blocked;
  const ref = sectionRefFrom(input.section);
  const problems = checkFields(input.fields);
  if (!ref || Object.keys(problems).length)
    return refuse(
      "edit",
      "invalid",
      Object.values(problems)[0] ??
        "That section doesn't exist. Nothing changed.",
    );
  try {
    const current = await currentVersion(input.siteId);
    if (!current)
      return refuse("edit", "invalid", "There's no page to edit yet.");
    if (current.id !== input.baseVersionId)
      return refuse(
        "edit",
        "conflict",
        "The site changed since you opened this section. Reload to see the newest version; nothing was saved.",
      );
    const next = applyEdit(current.document, ref, input.fields);
    const summary = editSummary(current.document, next);
    if (summary === "No change")
      return refuse("edit", "invalid", "Nothing changed in this section.");
    const context = await websiteContext();
    if (context.demo) {
      const state = await readDemoWebsite();
      const id = crypto.randomUUID();
      const saved = await writeDemoWebsite({
        ...state,
        changes: [
          ...state.changes,
          {
            id,
            origin: "hand",
            request: summary,
            summary,
            at: Date.now(),
            edits: demoEditsBetween(current.document, next),
          },
        ],
      });
      if (!saved)
        return refuse(
          "edit",
          "invalid",
          "The demo club keeps only short edits. Shorten the text and save again.",
        );
      log.info("hq.website.edited", { demo: true });
      done();
      return { ok: true, data: { versionId: id } };
    }
    const revision = await saveWebsiteEdit(await actor(), {
      siteId: input.siteId,
      document: next,
      summary,
      operationId: idempotencyKey,
    });
    log.info("hq.website.edited", { demo: false });
    done();
    return { ok: true, data: { versionId: revision.id } };
  } catch (error) {
    return failed("edit", error);
  }
}

/** Asks Duna for a change in words. It proposes an unpublished version; it never publishes. */
export async function askAction(
  input: { readonly siteId: string; readonly request: string },
  idempotencyKey: string,
): Promise<
  WebsiteActionResult<
    | { readonly state: "proposed"; readonly summary: string }
    | { readonly state: "working" }
  >
> {
  const blocked = await gate("ask", "ask", "edit");
  if (blocked) return blocked;
  const request = input.request.trim();
  if (request.length < 5 || request.length > 6000)
    return refuse(
      "ask",
      "invalid",
      "Say what to change in a sentence, like “Change the headline to: Winter leagues start 6 January”.",
    );
  try {
    const context = await websiteContext();
    if (context.demo) {
      const current = await currentVersion(input.siteId);
      const proposal = current && demoProposal(request, current.document);
      if (!proposal)
        return refuse(
          "ask",
          "invalid",
          "The demo club understands requests like “Change the headline to: …”, “Change the introduction to: …” or “Change the button to: …”. On your club, Duna reads any request.",
        );
      const state = await readDemoWebsite();
      const saved = await writeDemoWebsite({
        ...state,
        changes: [
          ...state.changes,
          {
            id: crypto.randomUUID(),
            origin: "duna",
            request,
            summary: proposal.summary,
            at: Date.now(),
            edits: proposal.edits,
          },
        ],
      });
      if (!saved)
        return refuse(
          "ask",
          "invalid",
          "The demo club keeps only short requests.",
        );
      log.info("hq.website.proposed", { demo: true });
      done();
      return {
        ok: true,
        data: { state: "proposed", summary: proposal.summary },
      };
    }
    if (!hasDunaAiGatewayCredential())
      return refuse(
        "ask",
        "not-configured",
        await notSetUpMessage({
          feature: "Asking Duna for changes",
          needs: "Duna's AI service",
          nothing: "You can still edit each section yourself.",
        }),
      );
    const revision = await requestWebsiteRevision(await actor(), {
      siteId: input.siteId,
      prompt: request,
      operationId: idempotencyKey,
    });
    after(() => processWebsiteRevision(revision.id));
    log.info("hq.website.proposed", { demo: false });
    done();
    return { ok: true, data: { state: "working" } };
  } catch (error) {
    return failed("ask", error);
  }
}

/** Throws unpublished changes away: all of them, or one and everything after it. */
export async function discardAction(input: {
  readonly siteId: string;
  readonly fromVersionId?: string;
}): Promise<WebsiteActionResult<{ readonly discarded: number }>> {
  const blocked = await gate("discard", "discard", "edit");
  if (blocked) return blocked;
  try {
    const context = await websiteContext();
    if (context.demo) {
      const state = await readDemoWebsite();
      const kept = state.changes.filter((change) => !change.discarded);
      const liveIndex = kept.findIndex((change) => change.id === state.liveId);
      const unpublished = kept.slice(liveIndex + 1);
      const fromIndex = input.fromVersionId
        ? unpublished.findIndex((change) => change.id === input.fromVersionId)
        : 0;
      if (fromIndex < 0)
        return refuse(
          "discard",
          "conflict",
          "That change is no longer waiting to be published.",
        );
      const gone = new Set(
        unpublished.slice(fromIndex).map((change) => change.id),
      );
      await writeDemoWebsite({
        ...state,
        changes: state.changes.map((change) =>
          gone.has(change.id)
            ? { ...change, discarded: true as const }
            : change,
        ),
      });
      log.info("hq.website.discarded", { count: gone.size });
      done();
      return { ok: true, data: { discarded: gone.size } };
    }
    const result = await discardWebsiteChanges(await actor(), input);
    log.info("hq.website.discarded", { count: result.discarded });
    done();
    return { ok: true, data: result };
  } catch (error) {
    return failed("discard", error);
  }
}

/**
 * Publishes a version (the newest, or an earlier one made live again).
 * Refused unless the person confirmed in the dialog that restated what
 * changes, and only for an owner.
 */
export async function publishAction(input: {
  readonly siteId: string;
  readonly versionId: string;
  readonly confirmed: boolean;
}): Promise<WebsiteActionResult<{ readonly published: string }>> {
  const blocked = await gate("publish", "publish", "publish");
  if (blocked) return blocked;
  if (input.confirmed !== true)
    return refuse(
      "publish",
      "unconfirmed",
      "Publishing needs you to confirm what changes. Nothing was published.",
    );
  try {
    const context = await websiteContext();
    if (context.demo) {
      const state = await readDemoWebsite();
      const versions = demoVersions(
        state,
        demoBaseDocument(context.organization),
      );
      if (!versions.has(input.versionId))
        return refuse(
          "publish",
          "conflict",
          "That version no longer exists. Nothing was published.",
        );
      await writeDemoWebsite({
        ...state,
        liveId: input.versionId,
        publishedAt: Date.now(),
      });
      log.info("hq.website.published", { demo: true });
      done();
      return { ok: true, data: { published: input.versionId } };
    }
    if (!websiteHostingReadiness().configured)
      return refuse(
        "publish",
        "not-configured",
        await notSetUpMessage({
          feature: "Publishing",
          needs: "Duna Hosting",
          nothing: "Your changes stay saved.",
        }),
      );
    const who = await actor();
    await publishWebsiteRevision(
      who,
      input.siteId,
      input.versionId,
      await websitePublishPages(who, input.siteId, input.versionId),
    );
    log.info("hq.website.published", { demo: false });
    done();
    return { ok: true, data: { published: input.versionId } };
  } catch (error) {
    return failed("publish", error);
  }
}

export interface DomainResult {
  readonly domain: string;
  readonly ready: boolean;
  readonly verified: boolean;
  readonly instructions: string;
  readonly records: readonly {
    readonly type: string;
    readonly name: string;
    readonly value: string;
  }[];
}

/** Connects a domain the club owns (an owner, a published site, an active plan). */
export async function domainAction(input: {
  readonly siteId: string;
  readonly domain: string;
}): Promise<WebsiteActionResult<DomainResult>> {
  const blocked = await gate("domain", "domain", "publish");
  if (blocked) return blocked;
  const context = await websiteContext();
  if (context.demo)
    return refuse(
      "domain",
      "not-configured",
      "The demo club can't connect a domain: it needs a site published on Duna Hosting and an active website plan.",
    );
  try {
    const result = await connectWebsiteDomain(
      await actor(),
      input.siteId,
      input.domain,
    );
    log.info("hq.website.domain_checked", { ready: result.ready });
    done();
    return {
      ok: true,
      data: {
        domain: result.domain,
        ready: result.ready,
        verified: result.verified,
        instructions: result.instructions,
        records: [
          ...result.dnsRecords,
          ...result.verification.map((record) => ({
            type: record.type,
            name: record.domain,
            value: record.value,
          })),
        ],
      },
    };
  } catch (error) {
    return failed("domain", error);
  }
}

const returnUrl = (siteId: string, outcome?: string) => {
  const url = new URL(
    hqHref("website"),
    process.env.NEXT_PUBLIC_HQ_URL || "https://hq.duna.coach",
  );
  url.searchParams.set("site", siteId);
  if (outcome) url.searchParams.set("plan", outcome);
  return url.toString();
};

/** Opens the website plan's checkout (an owner; the payment page is billing's). */
export async function checkoutAction(
  input: { readonly siteId: string },
  idempotencyKey: string,
): Promise<WebsiteActionResult<{ readonly url: string }>> {
  const blocked = await gate("checkout", "plan", "publish");
  if (blocked) return blocked;
  const context = await websiteContext();
  if (context.demo || !websiteHostingReadiness().configured)
    return refuse(
      "checkout",
      "not-configured",
      context.demo
        ? "The demo club can't buy a website plan."
        : await notSetUpMessage({
            feature: "The website plan",
            needs: "Duna Hosting",
            nothing: "Nothing was charged.",
          }),
    );
  try {
    const session = await startWebsiteCheckout({
      actor: await actor(),
      siteId: input.siteId,
      successUrl: returnUrl(input.siteId, "started"),
      cancelUrl: returnUrl(input.siteId, "cancelled"),
      idempotencyKey,
    });
    if (!session.url) throw new Error("Checkout returned no address.");
    log.info("hq.website.checkout_opened", {});
    return { ok: true, data: { url: session.url } };
  } catch (error) {
    return failed("checkout", error);
  }
}

/** Opens billing management for the website plan (an owner). */
export async function billingAction(input: {
  readonly siteId: string;
}): Promise<WebsiteActionResult<{ readonly url: string }>> {
  const blocked = await gate("billing", "plan", "publish");
  if (blocked) return blocked;
  if ((await websiteContext()).demo)
    return refuse(
      "billing",
      "not-configured",
      "The demo club has no website plan.",
    );
  try {
    const portal = await openWebsiteBillingPortal({
      actor: await actor(),
      siteId: input.siteId,
      returnUrl: returnUrl(input.siteId),
    });
    return { ok: true, data: { url: portal.url } };
  } catch (error) {
    return failed("billing", error);
  }
}

/** Ends the website plan at the end of the paid period (an owner, confirmed). */
export async function cancelPlanAction(input: {
  readonly siteId: string;
  readonly confirmed: boolean;
}): Promise<WebsiteActionResult<{ readonly ending: true }>> {
  const blocked = await gate("cancel_plan", "plan", "publish");
  if (blocked) return blocked;
  if (input.confirmed !== true)
    return refuse(
      "cancel_plan",
      "unconfirmed",
      "Ending the plan needs you to confirm. Nothing changed.",
    );
  if ((await websiteContext()).demo)
    return refuse(
      "cancel_plan",
      "not-configured",
      "The demo club has no website plan.",
    );
  try {
    await cancelWebsiteSubscription({
      actor: await actor(),
      siteId: input.siteId,
    });
    log.info("hq.website.plan_ending", {});
    done();
    return { ok: true, data: { ending: true } };
  } catch (error) {
    return failed("cancel_plan", error);
  }
}

/**
 * Starts the club's website. With Duna's AI, Duna builds the first version
 * from the brief (unpublished); without it, the club starts from a page of
 * placeholders it edits by hand.
 */
export async function createSiteAction(
  input: { readonly name: string; readonly brief: string },
  idempotencyKey: string,
): Promise<
  WebsiteActionResult<{ readonly siteId: string; readonly building: boolean }>
> {
  const blocked = await gate("create", "create", "edit");
  if (blocked) return blocked;
  const context = await websiteContext();
  if (context.demo)
    return {
      ok: true,
      data: { siteId: DEMO_WEBSITE_SITE_ID, building: false },
    };
  const name = input.name.trim();
  const brief = input.brief.trim();
  if (name.length < 2 || name.length > 100)
    return refuse(
      "create",
      "invalid",
      "Give the site a name of 2 to 100 characters.",
    );
  if (brief.length < 10 || brief.length > 6000)
    return refuse(
      "create",
      "invalid",
      "Say in a sentence or two what the site should lead with (10 characters or more).",
    );
  try {
    const who = await actor();
    const site = await createClubWebsite(who, { name, brief });
    const building = hasDunaAiGatewayCredential();
    if (building) {
      const revision = await requestWebsiteRevision(who, {
        siteId: site.id,
        prompt: brief,
        operationId: idempotencyKey,
      });
      after(() => processWebsiteRevision(revision.id));
    } else {
      await saveWebsiteEdit(who, {
        siteId: site.id,
        document: starterDocument(name),
        summary: "First page, ready to edit",
        operationId: idempotencyKey,
      });
    }
    log.info("hq.website.created", { building });
    done();
    return { ok: true, data: { siteId: site.id, building } };
  } catch (error) {
    return failed("create", error);
  }
}

/** The direction Duna follows for every change, and reference websites. */
export async function referencesAction(input: {
  readonly siteId: string;
  readonly brief: string;
  readonly sourceUrl: string;
  readonly inspirationUrls: readonly string[];
}): Promise<WebsiteActionResult<{ readonly saved: true }>> {
  const blocked = await gate("references", "references", "edit");
  if (blocked) return blocked;
  if ((await websiteContext()).demo)
    return refuse(
      "references",
      "not-configured",
      "The demo club keeps its direction. On your club, Duna follows it for every change.",
    );
  try {
    await updateWebsiteBrief(await actor(), {
      siteId: input.siteId,
      brief: input.brief,
      sourceUrl: input.sourceUrl.trim() || undefined,
      inspirationUrls: input.inspirationUrls
        .map((url) => url.trim())
        .filter(Boolean),
    });
    log.info("hq.website.references_saved", {});
    done();
    return { ok: true, data: { saved: true } };
  } catch (error) {
    return failed("references", error);
  }
}
