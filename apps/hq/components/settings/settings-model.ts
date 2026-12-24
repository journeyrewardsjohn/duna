import {
  ORGANIZATION_PLAN_IDS,
  ORGANIZATION_PLANS,
  ORGANIZATION_VIDEO_ADD_ONS,
  formatMoney,
  type OrganizationPlanId,
} from "@duna/core";
import { hqHref } from "@duna/core/hq-routes";

/**
 * Settings (H-SETTINGS), as pure rules the screens and the tests share: which
 * sections a person may open, the words for the club's plan and billing, the
 * legal address, and a waiver draft's checks. Nothing here reads the API.
 */

/** Holds every scope (the owner). */
const ALL = "*";

export function holds(scopes: readonly string[], scope: string): boolean {
  return scopes.includes(ALL) || scopes.includes(scope);
}

/** What each part of Settings needs (packages/api/src/role-scopes.ts). */
export const SETTINGS_SCOPES = {
  /** See the plan and what it costs (owner, director, manager, accountant). */
  planRead: "payments:read",
  /** Change the plan or open billing (owner, director). */
  planWrite: "payments:write",
  /** Change the time zone (operator.updateOrganizationProfile). */
  timeZoneWrite: "members:write",
  /** Change the legal name and address (operator.updateCommerceSettings). */
  legalWrite: "payments:write",
  /** See the waiver library (operator.waiverWorkspace). */
  waiversRead: "sessions:read",
  /** Add a waiver or a new version (operator.createWaiver). */
  waiversWrite: "sessions:write",
  /**
   * Club website sign-in (operator.connect.*): the same scope as the club's
   * profile settings (owner, manager).
   */
  sites: "members:write",
} as const;

export type SettingsSectionId =
  "overview" | "plan" | "business" | "waivers" | "sites";

export interface SettingsSectionLink {
  readonly id: SettingsSectionId;
  readonly label: string;
  readonly description: string;
  readonly href: string;
}

/**
 * The sections of Settings this person may open, in order. A section about
 * money (plan and billing) is left out entirely without `payments:read`; the
 * page refuses it on the server too.
 */
export function settingsSections(
  scopes: readonly string[],
): readonly SettingsSectionLink[] {
  const sections: SettingsSectionLink[] = [
    {
      id: "overview",
      label: "Overview",
      description: "Everything in one list",
      href: hqHref("settings"),
    },
  ];
  if (holds(scopes, SETTINGS_SCOPES.planRead)) {
    sections.push({
      id: "plan",
      label: "Plan and billing",
      description: "What Duna costs your club",
      href: hqHref("settingsPlan"),
    });
  }
  sections.push({
    id: "business",
    label: "Business details",
    description: "Time zone, legal name and address",
    href: hqHref("settingsBusiness"),
  });
  if (holds(scopes, SETTINGS_SCOPES.waiversRead)) {
    sections.push({
      id: "waivers",
      label: "Waivers and releases",
      description: "What people sign before they play",
      href: hqHref("settingsWaivers"),
    });
  }
  if (holds(scopes, SETTINGS_SCOPES.sites)) {
    sections.push({
      id: "sites",
      label: "Website sign-in",
      description: "Members sign in with Duna on your own website",
      href: hqHref("settingsSites"),
    });
  }
  return sections;
}

/** May this person open a section (the server's check, shared with the nav). */
export function canOpenSection(
  section: SettingsSectionId,
  scopes: readonly string[],
): boolean {
  return settingsSections(scopes).some((item) => item.id === section);
}

// ---------- Plan and billing ----------

export interface PlanState {
  readonly plan: OrganizationPlanId;
  readonly effectivePlan: OrganizationPlanId;
  readonly planSubscriptionStatus: string;
  readonly planCurrentPeriodEndsAt?: string;
  readonly planCancelAtPeriodEnd: boolean;
  readonly billingPortalAvailable: boolean;
  readonly commissionRateBps: number;
  readonly currency: string;
}

const subscriptionWords: Record<string, string> = {
  none: "No paid plan",
  incomplete: "Waiting for the first payment",
  incomplete_expired: "First payment didn't go through",
  trialing: "On a trial",
  active: "Paid and active",
  comped: "Comped by Duna",
  past_due: "Payment overdue",
  canceled: "Cancelled",
  unpaid: "Unpaid",
  paused: "Paused",
};

/** "Paid and active", never the billing system's own code. */
export function subscriptionLabel(status: string): string {
  return (
    subscriptionWords[status] ??
    status.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase())
  );
}

/** A status a person should act on (the chip's tone and the overview mark). */
export function subscriptionNeedsAttention(status: string): boolean {
  return ["past_due", "unpaid", "incomplete", "incomplete_expired"].includes(
    status,
  );
}

export function formatDate(iso: string, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone,
  }).format(new Date(iso));
}

/** "2.5%" from basis points; "0%" stays "0%". */
export function feePercent(bps: number): string {
  const value = bps / 100;
  return `${Number.isInteger(value) ? value : value.toFixed(2).replace(/0$/, "")}%`;
}

/** One sentence for the plan, as the overview and the plan page say it. */
export function planSentence(state: PlanState, timeZone = "UTC"): string {
  const name = ORGANIZATION_PLANS[state.effectivePlan].name;
  if (state.planCurrentPeriodEndsAt) {
    return `${name} plan · ${state.planCancelAtPeriodEnd ? "ends" : "renews"} ${formatDate(
      state.planCurrentPeriodEndsAt,
      timeZone,
    )}`;
  }
  return `${name} plan`;
}

/** The plan picked but not yet paid for (checkout started, not finished). */
export function pendingPlan(state: PlanState): string | undefined {
  return state.plan !== state.effectivePlan
    ? `${ORGANIZATION_PLANS[state.plan].name} is chosen and starts once its first payment goes through.`
    : undefined;
}

export type BillingInterval = "month" | "year";
export type PaidPlanId = Exclude<OrganizationPlanId, "coach">;

export function isPaidPlan(plan: string): plan is PaidPlanId {
  return plan === "small-club" || plan === "club";
}

/** A plan's list price for one interval: "$199 a month", "$1,990 a year". */
export function planPrice(
  plan: OrganizationPlanId,
  interval: BillingInterval,
  currency = "USD",
): string {
  const definition = ORGANIZATION_PLANS[plan];
  const minor =
    interval === "year"
      ? definition.annualPriceMinor
      : definition.monthlyPriceMinor;
  if (minor === 0) return "Free";
  return `${formatMoney(minor, currency).replace(/\.00$/, "")} a ${interval}`;
}

export interface PlanChoice {
  readonly plan: PaidPlanId;
  readonly interval: BillingInterval;
  readonly uploadPacks: number;
  readonly livePacks: number;
  readonly payAsYouGo: boolean;
}

/** The extras, in words, for the confirmation: "2 × 10 upload hours ($…/month)". */
export function extrasSummary(choice: PlanChoice, currency = "USD"): string {
  const parts: string[] = [];
  if (choice.uploadPacks > 0) {
    parts.push(
      `${choice.uploadPacks} × ${ORGANIZATION_VIDEO_ADD_ONS.upload.hours} upload hours (${formatMoney(
        ORGANIZATION_VIDEO_ADD_ONS.upload.monthlyPriceMinor *
          choice.uploadPacks,
        currency,
      )} a month)`,
    );
  }
  if (choice.livePacks > 0) {
    parts.push(
      `${choice.livePacks} × ${ORGANIZATION_VIDEO_ADD_ONS.live.hours} live hours (${formatMoney(
        ORGANIZATION_VIDEO_ADD_ONS.live.monthlyPriceMinor * choice.livePacks,
        currency,
      )} a month)`,
    );
  }
  if (choice.payAsYouGo) parts.push("video beyond the plan billed as used");
  return parts.length ? parts.join(", ") : "No extras";
}

/** The paid plans, in order, for the change-plan choice. */
export const paidPlans = ORGANIZATION_PLAN_IDS.filter(isPaidPlan);

/** Pack counts the API accepts (0 to 100). */
export function clampPacks(value: number | null | undefined): number {
  if (!value || !Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

// ---------- Business details ----------

export const commonTimeZones = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "America/Toronto",
  "America/Vancouver",
  "Europe/London",
  "Europe/Paris",
  "Australia/Sydney",
] as const;

/** The choices for the time zone, with the club's own first when it is unusual. */
export function timeZoneOptions(current: string): readonly string[] {
  return (commonTimeZones as readonly string[]).includes(current)
    ? commonTimeZones
    : [current, ...commonTimeZones];
}

/** "America/Los_Angeles" → "America / Los Angeles". */
export function timeZoneLabel(zone: string): string {
  return zone.replaceAll("_", " ").replaceAll("/", " / ");
}

export interface LegalAddress {
  readonly legalName: string;
  readonly addressLine1: string;
  readonly addressLine2: string;
  readonly locality: string;
  readonly administrativeArea: string;
  readonly postalCode: string;
  readonly countryCode: string;
}

/** The address on one line, or undefined when it is not complete. */
export function addressLine(address: LegalAddress): string | undefined {
  if (!addressComplete(address)) return undefined;
  return [
    address.addressLine1,
    address.addressLine2,
    address.locality,
    `${address.administrativeArea} ${address.postalCode}`.trim(),
    address.countryCode,
  ]
    .filter((part) => part && part.trim())
    .join(", ");
}

export function addressComplete(address: LegalAddress): boolean {
  return Boolean(
    address.addressLine1.trim() &&
    address.locality.trim() &&
    address.administrativeArea.trim() &&
    address.postalCode.trim(),
  );
}

export type AddressProblems = Partial<Record<keyof LegalAddress, string>>;

/** The same limits the API enforces, said before anything is sent. */
export function addressProblems(address: LegalAddress): AddressProblems {
  const problems: AddressProblems = {};
  if (address.legalName.trim().length > 180)
    problems.legalName = "Keep the legal name to 180 characters.";
  if (address.addressLine1.trim().length < 2)
    problems.addressLine1 = "Add the street address.";
  if (address.locality.trim().length < 2)
    problems.locality = "Add the city or town.";
  if (!address.administrativeArea.trim())
    problems.administrativeArea = "Add the state or region.";
  if (address.postalCode.trim().length < 2)
    problems.postalCode = "Add the postal code.";
  if (!/^[A-Za-z]{2}$/.test(address.countryCode.trim()))
    problems.countryCode = "Use the two-letter country code, like US.";
  return problems;
}

// ---------- Waivers ----------

export interface WaiverSectionDraft {
  readonly id: string;
  readonly title: string;
  readonly markdown: string;
  readonly acknowledgementRequired: boolean;
}

export interface WaiverDraft {
  readonly title: string;
  readonly markdown: string;
  readonly signatureValidityDays: number;
  readonly requiresSignature: boolean;
  readonly requiresParentForMinors: boolean;
  /** 13–17, or undefined when only a parent signs for a junior. */
  readonly playerAcknowledgementMinimumAge?: number;
  readonly appliesToMembers: boolean;
  readonly appliesToBookings: boolean;
  readonly keySections: readonly WaiverSectionDraft[];
}

export const emptyWaiverDraft: WaiverDraft = {
  title: "",
  markdown: "",
  signatureValidityDays: 365,
  requiresSignature: true,
  requiresParentForMinors: true,
  appliesToMembers: false,
  appliesToBookings: false,
  keySections: [],
};

/** A section id the API accepts: lower-case words, unique, at most 80 characters. */
export function sectionId(
  value: string,
  index: number,
  used: ReadonlySet<string>,
): string {
  const base =
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 70) || `section-${index + 1}`;
  let id = base;
  let suffix = 2;
  while (used.has(id)) {
    const tail = `-${suffix}`;
    id = `${base.slice(0, 80 - tail.length)}${tail}`;
    suffix += 1;
  }
  return id;
}

/** The key sections with ids the API accepts. */
export function normalizedSections(
  sections: readonly WaiverSectionDraft[],
): WaiverSectionDraft[] {
  const used = new Set<string>();
  return sections.map((section, index) => {
    const id = sectionId(section.title || section.id, index, used);
    used.add(id);
    return {
      id,
      title: section.title.trim(),
      markdown: section.markdown.trim(),
      acknowledgementRequired: section.acknowledgementRequired,
    };
  });
}

export interface WaiverProblems {
  title?: string;
  markdown?: string;
  signatureValidityDays?: string;
  sections: Record<number, string>;
}

/** The API's limits, said in words before saving. */
export function waiverProblems(draft: WaiverDraft): WaiverProblems {
  const problems: WaiverProblems = { sections: {} };
  const title = draft.title.trim();
  if (title.length < 2) problems.title = "Give the waiver a name.";
  else if (title.length > 180)
    problems.title = "Keep the name to 180 characters.";
  const text = draft.markdown.trim();
  if (!text) problems.markdown = "Add the full waiver text.";
  else if (text.length < 20)
    problems.markdown = "The full text needs at least 20 characters.";
  else if (text.length > 100_000)
    problems.markdown =
      "The full text is limited to 100,000 characters. Move supporting documents out of the waiver.";
  if (
    !Number.isInteger(draft.signatureValidityDays) ||
    draft.signatureValidityDays < 1 ||
    draft.signatureValidityDays > 3650
  ) {
    problems.signatureValidityDays =
      "Choose between 1 and 3,650 days (10 years).";
  }
  if (draft.keySections.length > 20) {
    problems.sections[draft.keySections.length - 1] =
      "A waiver can highlight up to 20 sections.";
  }
  draft.keySections.forEach((section, index) => {
    if (!section.title.trim())
      problems.sections[index] = "Give this section a short title.";
    else if (section.title.trim().length > 160)
      problems.sections[index] = "Keep the title to 160 characters.";
    else if (!section.markdown.trim())
      problems.sections[index] = "Paste the exact text of this section.";
  });
  return problems;
}

export function hasWaiverProblems(problems: WaiverProblems): boolean {
  return Boolean(
    problems.title ||
    problems.markdown ||
    problems.signatureValidityDays ||
    Object.keys(problems.sections).length,
  );
}

/** Who signs, in one sentence. */
export function signerSentence(waiver: {
  readonly requiresParentForMinors: boolean;
  readonly playerAcknowledgementMinimumAge?: number | null;
  readonly requiresSignature: boolean;
}): string {
  const who = waiver.requiresParentForMinors
    ? "Adults sign for themselves; a parent or guardian signs for anyone under 18"
    : "Each player signs for themselves";
  const juniors = waiver.playerAcknowledgementMinimumAge
    ? `, and players ${waiver.playerAcknowledgementMinimumAge} and older also acknowledge the key sections`
    : "";
  const how = waiver.requiresSignature
    ? " with their typed full name."
    : " by acknowledging it.";
  return `${who}${juniors}${how}`;
}

const scopeWords: Record<string, string> = {
  "all-members": "Every member",
  booking: "Anyone booking",
  "catalog-item": "Chosen offerings",
};

/** Where a waiver is required: "Every member", "Anyone booking", or "Library only". */
export function whereRequired(
  assignments: readonly { readonly scope: string }[],
): readonly string[] {
  if (!assignments.length) return ["Library only"];
  return [
    ...new Set(
      assignments.map(
        (assignment) =>
          scopeWords[assignment.scope] ??
          assignment.scope
            .replaceAll("-", " ")
            .replace(/^\w/, (c) => c.toUpperCase()),
      ),
    ),
  ];
}

/** "Valid for 1 year", "Valid for 90 days". */
export function validityLabel(days: number): string {
  if (days % 365 === 0) {
    const years = days / 365;
    return `Valid for ${years} year${years === 1 ? "" : "s"}`;
  }
  return `Valid for ${days.toLocaleString("en-US")} day${days === 1 ? "" : "s"}`;
}

/** A library waiver as the editor's draft, for its next version. */
export function draftFromWaiver(waiver: {
  readonly title: string;
  readonly markdown?: string | null;
  readonly signatureValidityDays: number;
  readonly requiresSignature: boolean;
  readonly requiresParentForMinors: boolean;
  readonly playerAcknowledgementMinimumAge?: number | null;
  readonly assignments: readonly { readonly scope: string }[];
  readonly keySections: readonly WaiverSectionDraft[];
}): WaiverDraft {
  return {
    title: waiver.title,
    markdown: waiver.markdown ?? "",
    signatureValidityDays: waiver.signatureValidityDays,
    requiresSignature: waiver.requiresSignature,
    requiresParentForMinors: waiver.requiresParentForMinors,
    playerAcknowledgementMinimumAge:
      waiver.playerAcknowledgementMinimumAge ?? undefined,
    appliesToMembers: waiver.assignments.some((a) => a.scope === "all-members"),
    appliesToBookings: waiver.assignments.some((a) => a.scope === "booking"),
    keySections: waiver.keySections.map((section) => ({ ...section })),
  };
}

// ---------- Your account ----------

const blockerWords: Record<string, string> = {
  "owned-organization":
    "You own a club on Duna. Hand it to someone or close it first.",
  "cash-balance": "You have money in your Duna balance. Withdraw it first.",
  "pending-cash":
    "Some of your money is still on its way. Wait for it to settle.",
  "active-subscription":
    "You have an active membership or subscription. Cancel it first.",
  "account-data-unavailable":
    "Duna can't check your balance and clubs right now. Try again later.",
};

/** What stops a deletion request, in words, with the clubs named. */
export function deletionBlockers(readiness: {
  readonly blockingReasons: readonly string[];
  readonly ownedOrganizations: readonly { readonly organizationName: string }[];
}): readonly string[] {
  return readiness.blockingReasons.map((reason) => {
    if (
      reason === "owned-organization" &&
      readiness.ownedOrganizations.length
    ) {
      return `You own ${readiness.ownedOrganizations
        .map((organization) => organization.organizationName)
        .join(", ")} on Duna. Hand ${
        readiness.ownedOrganizations.length === 1 ? "it" : "them"
      } to someone or close ${
        readiness.ownedOrganizations.length === 1 ? "it" : "them"
      } first.`;
    }
    return blockerWords[reason] ?? "Something needs sorting out first.";
  });
}

const requestWords: Record<string, string> = {
  queued: "Waiting for review",
  "identity-review": "Checking it's you",
  "legal-hold": "On hold for a legal reason",
};

export function deletionRequestLabel(status: string): string {
  return requestWords[status] ?? status.replaceAll("-", " ");
}

/** An open deletion request (one that can still change), if any. */
export function openDeletionRequest<
  T extends { readonly status: string; readonly kind?: string },
>(requests: readonly T[]): T | undefined {
  return requests.find(
    (request) =>
      (request.kind === undefined || request.kind === "account-deletion") &&
      ["queued", "identity-review", "legal-hold"].includes(request.status),
  );
}
