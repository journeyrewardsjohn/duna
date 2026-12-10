import type { PersonRole } from "@duna/core";
import { demoOrganization, demoPlayer } from "@duna/core/demo";
import {
  adminRoles,
  getDatabase,
  guardianships,
  isDatabaseConfigured,
  organizationMemberships,
  organizations,
  people,
  playerSourceConnections,
} from "@duna/db";
import { log } from "@duna/observability";
import { WorkOS, type User } from "@workos-inc/node";
import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import {
  createRemoteJWKSet,
  decodeJwt,
  jwtVerify,
  type JWTPayload,
} from "jose";
import {
  isWorkOSConfigured,
  resolveWorkOSCredentials,
} from "./workos-environment";
import { ensurePredictionCreditAccount } from "./prediction-market";
import { currentAgeBand } from "./age-band";
import { scopesForRoles } from "./role-scopes";

export { scopesForRoles };
import { requestedDemoPersonaRoles } from "./demo-persona";
import { isSiteSessionActive } from "./services/connect/service";
import {
  isConnectConfigured,
  looksLikeSiteAccessToken,
  verifySiteAccessToken,
} from "./services/connect/tokens";

export type ApiAgeBand = "unknown" | "under-13" | "teen" | "adult";

export interface ApiActor {
  readonly personId: string;
  readonly displayName: string;
  readonly roles: readonly PersonRole[];
  readonly organizationId?: string;
  readonly scopes: readonly string[];
  readonly ageBand: ApiAgeBand;
  readonly isDemo: boolean;
  /**
   * Set only for a call made with a club website's site token (Duna
   * Connect). The organization is fixed to the token's; ../auth.ts allows
   * such a call only the procedures in ./services/connect/site-gate.ts.
   */
  readonly siteSession?: {
    readonly organizationId: string;
    readonly origin: string;
    readonly sessionId: string;
  };
  /**
   * Set only while a real HQ user views duna.coach as one of their demo
   * club's sample people (services/demo-view-as). The actor is the sample
   * person; ../auth.ts holds such a call to the demo club and refuses
   * account, sign-in, device, messaging and real-money procedures.
   */
  readonly viewAs?: {
    readonly realPersonId: string;
    readonly organizationId: string;
    readonly expiresAt: string;
  };
}

export interface ApiContext {
  readonly actor?: ApiActor;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly now: Date;
}

export const DUNA_ORGANIZATION_CONTEXT_COOKIE = "duna-organization-context";
// This bootstrap identity can establish the first durable Super Admin grant.
// Every subsequent platform role is stored and audited in Duna rather than
// being inferred from a deploy variable or identity-provider metadata.
const DUNA_SUPER_ADMIN_EMAIL = "john@beachelite.org";
// Owner decision 2026-12-10: for now, every verified @duna.coach address is a
// Super Admin. The grant is persisted in `admin_roles`, so removing this rule
// later does not revoke grants already made; revoke those in Admin › People.
const DUNA_SUPER_ADMIN_DOMAIN = "@duna.coach";

/**
 * The platform role a sign-in bootstraps, before persisted roles are read.
 * The domain rule needs a verified address: an unverified sign-up must never
 * become a Super Admin by typing a Duna address.
 */
export function bootstrapPlatformRole(input: {
  readonly email: string;
  readonly emailVerified: boolean;
  readonly metadataRole?: unknown;
  readonly configuredAdminEmails?: string;
}): "super-admin" | "admin" | undefined {
  const email = input.email.trim().toLowerCase();
  if (email === DUNA_SUPER_ADMIN_EMAIL) return "super-admin";
  if (
    input.emailVerified &&
    email.endsWith(DUNA_SUPER_ADMIN_DOMAIN) &&
    email.length > DUNA_SUPER_ADMIN_DOMAIN.length
  ) {
    return "super-admin";
  }
  const configuredAdmins = new Set(
    (input.configuredAdminEmails ?? "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
  if (
    input.metadataRole === "admin" ||
    (email && configuredAdmins.has(email))
  ) {
    return "admin";
  }
  return undefined;
}

export function activeOrganizationIdFromCookie(
  cookieHeader: string | null | undefined,
): string | undefined {
  const encoded = cookieHeader
    ?.split(";")
    .map((part) => part.trim().split("="))
    .find(([name]) => name === DUNA_ORGANIZATION_CONTEXT_COOKIE)?.[1];
  if (!encoded) return undefined;
  try {
    const value = decodeURIComponent(encoded);
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

interface ApiContextInput {
  readonly requestId?: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly now?: Date;
  /**
   * Duna Connect: accept a club website's site token. Only the tRPC route
   * (`apps/web/app/api/trpc`) sets this; everywhere else (MCP, Ask Duna,
   * uploads, messaging, HQ) a site token is anonymous.
   */
  readonly acceptSiteTokens?: boolean;
}

export function createDemoActor(
  roles: readonly PersonRole[] = ["player", "manager"],
): ApiActor {
  return {
    personId: demoPlayer.id,
    displayName: demoPlayer.displayName,
    roles,
    organizationId: demoOrganization.id,
    scopes: scopesForRoles(roles),
    ageBand: "adult",
    isDemo: true,
  };
}

export function createApiContext(input?: {
  readonly actor?: ApiActor;
  readonly requestId?: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly now?: Date;
  readonly useDemoActor?: boolean;
}): ApiContext {
  const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE !== "false";
  return {
    actor:
      input?.actor ??
      (demoMode && input?.useDemoActor !== false
        ? createDemoActor()
        : undefined),
    requestId: input?.requestId ?? crypto.randomUUID(),
    ipAddress: input?.ipAddress,
    userAgent: input?.userAgent,
    now: input?.now ?? new Date(),
  };
}

let workosClient: WorkOS | undefined;
let workosJwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let workosJwksClientId: string | undefined;

export interface WorkOSAccessTokenClaims extends JWTPayload {
  readonly client_id?: string;
  readonly org_id?: string;
  readonly role?: string;
  readonly roles?: string[];
}

export function isWorkOSAccessTokenForClient(
  claims: WorkOSAccessTokenClaims,
  clientId: string,
): claims is WorkOSAccessTokenClaims & { readonly sub: string } {
  return Boolean(claims.sub && claims.client_id === clientId);
}

function getWorkOSClient(): WorkOS {
  const credentials = resolveWorkOSCredentials();
  if (!credentials) {
    throw new Error("WorkOS credentials are not configured");
  }
  workosClient ??= new WorkOS(credentials.apiKey, {
    appInfo: { name: "duna", version: "0.1.0" },
  });
  return workosClient;
}

function getWorkOSJwks(client: WorkOS, clientId: string) {
  if (!workosJwks || workosJwksClientId !== clientId) {
    workosJwks = createRemoteJWKSet(
      new URL(client.userManagement.getJwksUrl(clientId)),
    );
    workosJwksClientId = clientId;
  }
  return workosJwks;
}

export async function verifyWorkOSAccessToken(
  token: string,
): Promise<WorkOSAccessTokenClaims & { readonly sub: string }> {
  const credentials = resolveWorkOSCredentials();
  if (!credentials) throw new Error("WorkOS credentials are not configured");
  const client = getWorkOSClient();
  const { payload } = await jwtVerify(
    token,
    getWorkOSJwks(client, credentials.clientId),
  );
  const claims = payload as WorkOSAccessTokenClaims;
  if (!isWorkOSAccessTokenForClient(claims, credentials.clientId)) {
    throw new Error("WorkOS access token is invalid");
  }
  return claims;
}

export function workOSAccessTokenExpiresAt(token: string): number {
  try {
    const expiration = decodeJwt(token).exp;
    return typeof expiration === "number" ? expiration * 1_000 : Date.now();
  } catch {
    return Date.now();
  }
}

function safeHandle(input: {
  readonly email?: string | null;
  readonly firstName?: string | null;
  readonly lastName?: string | null;
  readonly userId: string;
}): string {
  const base = (
    [input.firstName, input.lastName].filter(Boolean).join("-") ||
    input.email?.split("@")[0] ||
    "player"
  )
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/(^-|-$)/g, "")
    .slice(0, 36);
  const suffix = input.userId.replaceAll(/[^a-zA-Z0-9]/g, "").slice(-8);
  return `${base || "player"}-${suffix}`.slice(0, 48);
}

export async function resolveWorkOSPerson(user: User) {
  const database = getDatabase();
  let person = await database.query.people.findFirst({
    where: eq(people.workosUserId, user.id),
  });
  if (person) return person;

  if (user.externalId) {
    person = await database.query.people.findFirst({
      where: eq(people.id, user.externalId),
    });
  }
  if (!person) {
    [person] = await database
      .select()
      .from(people)
      .where(sql`lower(${people.email}) = ${user.email.toLowerCase()}`)
      .limit(1);
  }
  const displayName =
    [user.firstName, user.lastName].filter(Boolean).join(" ") ||
    user.name ||
    "Duna player";
  if (person) {
    await database
      .update(people)
      .set({
        workosUserId: user.id,
        email: user.email,
        givenName: user.firstName,
        familyName: user.lastName,
        displayName,
        avatarUrl: user.profilePictureUrl,
      })
      .where(eq(people.id, person.id));
  } else {
    await database
      .insert(people)
      .values({
        workosUserId: user.id,
        email: user.email,
        givenName: user.firstName,
        familyName: user.lastName,
        displayName,
        avatarUrl: user.profilePictureUrl,
        handle: safeHandle({
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          userId: user.id,
        }),
        ageBand: "unknown",
        profileVisibility: "private",
      })
      .onConflictDoNothing();
  }
  person = await database.query.people.findFirst({
    where: eq(people.workosUserId, user.id),
  });
  if (!person) throw new Error("WorkOS identity could not be synchronized");
  await ensurePredictionCreditAccount({ personId: person.id });
  return person;
}

export function organizationSlug(name: string, organizationId: string): string {
  const base = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/(^-|-$)/g, "")
    .slice(0, 48);
  const suffix = organizationId.replaceAll(/[^a-zA-Z0-9]/g, "").slice(-8);
  return `${base || "club"}-${suffix}`.slice(0, 64);
}

async function resolveWorkOSOrganization(
  client: WorkOS,
  workosOrganizationId: string,
) {
  const database = getDatabase();
  let organization = await database.query.organizations.findFirst({
    where: eq(organizations.workosOrganizationId, workosOrganizationId),
  });
  if (organization) return organization;

  const workosOrganization =
    await client.organizations.getOrganization(workosOrganizationId);
  if (workosOrganization.externalId) {
    organization = await database.query.organizations.findFirst({
      where: eq(organizations.id, workosOrganization.externalId),
    });
  }
  if (organization) {
    await database
      .update(organizations)
      .set({
        workosOrganizationId,
        name: workosOrganization.name,
      })
      .where(eq(organizations.id, organization.id));
  } else {
    await database
      .insert(organizations)
      .values({
        workosOrganizationId,
        slug: organizationSlug(workosOrganization.name, workosOrganizationId),
        name: workosOrganization.name,
        plan: "coach",
        marketLaunchEnabled: false,
      })
      .onConflictDoNothing();
  }
  organization = await database.query.organizations.findFirst({
    where: eq(organizations.workosOrganizationId, workosOrganizationId),
  });
  if (!organization) {
    throw new Error("WorkOS organization could not be synchronized");
  }
  return organization;
}

async function resolveWorkOSActor(input: {
  readonly client: WorkOS;
  readonly user: User;
  readonly workosOrganizationId?: string | null;
  readonly workosOrganizationRole?: string | null;
  readonly workosOrganizationRoles?: readonly string[] | null;
  readonly dunaOrganizationId?: string;
}): Promise<ApiActor> {
  if (!isDatabaseConfigured()) {
    throw new Error("WorkOS authentication requires DATABASE_URL");
  }
  const database = getDatabase();
  const person = await resolveWorkOSPerson(input.user);
  const now = new Date();
  const platformRole = bootstrapPlatformRole({
    email: input.user.email,
    emailVerified: input.user.emailVerified,
    metadataRole: input.user.metadata.dunaRole,
    configuredAdminEmails: process.env.DUNA_ADMIN_EMAILS,
  });
  const activeMemberships = (organizationId: string) =>
    database
      .select()
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.personId, person.id),
          eq(organizationMemberships.active, true),
        ),
      );
  // Every signed-in request passes through here, and each statement is a
  // round trip to the primary. Nothing below depends on anything but the
  // person, so the five reads and writes travel together instead of one
  // after another (they were five to seven sequential round trips).
  const [
    ,
    platformRoleRows,
    resolvedWorkosOrganization,
    selectedOrganization,
    guardianshipRows,
  ] = await Promise.all([
    // Activity is intentionally coarse: it makes linked profile refreshes
    // more useful without turning every authenticated request into a write.
    database
      .update(playerSourceConnections)
      .set({ lastDunaActivityAt: now, updatedAt: now })
      .where(
        and(
          eq(playerSourceConnections.personId, person.id),
          or(
            isNull(playerSourceConnections.lastDunaActivityAt),
            lte(
              playerSourceConnections.lastDunaActivityAt,
              new Date(now.getTime() - 60 * 60 * 1_000),
            ),
          ),
        ),
      ),
    // A configured platform role is granted before the roles are read.
    (async () => {
      if (platformRole) {
        await database
          .insert(adminRoles)
          .values({
            personId: person.id,
            role: platformRole,
            scopes: [],
            grantedByPersonId: person.id,
          })
          .onConflictDoNothing();
      }
      return database
        .select()
        .from(adminRoles)
        .where(eq(adminRoles.personId, person.id));
    })(),
    input.workosOrganizationId
      ? resolveWorkOSOrganization(input.client, input.workosOrganizationId)
      : Promise.resolve(undefined),
    input.dunaOrganizationId
      ? database
          .select({ organization: organizations })
          .from(organizations)
          .innerJoin(
            organizationMemberships,
            eq(organizationMemberships.organizationId, organizations.id),
          )
          .where(
            and(
              eq(organizations.id, input.dunaOrganizationId),
              isNull(organizations.systemKey),
              eq(organizationMemberships.personId, person.id),
              eq(organizationMemberships.active, true),
            ),
          )
          .limit(1)
          .then((rows) => rows[0]?.organization)
      : Promise.resolve(undefined),
    database
      .select({ minorId: guardianships.minorId })
      .from(guardianships)
      .where(
        and(
          eq(guardianships.guardianId, person.id),
          inArray(guardianships.reviewStatus, ["pending", "verified"]),
        ),
      ),
  ]);
  // The Duna platform workspace is strictly an identity-management boundary.
  // It must never become a tenant context, even if WorkOS issues a session for
  // that organization while an administrator is being provisioned.
  const workosOrganization = resolvedWorkosOrganization?.systemKey
    ? undefined
    : resolvedWorkosOrganization;

  const workosRoleCandidates = [
    input.workosOrganizationRole,
    ...(input.workosOrganizationRoles ?? []),
  ]
    .filter((role): role is string => Boolean(role))
    .map((role) => role.replace(/^org:/, ""));
  const organizationRoleByWorkOSRole: Readonly<
    Record<
      string,
      | "owner"
      | "manager"
      | "coach"
      | "front-desk"
      | "scorekeeper"
      | "accountant"
    >
  > = {
    // WorkOS can establish a linked organization context, but it must never
    // mint a second Duna Owner. Duna ownership starts at HQ provisioning and
    // moves only through the explicit Owner-transfer workflow.
    admin: "manager",
    owner: "manager",
    manager: "manager",
    coach: "coach",
    member: "coach",
    "front-desk": "front-desk",
    scorekeeper: "scorekeeper",
    accountant: "accountant",
  };
  const organizationRole = workosRoleCandidates
    .map((role) => organizationRoleByWorkOSRole[role])
    .find(Boolean);
  const organization = selectedOrganization ?? workosOrganization;

  // A persisted Duna membership is authoritative. Do not let a provider-default
  // WorkOS role add a second local role (which could broaden an accountant or
  // front-desk user's permissions on their next sign-in). The membership rows
  // that answer that question are the ones the roles are built from, so they
  // are read once; only a first sign-in (the insert) reads them again.
  let membershipRows: Awaited<ReturnType<typeof activeMemberships>> = [];
  if (workosOrganization && organizationRole) {
    const [workosRows, selectedRows] = await Promise.all([
      activeMemberships(workosOrganization.id),
      organization && organization.id !== workosOrganization.id
        ? activeMemberships(organization.id)
        : Promise.resolve(undefined),
    ]);
    if (workosRows.length === 0) {
      await database
        .insert(organizationMemberships)
        .values({
          organizationId: workosOrganization.id,
          personId: person.id,
          role: organizationRole,
          scopes: [],
        })
        .onConflictDoNothing();
    }
    membershipRows =
      selectedRows ??
      (workosRows.length > 0
        ? workosRows
        : await activeMemberships(workosOrganization.id));
  } else if (organization) {
    membershipRows = await activeMemberships(organization.id);
  }
  const roles = new Set<PersonRole>(["player"]);
  if (guardianshipRows.length > 0) roles.add("guardian");
  for (const membership of membershipRows) roles.add(membership.role);
  for (const platformRole of platformRoleRows) {
    if (platformRole.role === "admin" || platformRole.role === "super-admin") {
      roles.add(platformRole.role);
    }
  }
  const customScopes = [
    ...membershipRows.flatMap((membership) => membership.scopes),
    ...platformRoleRows.flatMap((platformRole) => platformRole.scopes),
  ];
  return {
    personId: person.id,
    displayName: person.displayName,
    roles: [...roles],
    organizationId: organization?.id,
    scopes: [...new Set([...scopesForRoles([...roles]), ...customScopes])],
    // Recomputed from the birth date on every request; the stored band is
    // written once and goes stale on birthdays (see ./age-band.ts).
    ageBand: currentAgeBand(person, new Date()),
    isDemo: false,
  };
}

export async function createApiContextFromRequest(
  request: Request,
  input?: ApiContextInput,
): Promise<ApiContext> {
  const base = {
    requestId: input?.requestId,
    ipAddress: input?.ipAddress,
    userAgent: input?.userAgent,
    now: input?.now,
  };
  // Duna Connect: a bearer that claims to be a Duna site token never goes to
  // the WorkOS path. It is verified here or the request is anonymous.
  const bearer = request.headers.get("authorization");
  const token = bearer?.startsWith("Bearer ")
    ? bearer.slice("Bearer ".length)
    : undefined;
  if (token && looksLikeSiteAccessToken(token)) {
    if (!input?.acceptSiteTokens) {
      log.info("connect.token.refused_surface", { requestId: base.requestId });
      return createApiContext({ ...base, useDemoActor: false });
    }
    const actor = await resolveSiteActor(token, base.now ?? new Date()).catch(
      (error: unknown) => {
        log.info("connect.token.unauthenticated", {
          requestId: base.requestId,
          reason: error instanceof Error ? error.name : "unknown",
        });
        return undefined;
      },
    );
    return createApiContext({ ...base, actor, useDemoActor: false });
  }

  const credentials = resolveWorkOSCredentials();
  if (!credentials) {
    // Test-only persona switch (Q0): see ./demo-persona.ts for its gates.
    const personaRoles = requestedDemoPersonaRoles(
      request.headers.get("cookie"),
    );
    if (personaRoles === undefined) return createApiContext(base);
    return personaRoles.length === 0
      ? createApiContext({ ...base, useDemoActor: false })
      : createApiContext({ ...base, actor: createDemoActor(personaRoles) });
  }

  try {
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return createApiContext({ ...base, useDemoActor: false });
    }
    const client = getWorkOSClient();
    const claims = await verifyWorkOSAccessToken(
      authorization.slice("Bearer ".length),
    );
    const user = await client.userManagement.getUser(claims.sub);
    const actor = await resolveWorkOSActor({
      client,
      user,
      workosOrganizationId: claims.org_id,
      workosOrganizationRole: claims.role,
      workosOrganizationRoles: claims.roles,
      dunaOrganizationId: activeOrganizationIdFromCookie(
        request.headers.get("cookie"),
      ),
    });
    return createApiContext({ ...base, actor, useDemoActor: false });
  } catch (error) {
    log.warn("auth.request.unauthenticated", {
      requestId: base.requestId,
      error,
    });
    return createApiContext({ ...base, useDemoActor: false });
  }
}

export async function createApiContextFromWorkOSSession(
  session: {
    readonly user?: User | null;
    readonly organizationId?: string | null;
    readonly role?: string | null;
    readonly roles?: readonly string[] | null;
    readonly dunaOrganizationId?: string;
  },
  input?: ApiContextInput,
): Promise<ApiContext> {
  const base = {
    requestId: input?.requestId,
    ipAddress: input?.ipAddress,
    userAgent: input?.userAgent,
    now: input?.now,
  };
  if (!session.user || !isWorkOSConfigured()) {
    return createApiContext({ ...base, useDemoActor: false });
  }
  const actor = await resolveWorkOSActor({
    client: getWorkOSClient(),
    user: session.user,
    workosOrganizationId: session.organizationId,
    workosOrganizationRole: session.role,
    workosOrganizationRoles: session.roles,
    dunaOrganizationId: session.dunaOrganizationId,
  });
  return createApiContext({ ...base, actor, useDemoActor: false });
}

/**
 * Duna Connect: the actor for a club website's site token. The person is the
 * token's; the organization is fixed to the token's; roles are only player
 * (and guardian, for their own dependents), never a staff or platform role.
 * A revoked, idle-expired or origin-removed session is anonymous.
 */
export async function resolveSiteActor(
  token: string,
  now: Date,
): Promise<ApiActor | undefined> {
  if (!isDatabaseConfigured() || !isConnectConfigured()) return undefined;
  const claims = await verifySiteAccessToken(token, now);
  if (!(await isSiteSessionActive(claims, now))) return undefined;
  const database = getDatabase();
  const person = await database.query.people.findFirst({
    where: eq(people.id, claims.personId),
  });
  if (!person) return undefined;
  const guardianshipRows = await database
    .select({ minorId: guardianships.minorId })
    .from(guardianships)
    .where(
      and(
        eq(guardianships.guardianId, person.id),
        inArray(guardianships.reviewStatus, ["pending", "verified"]),
      ),
    )
    .limit(1);
  const roles: PersonRole[] =
    guardianshipRows.length > 0 ? ["player", "guardian"] : ["player"];
  return {
    personId: person.id,
    displayName: person.displayName,
    roles,
    organizationId: claims.organizationId,
    scopes: scopesForRoles(roles),
    ageBand: currentAgeBand(person, now),
    isDemo: false,
    siteSession: {
      organizationId: claims.organizationId,
      origin: claims.origin,
      sessionId: claims.sessionId,
    },
  };
}
