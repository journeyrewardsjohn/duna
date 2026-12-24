"use server";

import {
  cancelWebsiteSubscription,
  openWebsiteBillingPortal,
  startWebsiteCheckout,
} from "@duna/api/website-billing";
import {
  runWebsiteWork,
  websiteWorkspaceSetup,
} from "@duna/api/website-workspace";
import { websiteWorkspaceDemoIds } from "@duna/core/demo/website-workspace";
import { hqHref } from "@duna/core/hq-routes";
import { log, report } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { websiteContext } from "@/components/website/website-data";
import type { WebsiteActionResult } from "@/components/website/website-result";
import { getServerCaller, getServerContext } from "@/lib/api";
import { notSetUpMessage } from "@/lib/setup-message";

/**
 * Website's writes, through `operator.websiteWorkspace`, which holds the
 * rules. Asking, replying and sending files only ever make a preview; going
 * live and going back need an owner and `confirmed`, set by the dialog that
 * said what changes. Work starts right after the answer and the minute cron
 * carries it on. Logs carry the action and an outcome, never a site's words.
 */
type Fail = Extract<WebsiteActionResult<never>, { ok: false }>;

async function refuse(
  action: string,
  code: Fail["code"],
  message: string,
): Promise<Fail> {
  log.info("hq.website.action_refused", { action, code });
  return {
    ok: false,
    code,
    message,
    reference: (await getServerContext()).requestId,
  };
}

const CODES: Readonly<Record<string, Fail["code"]>> = {
  UNAUTHORIZED: "denied",
  FORBIDDEN: "denied",
  BAD_REQUEST: "invalid",
  NOT_FOUND: "invalid",
  CONFLICT: "conflict",
  PRECONDITION_FAILED: "not-configured",
  TOO_MANY_REQUESTS: "conflict",
};
/** Billing's messages for people; it throws plain errors. */
const BILLING_MESSAGES = new Set([
  "Changing this website isn't set up yet. Contact Duna before starting the plan.",
  "This website already has a subscription. Open billing management.",
  "Website billing is not active yet.",
]);

function failed(action: string, error: unknown): Fail {
  const { code, message, cause } = (error ?? {}) as {
    code?: string;
    message?: string;
    cause?: { issues?: unknown };
  };
  const known = CODES[code ?? ""];
  if (known)
    return {
      ok: false,
      code: known,
      message:
        cause?.issues || !message || message === code
          ? "Check the details and try again. Nothing changed."
          : message,
    };
  if (message && BILLING_MESSAGES.has(message))
    return { ok: false, code: "conflict", message };
  return {
    ok: false,
    code: "failed",
    message:
      "Duna couldn't finish that. The live site is unchanged. Try again.",
    reference: report(error, { event: `hq.website.${action}_failed` }),
  };
}

type WorkspaceApi = Awaited<
  ReturnType<typeof getServerCaller>
>["operator"]["websiteWorkspace"];

/** Runs one workspace call and answers in the screen's terms. */
async function perform<T>(
  action: string,
  call: (api: WorkspaceApi) => Promise<T>,
  options: { readonly startsWork?: boolean } = {},
): Promise<WebsiteActionResult<T>> {
  try {
    const data = await call(
      (await getServerCaller()).operator.websiteWorkspace,
    );
    if (options.startsWork && !(await websiteContext()).demo)
      after(async () => {
        await runWebsiteWork();
      });
    log.info(`hq.website.${action}`, {});
    revalidatePath(hqHref("website"));
    return { ok: true, data };
  } catch (error) {
    return failed(action, error);
  }
}

const unconfirmed = (action: string) =>
  refuse(
    action,
    "unconfirmed",
    "This needs you to confirm what changes. Nothing changed.",
  );

interface Prompt {
  readonly text: string;
  readonly attachmentIds: string[];
}

/** Asks Duna for a change. The key names it, so asking twice makes one. */
export async function askAction(
  input: Prompt & { readonly siteId: string },
  idempotencyKey: string,
): Promise<WebsiteActionResult<{ readonly changeId: string }>> {
  const { demo } = await websiteContext();
  return perform(
    "asked",
    async (api) => {
      const { changeId } = await api.createChange({
        siteId: input.siteId,
        requestText: input.text,
        attachmentIds: input.attachmentIds,
        changeId: idempotencyKey,
      });
      // The demo club keeps nothing, so it shows its own change at work.
      return {
        changeId: demo ? websiteWorkspaceDemoIds.inProgressChange : changeId,
      };
    },
    { startsWork: true },
  );
}

/** Asks for more on a change, or answers Duna's question. */
export async function replyAction(
  input: Prompt & { readonly changeId: string },
): Promise<WebsiteActionResult<{ readonly changeId: string }>> {
  return perform(
    "replied",
    async (api) => {
      const { changeId } = await api.sendMessage({
        changeId: input.changeId,
        body: input.text,
        attachmentIds: input.attachmentIds,
      });
      return { changeId };
    },
    { startsWork: true },
  );
}

/** Registers a file the browser has uploaded, to send with a request. */
export async function attachAction(input: {
  readonly siteId: string;
  readonly url: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly bytes: number;
}): Promise<WebsiteActionResult<{ readonly attachmentId: string }>> {
  return perform("attached", async (api) => {
    const { attachmentId } = await api.attach(input);
    return { attachmentId };
  });
}

/** Moves a change onto the site as it is live now. */
export async function refreshAction(input: {
  readonly changeId: string;
}): Promise<WebsiteActionResult<{ readonly changeId: string }>> {
  return perform(
    "refreshed",
    async (api) => {
      const { changeId } = await api.refresh(input);
      return { changeId };
    },
    { startsWork: true },
  );
}

export async function discardAction(input: {
  readonly changeId: string;
  readonly confirmed: boolean;
}): Promise<WebsiteActionResult<{ readonly changeId: string }>> {
  if (input.confirmed !== true) return unconfirmed("discard");
  return perform("discarded", async (api) => {
    const { changeId } = await api.discard({ changeId: input.changeId });
    return { changeId };
  });
}

/** An owner puts a reviewed change live. */
export async function publishAction(
  input: {
    readonly changeId: string;
    /** The version on the owner's screen; a newer one isn't published. */
    readonly version?: string;
    readonly confirmed: boolean;
  },
  idempotencyKey: string,
): Promise<WebsiteActionResult<{ readonly jobId: string }>> {
  if (input.confirmed !== true) return unconfirmed("publish");
  return perform(
    "publish_started",
    async (api) => {
      const { jobId } = await api.publish({
        changeId: input.changeId,
        version: input.version,
        idempotencyKey,
      });
      return { jobId };
    },
    { startsWork: true },
  );
}

/** An owner undoes the latest version, or goes back to an earlier one. */
export async function goBackAction(
  input: {
    readonly siteId: string;
    readonly undoEventId?: string;
    readonly restoreVersion?: number;
    readonly confirmed: boolean;
  },
  idempotencyKey: string,
): Promise<WebsiteActionResult<{ readonly jobId: string }>> {
  if (input.confirmed !== true) return unconfirmed("go_back");
  const { siteId, undoEventId, restoreVersion } = input;
  return perform(
    "go_back_started",
    async (api) => {
      const { jobId } = undoEventId
        ? await api.undo({ siteId, eventId: undoEventId, idempotencyKey })
        : await api.restore({
            siteId,
            version: restoreVersion ?? 0,
            idempotencyKey,
          });
      return { jobId };
    },
    { startsWork: true },
  );
}

/** Lets Duna read a website, or stops it. */
export async function approveDomainAction(input: {
  readonly siteId: string;
  readonly domain: string;
}) {
  return perform("domain_approved", (api) => api.approveDomain(input));
}
export async function removeDomainAction(input: {
  readonly siteId: string;
  readonly domain: string;
}) {
  return perform("domain_removed", (api) => api.removeDomain(input));
}

export interface DomainResult {
  readonly domain: string;
  readonly ready: boolean;
  readonly records: readonly {
    readonly type: string;
    readonly name: string;
    readonly value: string;
  }[];
}
/** Connects a domain the club owns, or checks whether it works yet. */
export async function domainAction(input: {
  readonly siteId: string;
  readonly domain: string;
}): Promise<WebsiteActionResult<DomainResult>> {
  return perform("domain_checked", (api) => api.connectDomain(input));
}

async function actor() {
  const { actor } = await getServerContext();
  if (!actor) throw new Error("Sign in again to continue.");
  return actor;
}
/** Billing is the owner's, and checked again by the billing service. */
async function gate(action: string, role: "publish") {
  const context = await websiteContext();
  return context.permissions[role]
    ? undefined
    : refuse(action, "denied", "Only an owner of the club can do this.");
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
  const blocked = await gate("checkout", "publish");
  if (blocked) return blocked;
  const context = await websiteContext();
  if (context.demo || !websiteWorkspaceSetup().hosting)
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
  const blocked = await gate("billing", "publish");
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
  const blocked = await gate("cancel_plan", "publish");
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
    revalidatePath(hqHref("website"));
    return { ok: true, data: { ending: true } };
  } catch (error) {
    return failed("cancel_plan", error);
  }
}
