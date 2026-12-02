import "server-only";

import {
  type ConnectClient,
  hasActiveGrant,
  isConnectAvailable,
  issueAuthorizationCode,
  redirectWith,
  resolveConnectClient,
} from "@duna/api/connect";
import { consumeRateLimit } from "@duna/api/rate-limit";
import { log } from "@duna/observability";
import { getServerContext } from "@/lib/api";
import {
  type AuthorizeParams,
  authorizePath,
  parseAuthorizeParams,
} from "./authorize-request";
import { type HostedClub, loadHostedClub } from "./club-context";
import { backLinkFor } from "./hosted-model";

/**
 * Duna Connect authorize, decided on the server (CONNECT). Order matters:
 * every parameter, the organization and the exact `redirect_uri` are
 * checked BEFORE anything can send the browser to the club's site. Until
 * then every problem is a page on duna.coach.
 */
export type AuthorizeProblem =
  | "missing-parameter"
  | "malformed-parameter"
  | "unsupported-method"
  | "unknown-organization"
  | "unregistered-redirect"
  | "invalid-redirect"
  | "not-available"
  | "too-many-requests";

export type AuthorizeOutcome =
  | {
      readonly kind: "error";
      readonly problem: AuthorizeProblem;
      readonly parameter?: string;
      readonly club?: HostedClub;
    }
  | { readonly kind: "sign-in"; readonly href: string }
  | {
      readonly kind: "confirm";
      readonly params: AuthorizeParams;
      readonly client: ConnectClient;
      readonly club: HostedClub;
      readonly personName: string;
    }
  | { readonly kind: "redirect"; readonly href: string };

type Query = Parameters<typeof parseAuthorizeParams>[0];

async function withinLimit(key: string, now: Date): Promise<boolean> {
  const decision = await consumeRateLimit({
    key: `connect-authorize:${key}`,
    capacity: 60,
    refillPerMinute: 30,
    now,
  });
  return decision.allowed;
}

async function clubFor(
  slug: string,
  client?: ConnectClient,
): Promise<HostedClub | undefined> {
  const origin = client?.origin.origin;
  return loadHostedClub(
    slug,
    backLinkFor(origin, origin ? [origin] : []),
  ).catch(() => undefined);
}

/** Validates the request and resolves who and where; mints nothing. */
export async function evaluateAuthorize(
  query: Query,
  options: { readonly useRememberedApproval: boolean },
): Promise<AuthorizeOutcome> {
  const parsed = parseAuthorizeParams(query);
  if (!parsed.ok) {
    log.info("connect.authorize.refused", {
      problem: parsed.problem,
      parameter: parsed.parameter,
    });
    return {
      kind: "error",
      problem: parsed.problem,
      parameter: parsed.parameter,
    };
  }
  const { params } = parsed;
  if (!isConnectAvailable()) {
    return { kind: "error", problem: "not-available" };
  }
  const context = await getServerContext();
  if (
    !(await withinLimit(
      context.actor?.personId ?? context.ipAddress ?? "anonymous",
      context.now,
    ))
  ) {
    return { kind: "error", problem: "too-many-requests" };
  }
  const resolved = await resolveConnectClient({
    organizationSlug: params.organization,
    redirectUri: params.redirectUri,
  });
  if (!resolved.ok) {
    log.info("connect.authorize.refused", { problem: resolved.problem });
    return {
      kind: "error",
      problem: resolved.problem,
      // Themed for a real club; the "Back to" link never appears here,
      // because the redirect was not one the club listed.
      ...(resolved.problem === "unknown-organization"
        ? {}
        : { club: await clubFor(params.organization) }),
    };
  }
  const { client } = resolved;
  const actor = context.actor;
  if (!actor || actor.isDemo) {
    const back = authorizePath(params);
    const page = params.screenHint === "sign-up" ? "/sign-up" : "/sign-in";
    return {
      kind: "sign-in",
      href: `${page}?${new URLSearchParams({
        returnTo: back,
        organization: client.organization.name,
      }).toString()}`,
    };
  }
  if (
    options.useRememberedApproval &&
    (await hasActiveGrant({
      personId: actor.personId,
      organizationId: client.organization.id,
      originId: client.origin.id,
    }))
  ) {
    const code = await issueAuthorizationCode({
      personId: actor.personId,
      client,
      codeChallenge: params.codeChallenge,
      now: context.now,
    });
    log.info("connect.authorize.remembered", {
      organizationId: client.organization.id,
    });
    return {
      kind: "redirect",
      href: redirectWith(client.redirectUri, { code, state: params.state }),
    };
  }
  const club = (await clubFor(params.organization, client)) ?? {
    slug: client.organization.slug,
    view: { name: client.organization.name, themed: false, style: {} },
    back: backLinkFor(client.origin.origin, [client.origin.origin]),
  };
  return {
    kind: "confirm",
    params,
    client,
    club,
    personName: actor.displayName,
  };
}

/** "Continue": mints the code for the signed-in person and answers where to go. */
export async function continueAuthorize(
  query: Query,
): Promise<AuthorizeOutcome> {
  const outcome = await evaluateAuthorize(query, {
    useRememberedApproval: true,
  });
  if (outcome.kind !== "confirm") return outcome;
  const context = await getServerContext();
  const code = await issueAuthorizationCode({
    personId: context.actor!.personId,
    client: outcome.client,
    codeChallenge: outcome.params.codeChallenge,
    now: context.now,
  });
  log.info("connect.authorize.approved", {
    organizationId: outcome.client.organization.id,
  });
  return {
    kind: "redirect",
    href: redirectWith(outcome.client.redirectUri, {
      code,
      state: outcome.params.state,
    }),
  };
}

/** "Cancel": back to the site with `access_denied`, only to a listed origin. */
export async function cancelAuthorize(query: Query): Promise<AuthorizeOutcome> {
  const parsed = parseAuthorizeParams(query);
  if (!parsed.ok) {
    return {
      kind: "error",
      problem: parsed.problem,
      parameter: parsed.parameter,
    };
  }
  if (!isConnectAvailable()) return { kind: "error", problem: "not-available" };
  const resolved = await resolveConnectClient({
    organizationSlug: parsed.params.organization,
    redirectUri: parsed.params.redirectUri,
  });
  if (!resolved.ok) return { kind: "error", problem: resolved.problem };
  log.info("connect.authorize.cancelled", {
    organizationId: resolved.client.organization.id,
  });
  return {
    kind: "redirect",
    href: redirectWith(resolved.client.redirectUri, {
      error: "access_denied",
      state: parsed.params.state,
    }),
  };
}
