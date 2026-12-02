import {
  type AccountDeletionReadiness,
  type ConnectSiteOrigins,
  type OperatorWorkspace,
  type PlayerSettings,
  unavailableAccountDeletionReadiness,
  type WaiverWorkspace,
} from "@duna/api";
import {
  isOrganizationPlanPriceConfigured,
  isStripeConfigured,
} from "@duna/api/payments";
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
  type SettingsCapabilities,
} from "./settings-capabilities";
import {
  type BillingInterval,
  type LegalAddress,
  type PaidPlanId,
  paidPlans,
  type PlanState,
  SETTINGS_SCOPES,
} from "./settings-model";

/**
 * Settings' reads (H-SETTINGS). Each procedure is read once per request and
 * turned into an honest result a block can render: the data; "you need
 * access"; "not configured yet"; or a failure with its reference. A block
 * never fails the whole page. Only the fields a section shows leave the
 * server: the plan's figures are picked here, and only for a person who may
 * see money.
 */
export type Loaded<T> =
  | { readonly state: "ok"; readonly data: T }
  | { readonly state: "denied" }
  | { readonly state: "not-configured" }
  | { readonly state: "error"; readonly reference: string };

export async function settle<T>(
  read: () => Promise<T>,
  block: string,
): Promise<Loaded<T>> {
  try {
    return { state: "ok", data: await read() };
  } catch (error) {
    if (isPermissionDenied(error)) return { state: "denied" };
    if (isNotConfiguredAnswer(error)) {
      log.info("hq.settings.block_not_configured", { block });
      return { state: "not-configured" };
    }
    const reference = report(error, {
      event: "hq.settings.block_failed",
      tags: { block },
    });
    return { state: "error", reference };
  }
}

export interface SettingsContext {
  readonly session: ShellSession;
  readonly organization: string;
  readonly timeZone: string;
  readonly scopes: readonly string[];
  readonly canSeePlan: boolean;
  readonly canChangePlan: boolean;
  readonly canChangeTimeZone: boolean;
  readonly canChangeLegal: boolean;
  readonly canSeeWaivers: boolean;
  readonly canChangeWaivers: boolean;
  readonly canChangeSites: boolean;
  readonly capabilities: SettingsCapabilities;
}

export const settingsContext = cache(async (): Promise<SettingsContext> => {
  const session = await getHqSession();
  return {
    session,
    organization: session.organization?.name ?? "your club",
    timeZone: session.organization?.timezone ?? "UTC",
    scopes: session.scopes,
    canSeePlan: hasScope(session, SETTINGS_SCOPES.planRead),
    canChangePlan: hasScope(session, SETTINGS_SCOPES.planWrite),
    canChangeTimeZone: hasScope(session, SETTINGS_SCOPES.timeZoneWrite),
    canChangeLegal: hasScope(session, SETTINGS_SCOPES.legalWrite),
    canSeeWaivers: hasScope(session, SETTINGS_SCOPES.waiversRead),
    canChangeWaivers: hasScope(session, SETTINGS_SCOPES.waiversWrite),
    canChangeSites: hasScope(session, SETTINGS_SCOPES.sites),
    capabilities: capabilitiesFrom(procedurePaths()),
  };
});

const loadWorkspace = cache(async (): Promise<Loaded<OperatorWorkspace>> =>
  settle(
    async () => (await getServerCaller()).operator.workspace(),
    "workspace",
  ),
);

/** The club's business facts: no money in here. */
export interface BusinessFacts {
  readonly name: string;
  /** The club's address on duna.coach (`/clubs/<slug>`). */
  readonly slug: string;
  readonly timeZone: string;
  readonly volleyballTypes: readonly ("beach" | "indoor")[];
  readonly legal: LegalAddress;
  readonly venues: number;
  readonly staff: number;
}

export const loadBusiness = cache(async (): Promise<Loaded<BusinessFacts>> => {
  const workspace = await loadWorkspace();
  if (workspace.state !== "ok") return workspace;
  const organization = workspace.data.organization;
  return {
    state: "ok",
    data: {
      name: organization.name,
      slug: organization.slug,
      timeZone: organization.timezone,
      volleyballTypes: [...organization.volleyballTypes],
      legal: {
        legalName: organization.legalName ?? "",
        addressLine1: organization.addressLine1 ?? "",
        addressLine2: organization.addressLine2 ?? "",
        locality: organization.locality ?? "",
        administrativeArea: organization.administrativeArea ?? "",
        postalCode: organization.postalCode ?? "",
        countryCode: organization.countryCode ?? "US",
      },
      venues: workspace.data.venues.length,
      staff: workspace.data.staff.length,
    },
  };
});

/**
 * The plan and its billing state, only for someone who may see money
 * (`payments:read`). Everyone else gets "denied" and never the figures.
 */
export const loadPlan = cache(async (): Promise<Loaded<PlanState>> => {
  const context = await settingsContext();
  if (!context.canSeePlan) {
    log.info("hq.settings.plan_refused", { reason: "missing-scope" });
    return { state: "denied" };
  }
  const workspace = await loadWorkspace();
  if (workspace.state !== "ok") return workspace;
  const organization = workspace.data.organization;
  return {
    state: "ok",
    data: {
      plan: organization.plan,
      effectivePlan: organization.effectivePlan,
      planSubscriptionStatus: organization.planSubscriptionStatus,
      planCurrentPeriodEndsAt: organization.planCurrentPeriodEndsAt,
      planCancelAtPeriodEnd: organization.planCancelAtPeriodEnd,
      billingPortalAvailable: organization.billingPortalAvailable,
      commissionRateBps: organization.commission.rateBps,
      currency: organization.currency,
    },
  };
});

/**
 * Which plan prices this environment can take payment for. Without payment
 * keys (demo, and production until the owner sets them) nothing can be
 * bought, and the plan page says so instead of offering a dead button.
 */
export function billingSetup(): {
  readonly configured: boolean;
  readonly prices: Readonly<
    Record<`${PaidPlanId}:${BillingInterval}`, boolean>
  >;
} {
  const configured = isStripeConfigured();
  const prices = Object.fromEntries(
    paidPlans.flatMap((plan) =>
      (["month", "year"] as const).map((interval) => [
        `${plan}:${interval}`,
        configured && isOrganizationPlanPriceConfigured(plan, interval),
      ]),
    ),
  ) as Record<`${PaidPlanId}:${BillingInterval}`, boolean>;
  return { configured, prices };
}

export const loadWaivers = cache(async (): Promise<Loaded<WaiverWorkspace>> => {
  const { capabilities } = await settingsContext();
  if (!capabilities.waivers) return { state: "not-configured" };
  return settle(
    async () => (await getServerCaller()).operator.waiverWorkspace(),
    "waivers",
  );
});

/** Club website sign-in (CONNECT): the club's allowed website origins. */
export const loadSiteOrigins = cache(
  async (): Promise<Loaded<ConnectSiteOrigins>> =>
    settle(
      async () => (await getServerCaller()).operator.connect.origins(),
      "site-origins",
    ),
);

export interface AccountData {
  readonly settings: PlayerSettings;
  readonly readiness: AccountDeletionReadiness;
}

export const loadAccount = cache(async (): Promise<Loaded<AccountData>> => {
  const caller = await getServerCaller();
  const settings = await settle(() => caller.player.settings(), "account");
  if (settings.state !== "ok") return settings;
  // The readiness check needs Duna Database (money, memberships, owned
  // clubs). Without it the account still shows, and deletion says it
  // can't check yet ("account-data-unavailable"), never that it is clear.
  const readiness = await caller.player
    .accountDeletionReadiness()
    .then((data) => ({ state: "ok" as const, data }))
    .catch((error: unknown) => {
      log.info("hq.settings.deletion_readiness_unavailable", {
        code:
          typeof (error as { code?: unknown } | null)?.code === "string"
            ? (error as { code: string }).code
            : "unknown",
      });
      return { state: "unavailable" as const };
    });
  if (readiness.state !== "ok") {
    return {
      state: "ok",
      data: {
        settings: settings.data,
        readiness: unavailableAccountDeletionReadiness,
      },
    };
  }
  return {
    state: "ok",
    data: { settings: settings.data, readiness: readiness.data },
  };
});

/** Where the person edits their own Duna profile (the web app's settings). */
export function webSettingsUrl(anchor: string): string {
  const base = (
    process.env.NEXT_PUBLIC_DUNA_WEB_URL ??
    process.env.NEXT_PUBLIC_WEB_URL ??
    "https://duna.coach"
  ).replace(/\/+$/, "");
  return `${base}/app/settings#${anchor}`;
}

export function webUrl(path: string): string {
  const base = (
    process.env.NEXT_PUBLIC_DUNA_WEB_URL ??
    process.env.NEXT_PUBLIC_WEB_URL ??
    "https://duna.coach"
  ).replace(/\/+$/, "");
  return `${base}${path}`;
}
