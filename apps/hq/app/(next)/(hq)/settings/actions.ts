"use server";

import { notSetUpMessage } from "@/lib/setup-message";
import { hqHref } from "@duna/core/hq-routes";
import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { hqOrigin } from "@/components/settings/hq-origin";
import { isNotConfiguredAnswer } from "@/components/money/money-data";
import {
  addressProblems,
  clampPacks,
  hasWaiverProblems,
  isPaidPlan,
  type LegalAddress,
  normalizedSections,
  type PlanChoice,
  type WaiverDraft,
  waiverProblems,
} from "@/components/settings/settings-model";
import type { SettingsResult } from "@/components/settings/settings-result";

/**
 * Settings' changes (H-SETTINGS). Each one is a person's confirmed action
 * from a Settings screen. The API checks the permission again (the plan and
 * the legal address need `payments:write`, the time zone `members:write`,
 * waivers `sessions:write`). Every call carries the idempotency key the
 * confirming control created, and answers a result instead of throwing, so
 * the dialog can say what happened with the reference support needs. Logs
 * carry the action's name and outcome only, never what was typed.
 */

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

/** Codes whose message is written for people (the API keeps them plain). */
const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
]);

const uuid = (value: string | undefined) =>
  value &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : crypto.randomUUID();

async function run<T>(
  action: string,
  perform: () => Promise<T>,
  deniedMessage = "Only an owner of the club can do this. Nothing was changed.",
): Promise<SettingsResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    revalidatePath("/settings", "layout");
    log.info("hq.settings.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = codeOf(error);
    if (isPermissionDenied(error)) {
      log.info("hq.settings.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message: deniedMessage,
        reference: requestId,
      };
    }
    if (isNotConfiguredAnswer(error)) {
      log.info("hq.settings.action_not_configured", { action });
      return {
        ok: false,
        code: "not-configured",
        message: await notSetUpMessage(),
        reference: requestId,
      };
    }
    log.warn("hq.settings.action_failed", { action, code: code ?? "unknown" });
    return {
      ok: false,
      code: "failed",
      message:
        code && plainCodes.has(code) && error instanceof Error && error.message
          ? `${error.message} Nothing was changed.`
          : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

function invalid<T>(message: string): SettingsResult<T> {
  return { ok: false, code: "invalid", message };
}

/** Changes the club's time zone; the name and sports stay as they are. */
export async function updateTimeZoneAction(input: {
  readonly timeZone: string;
  readonly idempotencyKey?: string;
}): Promise<SettingsResult<{ readonly timeZone: string }>> {
  const timeZone = input.timeZone.trim();
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    return invalid("Choose a time zone from the list.");
  }
  return run("updateTimeZone", async () => {
    const caller = await getServerCaller();
    const { organization } = await caller.operator.workspace();
    await caller.operator.updateOrganizationProfile({
      name: organization.name,
      timezone: timeZone,
      volleyballTypes: [...organization.volleyballTypes],
      idempotencyKey: uuid(input.idempotencyKey),
    });
    revalidatePath("/", "layout");
    return { timeZone };
  });
}

/** Saves the legal name and address used on receipts and for sales tax. */
export async function updateLegalAddressAction(input: {
  readonly address: LegalAddress;
  readonly idempotencyKey?: string;
}): Promise<SettingsResult<{ readonly saved: true }>> {
  const problems = addressProblems(input.address);
  const first = Object.values(problems)[0];
  if (first) return invalid(first);
  const address = input.address;
  return run("updateLegalAddress", async () => {
    const caller = await getServerCaller();
    const { organization } = await caller.operator.workspace();
    await caller.operator.updateCommerceSettings({
      legalName: address.legalName.trim() || undefined,
      addressLine1: address.addressLine1.trim(),
      addressLine2: address.addressLine2.trim() || undefined,
      locality: address.locality.trim(),
      administrativeArea: address.administrativeArea.trim(),
      postalCode: address.postalCode.trim(),
      countryCode: address.countryCode.trim().toUpperCase(),
      // Sales tax follows payment verification; saving the address never changes it.
      stripeTaxEnabled: organization.stripeTaxEnabled,
      confirmed: true,
      idempotencyKey: uuid(input.idempotencyKey),
    });
    return { saved: true } as const;
  });
}

/**
 * Starts paying for a plan: the API creates a checkout on the payment
 * provider's own page and answers its address. Nothing is charged until the
 * person confirms there.
 */
export async function startPlanCheckoutAction(input: {
  readonly choice: PlanChoice;
  readonly idempotencyKey?: string;
}): Promise<SettingsResult<{ readonly url: string }>> {
  const { choice } = input;
  if (
    !isPaidPlan(choice.plan) ||
    (choice.interval !== "month" && choice.interval !== "year")
  ) {
    return invalid("Choose a plan and how often to pay.");
  }
  return run("startPlanCheckout", async () => {
    const caller = await getServerCaller();
    const origin = await hqOrigin();
    const back = `${origin}${hqHref("settingsPlan")}`;
    const checkout = await caller.operator.startPlanCheckout({
      plan: choice.plan,
      interval: choice.interval,
      uploadPackQuantity: clampPacks(choice.uploadPacks),
      livePackQuantity: clampPacks(choice.livePacks),
      payAsYouGo: choice.payAsYouGo,
      successUrl: `${back}?billing=success`,
      cancelUrl: `${back}?billing=cancelled`,
      idempotencyKey: uuid(input.idempotencyKey),
    });
    if (!checkout.url) {
      throw Object.assign(new Error("No checkout page came back."), {
        code: "PRECONDITION_FAILED",
      });
    }
    return { url: checkout.url };
  });
}

/** Opens the payment provider's billing page for the club's plan. */
export async function openBillingAction(): Promise<
  SettingsResult<{ readonly url: string }>
> {
  return run("openBilling", async () => {
    const caller = await getServerCaller();
    const origin = await hqOrigin();
    return caller.operator.openPlanBillingPortal({
      returnUrl: `${origin}${hqHref("settingsPlan")}`,
    });
  });
}

/** Saves a waiver to the library, or a new version of one. */
export async function saveWaiverAction(input: {
  readonly draft: WaiverDraft;
  /** The waiver this is a new version of. */
  readonly waiverDocumentId?: string;
  readonly sourceFilename?: string;
  readonly sourceMimeType?: string;
  readonly idempotencyKey?: string;
}): Promise<SettingsResult<{ readonly id: string }>> {
  const { draft } = input;
  if (hasWaiverProblems(waiverProblems(draft))) {
    return invalid("Some answers need attention before saving.");
  }
  return run(
    "saveWaiver",
    async () => {
      const caller = await getServerCaller();
      const created = await caller.operator.createWaiver({
        waiverDocumentId: input.waiverDocumentId
          ? uuid(input.waiverDocumentId)
          : undefined,
        title: draft.title.trim(),
        markdown: draft.markdown.trim(),
        sourceFilename: input.sourceFilename?.slice(0, 255) || undefined,
        sourceMimeType: input.sourceMimeType?.slice(0, 120) || undefined,
        requiresSignature: draft.requiresSignature,
        signatureValidityDays: draft.signatureValidityDays,
        requiresParentForMinors: draft.requiresParentForMinors,
        playerAcknowledgementMinimumAge: draft.playerAcknowledgementMinimumAge,
        keySections: normalizedSections(draft.keySections),
        appliesToMembers: draft.appliesToMembers,
        appliesToBookings: draft.appliesToBookings,
        idempotencyKey: uuid(input.idempotencyKey),
      });
      revalidatePath("/offerings", "layout");
      return { id: created.id };
    },
    "Only someone who can change the schedule can add waivers. Nothing was saved.",
  );
}

/**
 * Club website sign-in (CONNECT): allows one more website origin to receive
 * Duna sign-in for the club's members. The API normalizes and checks it
 * (https only, no Duna host, at most ten) and writes the audit log.
 */
export async function addSiteOriginAction(input: {
  readonly origin: string;
  readonly idempotencyKey?: string;
}): Promise<SettingsResult<{ readonly origin: string }>> {
  const origin = input.origin.trim();
  if (origin.length < 8 || origin.length > 300) {
    return invalid("Enter the website's address, like https://yourclub.com.");
  }
  return run(
    "addSiteOrigin",
    async () => {
      const caller = await getServerCaller();
      const added = await caller.operator.connect.addOrigin({
        origin,
        idempotencyKey: uuid(input.idempotencyKey),
      });
      return { origin: added.origin };
    },
    "Only an owner or manager of the club can change website sign-in. Nothing was changed.",
  );
}

/** Removes a website origin; every member signed in there is signed out. */
export async function removeSiteOriginAction(input: {
  readonly originId: string;
  readonly idempotencyKey?: string;
}): Promise<SettingsResult<{ readonly origin: string }>> {
  return run(
    "removeSiteOrigin",
    async () => {
      const caller = await getServerCaller();
      const removed = await caller.operator.connect.removeOrigin({
        originId: input.originId,
        idempotencyKey: uuid(input.idempotencyKey),
      });
      return { origin: removed.origin };
    },
    "Only an owner or manager of the club can change website sign-in. Nothing was changed.",
  );
}
