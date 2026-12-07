/**
 * View as a demo member (Demo club, PR 3): a real HQ user opens duna.coach as
 * one of their own demo club's sample people, in a new tab or in HQ's phone
 * preview. See docs/design/decisions.md ("Demo clubs").
 *
 * - ./grant.ts: the grant (an audit row) HQ starts and duna.coach checks.
 * - ./gate.ts: what a view-as call may do, enforced in ../../auth.ts.
 * - ./cookie.ts: the cookie and the preview's refresh message.
 */
import { getDatabase, guardianships, isDatabaseConfigured } from "@duna/db";
import { log } from "@duna/observability";
import { and, eq, inArray } from "drizzle-orm";
import { currentAgeBand } from "../../age-band";
import {
  createApiContext,
  type ApiActor,
  type ApiContext,
} from "../../context";
import { scopesForRoles } from "../../role-scopes";
import { viewAsTokenFromCookie } from "./cookie";
import { resolveViewAsGrant, type ViewAsGrant } from "./grant";

export * from "./cookie";
export {
  resolveViewAsGrant,
  startViewAs,
  ViewAsError,
  VIEW_AS_AUDIT_ACTION,
} from "./grant";
export { listDemoPeople, type DemoPersona } from "./personas";

/** The sample person as an actor: player (and guardian of their juniors). */
export async function viewAsActor(
  grant: ViewAsGrant,
  now: Date,
): Promise<ApiActor> {
  const guardian = await getDatabase()
    .select({ minorId: guardianships.minorId })
    .from(guardianships)
    .where(
      and(
        eq(guardianships.guardianId, grant.person.id),
        inArray(guardianships.reviewStatus, ["pending", "verified"]),
      ),
    )
    .limit(1);
  const roles: ApiActor["roles"] =
    guardian.length > 0 ? ["player", "guardian"] : ["player"];
  return {
    personId: grant.person.id,
    displayName: grant.person.displayName,
    roles,
    organizationId: grant.organizationId,
    scopes: scopesForRoles(roles),
    ageBand: currentAgeBand(grant.person, now),
    isDemo: false,
    viewAs: {
      realPersonId: grant.realPersonId,
      organizationId: grant.organizationId,
      expiresAt: grant.expiresAt.toISOString(),
    },
  };
}

/**
 * The context for a duna.coach request that carries a view-as cookie, or
 * undefined when there is none or it no longer holds (the caller then
 * resolves the request as usual). Only the web app's server context reads
 * the cookie: `/api/trpc` and every other surface ignore it.
 */
export async function createApiContextFromViewAsCookie(
  cookieHeader: string | null | undefined,
  input: {
    readonly requestId?: string;
    readonly ipAddress?: string;
    readonly userAgent?: string;
    readonly now?: Date;
  },
): Promise<ApiContext | undefined> {
  const token = viewAsTokenFromCookie(cookieHeader);
  if (!token || !isDatabaseConfigured()) return undefined;
  const now = input.now ?? new Date();
  try {
    const grant = await resolveViewAsGrant(token, now);
    if (!grant) {
      log.info("demo.view_as.cookie_refused", { requestId: input.requestId });
      return undefined;
    }
    return createApiContext({
      ...input,
      now,
      actor: await viewAsActor(grant, now),
      useDemoActor: false,
    });
  } catch (error) {
    log.warn("demo.view_as.cookie_failed", {
      requestId: input.requestId,
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}
