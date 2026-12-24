import {
  DUNA_ORGANIZATION_CONTEXT_COOKIE,
  hasDunaAiGatewayCredential,
} from "@duna/api";
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import type { OrganizationSummary, PersonRole } from "@duna/core";
import { log } from "@duna/observability";
import { cookies } from "next/headers";
import { cache } from "react";
import { getServerCaller, getServerContext } from "@/lib/api";
import { loadWorkspaceOptions } from "@/lib/workspace-options";
import { hasAskDunaSessionSecret } from "@/lib/ask-duna-tokens";
import type { ShellSession } from "./session-types";

/** Roles that work in HQ. Players and guardians use the Duna app instead. */
export const hqOperatorRoles = [
  "owner",
  "manager",
  "coach",
  "front-desk",
  "scorekeeper",
  "accountant",
  "super-admin",
] as const satisfies readonly PersonRole[];

const roleLabels: Partial<Record<PersonRole, string>> = {
  owner: "Owner",
  manager: "Manager",
  coach: "Coach",
  "front-desk": "Front desk",
  scorekeeper: "Scorekeeper",
  accountant: "Accountant",
  "super-admin": "Duna staff",
};

/** The person's most senior HQ role, as the switcher names it. */
export function hqRoleLabel(roles: readonly PersonRole[]): string | undefined {
  for (const role of hqOperatorRoles) {
    if (roles.includes(role)) return roleLabels[role];
  }
  return undefined;
}

/** The cookie the browser suites set to run Ask Duna against their fixture. */
export const DEMO_ASK_COOKIE = "duna-demo-ask";

/**
 * A cookie the browser suites set, on test servers only (the persona switch's
 * guard: no sign-in, demo mode, DUNA_DEMO_PERSONAS=enabled, never production).
 */
export async function demoTestCookie(
  name: string,
): Promise<string | undefined> {
  if (
    isWorkOSAuthKitConfigured() ||
    process.env.DUNA_DEMO_PERSONAS !== "enabled" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "false" ||
    process.env.VERCEL_ENV === "production"
  ) {
    return undefined;
  }
  return (await cookies()).get(name)?.value;
}

/**
 * The browser suites answer /api/ask-duna themselves
 * (tests/ask-duna-fixture.ts), so the panel talks to that fixture instead of
 * showing its demo state.
 */
async function demoAskFixtureRequested(): Promise<boolean> {
  return (await demoTestCookie(DEMO_ASK_COOKIE)) === "fixture";
}

async function loadOrganization(): Promise<OrganizationSummary | undefined> {
  const caller = await getServerCaller();
  try {
    return await caller.operator.organization();
  } catch {
    // An accountant can read reports but not the member list.
    try {
      return (await caller.operator.dashboard()).organization;
    } catch {
      return undefined;
    }
  }
}

/**
 * Everything a `(next)` page needs to know about who is here: the person,
 * the organisation, what they may do, and whether Ask Duna can run. Cached
 * per request, so a page and the shell share one read. See
 * docs/design/hq-shell.md.
 *
 * The switcher's list of organisations and the club's logos are NOT read
 * here: only the shell draws them, the shell stays mounted between pages,
 * and reading them cost every navigation a call to the identity service
 * and another to the brand. They are `getHqShellSession()`'s.
 */
export const getHqSession = cache(async (): Promise<ShellSession> => {
  const { actor } = await getServerContext();
  const authConfigured = isWorkOSAuthKitConfigured();
  const roles = actor?.roles ?? [];
  const operator =
    Boolean(actor?.organizationId) &&
    roles.some((role) => (hqOperatorRoles as readonly string[]).includes(role));
  const organization = operator ? await loadOrganization() : undefined;
  const askDuna: ShellSession["askDuna"] = !actor
    ? "signed-out"
    : actor.isDemo
      ? operator && (await demoAskFixtureRequested())
        ? "ready"
        : "demo"
      : !operator
        ? "no-access"
        : !hasDunaAiGatewayCredential() || !hasAskDunaSessionSecret()
          ? "not-configured"
          : "ready";
  return {
    authConfigured,
    demo: actor?.isDemo ?? !authConfigured,
    person: actor
      ? { id: actor.personId, displayName: actor.displayName }
      : undefined,
    roles,
    roleLabel: hqRoleLabel(roles),
    scopes: actor?.scopes ?? [],
    access: operator && organization ? "operator" : actor ? "denied" : "none",
    organization: organization
      ? {
          id: organization.id,
          name: organization.name,
          plan: organization.plan,
          timezone: organization.timezone,
          stripeStatus: organization.stripeStatus,
          countryCode: organization.countryCode,
        }
      : undefined,
    workspaces: [],
    currentWorkspaceId: undefined,
    askDuna,
  };
});

/**
 * The session as the shell draws it: `getHqSession()` plus the club's logos
 * for the sidebar and the organisations the person can switch to. Read once
 * per full page load (the layout is not rendered again when a page changes),
 * beside the session's own reads, never after them.
 */
export const getHqShellSession = cache(async (): Promise<ShellSession> => {
  const { actor } = await getServerContext();
  const operator =
    Boolean(actor?.organizationId) &&
    (actor?.roles ?? []).some((role) =>
      (hqOperatorRoles as readonly string[]).includes(role),
    );
  const [session, brand, workspaces, demoClub, jar] = await Promise.all([
    getHqSession(),
    // The club's logos for the sidebar; without them it shows the monogram.
    operator
      ? getServerCaller()
          .then((caller) => caller.operator.brand.identity())
          .catch(() => undefined)
      : Promise.resolve(undefined),
    isWorkOSAuthKitConfigured()
      ? loadWorkspaceOptions().catch((error: unknown) => {
          log.warn("hq.shell.workspaces_unavailable", {
            error: error instanceof Error ? error.name : "unknown",
          });
          return { organizations: [], currentOrganizationId: undefined };
        })
      : Promise.resolve({
          organizations: [],
          currentOrganizationId: undefined,
        }),
    // The person's demo club (signed in, connected): for the switcher, the
    // banner and the "Building your demo club" state.
    actor && !actor.isDemo && isWorkOSAuthKitConfigured()
      ? getServerCaller()
          .then((caller) => caller.demo.status())
          .catch(() => null)
      : Promise.resolve(null),
    cookies(),
  ]);
  const selected = jar.get(DUNA_ORGANIZATION_CONTEXT_COOKIE)?.value;
  const inDemo = Boolean(demoClub && selected === demoClub.organizationId);
  return {
    ...session,
    ...(session.organization && brand
      ? { brand: { color: brand.color, logos: brand.logos } }
      : {}),
    workspaces: workspaces.organizations,
    // In the demo club, the identity provider's organization is not current.
    currentWorkspaceId: inDemo ? undefined : workspaces.currentOrganizationId,
    ...(demoClub
      ? {
          demoClub: {
            id: demoClub.organizationId,
            name: demoClub.name,
            state: demoClub.state,
            current: inDemo,
          },
        }
      : {}),
  };
});

/** Whether the session holds a permission scope (`*` holds every scope). */
export function hasScope(session: ShellSession, scope: string): boolean {
  return session.scopes.includes("*") || session.scopes.includes(scope);
}
