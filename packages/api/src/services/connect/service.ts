/**
 * Duna Connect (CONNECT): the database side of "Sign in with Duna" for a
 * club's own website (docs/product/connect.md). Every read and write here
 * is on the primary (`getDatabase()`): authentication, codes, refresh
 * rotation and revocation never read a replica.
 *
 * Logs carry ids and outcomes only: never a code, a refresh token, an
 * access token or a PKCE verifier.
 */
import {
  auditLog,
  CONNECT_MAX_ORIGINS_PER_ORGANIZATION,
  connectAuthorizationCodes,
  connectRefreshTokens,
  connectSiteGrants,
  connectSiteOrigins,
  connectSiteSessions,
  getDatabase,
  organizations,
  people,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { publicTenantCondition } from "../../demo-workspaces";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import {
  normalizeSiteOrigin,
  originHost,
  parseRedirectUri,
  type OriginRefusal,
} from "./origins";
import {
  AUTHORIZATION_CODE_SECONDS,
  OPAQUE_SECRET_PATTERN,
  PKCE_CHALLENGE_PATTERN,
  pkceMatches,
  randomSecret,
  safeEqual,
  sha256Hex,
  signSiteAccessToken,
  SITE_SESSION_IDLE_DAYS,
  type SiteTokenClaims,
} from "./tokens";

const DAY = 86_400_000;

// ---------- Errors ----------

export type ConnectOriginErrorCode =
  "ORIGIN_INVALID" | "ORIGIN_DUPLICATE" | "ORIGIN_LIMIT" | "ORIGIN_NOT_FOUND";

export class ConnectOriginError extends Error {
  constructor(
    readonly code: ConnectOriginErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ConnectOriginError";
  }
}

const refusalWords: Record<OriginRefusal, string> = {
  malformed: "Enter the website's address, like https://yourclub.com.",
  scheme:
    "The address must start with https:// (http:// only for localhost or 127.0.0.1 with a port, while testing).",
  credentials: "The address can't contain a user name or password.",
  path: "Enter only the website's address, without a page path, ? or #.",
  "duna-host": "This is a Duna address. Enter your club's own website.",
  host: "Enter a website name like yourclub.com, not an IP address or a wildcard.",
};

/** OAuth-style errors the token and revoke endpoints answer. */
export type ConnectGrantErrorCode =
  | "invalid_request"
  | "invalid_grant"
  | "unsupported_grant_type"
  | "temporarily_unavailable";

export class ConnectGrantError extends Error {
  constructor(
    readonly code: ConnectGrantErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ConnectGrantError";
  }
}

// ---------- Allowed site origins (operators) ----------

export interface ConnectSiteOriginRow {
  readonly id: string;
  readonly origin: string;
  readonly host: string;
  readonly addedAt: string;
  readonly addedBy?: string;
  /** Members with a live session from this site now. */
  readonly signedInMembers: number;
}

export async function listSiteOrigins(
  organizationId: string,
  now: Date,
): Promise<readonly ConnectSiteOriginRow[]> {
  const database = getDatabase();
  const rows = await database
    .select({
      id: connectSiteOrigins.id,
      origin: connectSiteOrigins.origin,
      addedAt: connectSiteOrigins.addedAt,
      addedBy: people.displayName,
    })
    .from(connectSiteOrigins)
    .leftJoin(people, eq(people.id, connectSiteOrigins.addedByPersonId))
    .where(
      and(
        eq(connectSiteOrigins.organizationId, organizationId),
        isNull(connectSiteOrigins.removedAt),
      ),
    )
    .orderBy(connectSiteOrigins.addedAt);
  const counts = rows.length
    ? await database
        .select({
          originId: connectSiteSessions.originId,
          members: sql<number>`count(distinct ${connectSiteSessions.personId})::int`,
        })
        .from(connectSiteSessions)
        .where(
          and(
            inArray(
              connectSiteSessions.originId,
              rows.map((row) => row.id),
            ),
            isNull(connectSiteSessions.revokedAt),
            gt(connectSiteSessions.expiresAt, now),
          ),
        )
        .groupBy(connectSiteSessions.originId)
    : [];
  const byOrigin = new Map(counts.map((row) => [row.originId, row.members]));
  return rows.map((row) => ({
    id: row.id,
    origin: row.origin,
    host: originHost(row.origin),
    addedAt: row.addedAt.toISOString(),
    ...(row.addedBy ? { addedBy: row.addedBy } : {}),
    signedInMembers: Number(byOrigin.get(row.id) ?? 0),
  }));
}

interface OperatorWrite {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

export async function addSiteOrigin(
  input: OperatorWrite & { readonly origin: string },
): Promise<{ readonly id: string; readonly origin: string }> {
  const checked = normalizeSiteOrigin(input.origin);
  if (!checked.ok) {
    throw new ConnectOriginError(
      "ORIGIN_INVALID",
      refusalWords[checked.reason],
    );
  }
  const database = getDatabase();
  const live = await database
    .select({ id: connectSiteOrigins.id, origin: connectSiteOrigins.origin })
    .from(connectSiteOrigins)
    .where(
      and(
        eq(connectSiteOrigins.organizationId, input.organizationId),
        isNull(connectSiteOrigins.removedAt),
      ),
    );
  if (live.some((row) => row.origin === checked.origin)) {
    throw new ConnectOriginError(
      "ORIGIN_DUPLICATE",
      `${checked.origin} is already on the list.`,
    );
  }
  if (live.length >= CONNECT_MAX_ORIGINS_PER_ORGANIZATION) {
    throw new ConnectOriginError(
      "ORIGIN_LIMIT",
      `A club can list up to ${CONNECT_MAX_ORIGINS_PER_ORGANIZATION} website addresses. Remove one first.`,
    );
  }
  const id = crypto.randomUUID();
  await database.batch([
    database.insert(connectSiteOrigins).values({
      id,
      organizationId: input.organizationId,
      origin: checked.origin,
      addedByPersonId: input.actor.personId,
      addedAt: input.now,
      updatedAt: input.now,
    }),
    database.insert(auditLog).values({
      organizationId: input.organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "connect.site_origin_added",
      entityType: "connect-site-origin",
      entityId: id,
      afterHash: stableHash({ origin: checked.origin }),
      reason: `Allowed ${checked.origin} to receive Duna sign-in for members.`,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  log.info("connect.origin.added", {
    organizationId: input.organizationId,
    originId: id,
  });
  return { id, origin: checked.origin };
}

/** Takes the origin off the list and signs every member out of it. */
export async function removeSiteOrigin(
  input: OperatorWrite & { readonly originId: string },
): Promise<{ readonly id: string; readonly origin: string }> {
  const database = getDatabase();
  const row = await database.query.connectSiteOrigins.findFirst({
    where: and(
      eq(connectSiteOrigins.id, input.originId),
      eq(connectSiteOrigins.organizationId, input.organizationId),
      isNull(connectSiteOrigins.removedAt),
    ),
  });
  if (!row) {
    throw new ConnectOriginError(
      "ORIGIN_NOT_FOUND",
      "That website address is not on the list.",
    );
  }
  await database.batch([
    database
      .update(connectSiteOrigins)
      .set({
        removedAt: input.now,
        removedByPersonId: input.actor.personId,
        updatedAt: input.now,
      })
      .where(eq(connectSiteOrigins.id, row.id)),
    database
      .update(connectSiteGrants)
      .set({ revokedAt: input.now, revokedReason: "origin-removed" })
      .where(
        and(
          eq(connectSiteGrants.originId, row.id),
          isNull(connectSiteGrants.revokedAt),
        ),
      ),
    database
      .update(connectSiteSessions)
      .set({ revokedAt: input.now, revokedReason: "origin-removed" })
      .where(
        and(
          eq(connectSiteSessions.originId, row.id),
          isNull(connectSiteSessions.revokedAt),
        ),
      ),
    database.insert(auditLog).values({
      organizationId: input.organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "connect.site_origin_removed",
      entityType: "connect-site-origin",
      entityId: row.id,
      beforeHash: stableHash({ origin: row.origin }),
      reason: `Removed ${row.origin}; its members' site sessions were signed out.`,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  log.info("connect.origin.removed", {
    organizationId: input.organizationId,
    originId: row.id,
  });
  return { id: row.id, origin: row.origin };
}

// ---------- Authorize ----------

export type ConnectRequestProblem =
  "unknown-organization" | "unregistered-redirect" | "invalid-redirect";

export interface ConnectClient {
  readonly organization: {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
  };
  readonly origin: { readonly id: string; readonly origin: string };
  /** The exact redirect URI as parsed (the one a code is bound to). */
  readonly redirectUri: string;
}

/**
 * Resolves an authorize request's organization and `redirect_uri`. Nothing
 * redirects off duna.coach unless this answers `ok`.
 */
export async function resolveConnectClient(input: {
  readonly organizationSlug: string;
  readonly redirectUri: string;
}): Promise<
  | { readonly ok: true; readonly client: ConnectClient }
  | { readonly ok: false; readonly problem: ConnectRequestProblem }
> {
  const parsed = parseRedirectUri(input.redirectUri);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(input.organizationSlug)) {
    return { ok: false, problem: "unknown-organization" };
  }
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: and(
      eq(organizations.slug, input.organizationSlug),
      publicTenantCondition(),
    ),
    columns: { id: true, slug: true, name: true },
  });
  if (!organization) return { ok: false, problem: "unknown-organization" };
  if (!parsed.ok) return { ok: false, problem: "invalid-redirect" };
  const origin = await database.query.connectSiteOrigins.findFirst({
    where: and(
      eq(connectSiteOrigins.organizationId, organization.id),
      eq(connectSiteOrigins.origin, parsed.origin),
      isNull(connectSiteOrigins.removedAt),
    ),
    columns: { id: true, origin: true },
  });
  if (!origin) return { ok: false, problem: "unregistered-redirect" };
  return {
    ok: true,
    client: { organization, origin, redirectUri: parsed.href },
  };
}

/** The organization's live origins (for a "Back to" link on hosted pages). */
export async function liveSiteOrigins(
  organizationId: string,
): Promise<readonly string[]> {
  const rows = await getDatabase()
    .select({ origin: connectSiteOrigins.origin })
    .from(connectSiteOrigins)
    .where(
      and(
        eq(connectSiteOrigins.organizationId, organizationId),
        isNull(connectSiteOrigins.removedAt),
      ),
    )
    .orderBy(connectSiteOrigins.addedAt);
  return rows.map((row) => row.origin);
}

export async function hasActiveGrant(input: {
  readonly personId: string;
  readonly organizationId: string;
  readonly originId: string;
}): Promise<boolean> {
  const grant = await getDatabase().query.connectSiteGrants.findFirst({
    where: and(
      eq(connectSiteGrants.personId, input.personId),
      eq(connectSiteGrants.organizationId, input.organizationId),
      eq(connectSiteGrants.originId, input.originId),
      isNull(connectSiteGrants.revokedAt),
    ),
    columns: { id: true },
  });
  return Boolean(grant);
}

async function ensureGrant(input: {
  readonly personId: string;
  readonly organizationId: string;
  readonly originId: string;
  readonly now: Date;
}): Promise<string> {
  const database = getDatabase();
  const where = and(
    eq(connectSiteGrants.personId, input.personId),
    eq(connectSiteGrants.organizationId, input.organizationId),
    eq(connectSiteGrants.originId, input.originId),
    isNull(connectSiteGrants.revokedAt),
  );
  const existing = await database.query.connectSiteGrants.findFirst({
    where,
    columns: { id: true },
  });
  if (existing) return existing.id;
  await database
    .insert(connectSiteGrants)
    .values({
      personId: input.personId,
      organizationId: input.organizationId,
      originId: input.originId,
      grantedAt: input.now,
    })
    .onConflictDoNothing();
  const created = await database.query.connectSiteGrants.findFirst({
    where,
    columns: { id: true },
  });
  if (!created) throw new Error("The site approval could not be recorded.");
  return created.id;
}

/**
 * Mints a one-time code for a signed-in person (after "Continue", or with a
 * remembered approval) and records the approval. The caller has resolved
 * the client with `resolveConnectClient` in this same request.
 */
export async function issueAuthorizationCode(input: {
  readonly personId: string;
  readonly client: ConnectClient;
  readonly codeChallenge: string;
  readonly now: Date;
}): Promise<string> {
  if (!PKCE_CHALLENGE_PATTERN.test(input.codeChallenge)) {
    throw new ConnectGrantError("invalid_request", "Invalid code_challenge.");
  }
  const grantId = await ensureGrant({
    personId: input.personId,
    organizationId: input.client.organization.id,
    originId: input.client.origin.id,
    now: input.now,
  });
  const code = randomSecret();
  await getDatabase()
    .insert(connectAuthorizationCodes)
    .values({
      codeHash: sha256Hex(code),
      personId: input.personId,
      organizationId: input.client.organization.id,
      originId: input.client.origin.id,
      grantId,
      redirectUri: input.client.redirectUri,
      codeChallenge: input.codeChallenge,
      expiresAt: new Date(
        input.now.getTime() + AUTHORIZATION_CODE_SECONDS * 1_000,
      ),
      createdAt: input.now,
    });
  log.info("connect.code.issued", {
    organizationId: input.client.organization.id,
    originId: input.client.origin.id,
  });
  return code;
}

// ---------- Token endpoint ----------

export interface ConnectTokenResponse {
  readonly accessToken: string;
  readonly expiresAt: string;
  readonly refreshToken: string;
  readonly user: {
    readonly id: string;
    readonly email: string | null;
    readonly firstName: string | null;
    readonly lastName: string | null;
  };
  readonly organization: {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
  };
}

const invalidGrant = () =>
  new ConnectGrantError(
    "invalid_grant",
    "The code or refresh token is invalid, expired or already used.",
  );

async function issueTokens(input: {
  readonly sessionId: string;
  readonly personId: string;
  readonly organizationId: string;
  readonly origin: string;
  readonly now: Date;
}): Promise<ConnectTokenResponse> {
  const database = getDatabase();
  const refreshToken = randomSecret();
  const [person, organization] = await Promise.all([
    database.query.people.findFirst({
      where: eq(people.id, input.personId),
      columns: { id: true, email: true, givenName: true, familyName: true },
    }),
    database.query.organizations.findFirst({
      where: eq(organizations.id, input.organizationId),
      columns: { id: true, slug: true, name: true },
    }),
  ]);
  if (!person || !organization) throw invalidGrant();
  await database.batch([
    database.insert(connectRefreshTokens).values({
      sessionId: input.sessionId,
      tokenHash: sha256Hex(refreshToken),
      createdAt: input.now,
    }),
    database
      .update(connectSiteSessions)
      .set({
        lastUsedAt: input.now,
        expiresAt: new Date(input.now.getTime() + SITE_SESSION_IDLE_DAYS * DAY),
      })
      .where(eq(connectSiteSessions.id, input.sessionId)),
  ]);
  const claims: SiteTokenClaims = {
    personId: input.personId,
    organizationId: input.organizationId,
    origin: input.origin,
    sessionId: input.sessionId,
  };
  const access = await signSiteAccessToken(claims, input.now);
  return {
    accessToken: access.token,
    expiresAt: access.expiresAt.toISOString(),
    refreshToken,
    user: {
      id: person.id,
      email: person.email ?? null,
      firstName: person.givenName ?? null,
      lastName: person.familyName ?? null,
    },
    organization,
  };
}

async function originIsLive(originId: string): Promise<boolean> {
  const row = await getDatabase().query.connectSiteOrigins.findFirst({
    where: and(
      eq(connectSiteOrigins.id, originId),
      isNull(connectSiteOrigins.removedAt),
    ),
    columns: { id: true },
  });
  return Boolean(row);
}

/** `grant_type=authorization_code`: the code is spent before anything else. */
export async function exchangeAuthorizationCode(input: {
  readonly code: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
  readonly now: Date;
}): Promise<ConnectTokenResponse> {
  if (!OPAQUE_SECRET_PATTERN.test(input.code)) throw invalidGrant();
  const database = getDatabase();
  // One statement: only one caller can ever see this row come back.
  const [spent] = await database
    .update(connectAuthorizationCodes)
    .set({ consumedAt: input.now })
    .where(
      and(
        eq(connectAuthorizationCodes.codeHash, sha256Hex(input.code)),
        isNull(connectAuthorizationCodes.consumedAt),
        gt(connectAuthorizationCodes.expiresAt, input.now),
      ),
    )
    .returning();
  if (!spent) {
    log.info("connect.token.refused", { reason: "code-unusable" });
    throw invalidGrant();
  }
  // Compared as parsed (the form the code was bound to), in constant time.
  const presented = parseRedirectUri(input.redirectUri);
  if (!presented.ok || !safeEqual(spent.redirectUri, presented.href)) {
    log.info("connect.token.refused", { reason: "redirect-mismatch" });
    throw invalidGrant();
  }
  if (!pkceMatches(input.codeVerifier, spent.codeChallenge)) {
    log.info("connect.token.refused", { reason: "pkce-mismatch" });
    throw invalidGrant();
  }
  const grant = await database.query.connectSiteGrants.findFirst({
    where: and(
      eq(connectSiteGrants.id, spent.grantId),
      isNull(connectSiteGrants.revokedAt),
    ),
    columns: { id: true },
  });
  const origin = await database.query.connectSiteOrigins.findFirst({
    where: and(
      eq(connectSiteOrigins.id, spent.originId),
      isNull(connectSiteOrigins.removedAt),
    ),
    columns: { id: true, origin: true },
  });
  if (!grant || !origin) {
    log.info("connect.token.refused", { reason: "revoked" });
    throw invalidGrant();
  }
  const sessionId = crypto.randomUUID();
  await database.insert(connectSiteSessions).values({
    id: sessionId,
    personId: spent.personId,
    organizationId: spent.organizationId,
    originId: origin.id,
    grantId: grant.id,
    origin: origin.origin,
    createdAt: input.now,
    lastUsedAt: input.now,
    expiresAt: new Date(input.now.getTime() + SITE_SESSION_IDLE_DAYS * DAY),
  });
  log.info("connect.session.started", {
    organizationId: spent.organizationId,
    sessionId,
  });
  return issueTokens({
    sessionId,
    personId: spent.personId,
    organizationId: spent.organizationId,
    origin: origin.origin,
    now: input.now,
  });
}

async function revokeSession(
  sessionId: string,
  reason: "signed-out" | "member-revoked" | "refresh-reuse",
  now: Date,
): Promise<void> {
  const database = getDatabase();
  const session = await database.query.connectSiteSessions.findFirst({
    where: eq(connectSiteSessions.id, sessionId),
    columns: { id: true, grantId: true },
  });
  if (!session) return;
  // The approval goes with the session family: the next sign-in from this
  // site asks again.
  await database.batch([
    database
      .update(connectSiteSessions)
      .set({ revokedAt: now, revokedReason: reason })
      .where(
        and(
          eq(connectSiteSessions.grantId, session.grantId),
          isNull(connectSiteSessions.revokedAt),
        ),
      ),
    database
      .update(connectSiteGrants)
      .set({ revokedAt: now, revokedReason: reason })
      .where(
        and(
          eq(connectSiteGrants.id, session.grantId),
          isNull(connectSiteGrants.revokedAt),
        ),
      ),
  ]);
}

/** How long after a rotation the old token is refused without ending the session. */
export const REFRESH_RACE_SECONDS = 20;

/** `grant_type=refresh_token`: rotate; a reused token ends the session. */
export async function refreshSiteSession(input: {
  readonly refreshToken: string;
  readonly now: Date;
}): Promise<ConnectTokenResponse> {
  if (!OPAQUE_SECRET_PATTERN.test(input.refreshToken)) throw invalidGrant();
  const database = getDatabase();
  const hash = sha256Hex(input.refreshToken);
  const [rotated] = await database
    .update(connectRefreshTokens)
    .set({ rotatedAt: input.now })
    .where(
      and(
        eq(connectRefreshTokens.tokenHash, hash),
        isNull(connectRefreshTokens.rotatedAt),
      ),
    )
    .returning({ sessionId: connectRefreshTokens.sessionId });
  if (!rotated) {
    const used = await database.query.connectRefreshTokens.findFirst({
      where: eq(connectRefreshTokens.tokenHash, hash),
      columns: { sessionId: true, rotatedAt: true },
    });
    // Two requests from the same site can refresh at the same moment (two
    // tabs, or two page loads racing). The loser presents a token the winner
    // rotated a moment ago: refuse it, but do not treat it as theft. Only a
    // token presented well after its rotation ends the session.
    const racedAt = used?.rotatedAt?.getTime();
    const raced =
      racedAt !== undefined &&
      input.now.getTime() - racedAt <= REFRESH_RACE_SECONDS * 1_000;
    if (used && !raced) {
      await revokeSession(used.sessionId, "refresh-reuse", input.now);
      log.warn("connect.refresh.reuse_detected", {
        sessionId: used.sessionId,
      });
    }
    throw invalidGrant();
  }
  const session = await database.query.connectSiteSessions.findFirst({
    where: eq(connectSiteSessions.id, rotated.sessionId),
  });
  if (
    !session ||
    session.revokedAt ||
    session.expiresAt.getTime() <= input.now.getTime() ||
    !(await originIsLive(session.originId))
  ) {
    throw invalidGrant();
  }
  return issueTokens({
    sessionId: session.id,
    personId: session.personId,
    organizationId: session.organizationId,
    origin: session.origin,
    now: input.now,
  });
}

/** Sign-out from the site (RFC 7009 style: unknown tokens are not an error). */
export async function revokeSiteSessionByRefreshToken(input: {
  readonly refreshToken: string;
  readonly now: Date;
}): Promise<void> {
  if (!OPAQUE_SECRET_PATTERN.test(input.refreshToken)) return;
  const row = await getDatabase().query.connectRefreshTokens.findFirst({
    where: eq(connectRefreshTokens.tokenHash, sha256Hex(input.refreshToken)),
    columns: { sessionId: true },
  });
  if (!row) return;
  await revokeSession(row.sessionId, "signed-out", input.now);
  log.info("connect.session.signed_out", { sessionId: row.sessionId });
}

/** The access token's session is live: not revoked, not idle, origin listed. */
export async function isSiteSessionActive(
  claims: SiteTokenClaims,
  now: Date,
): Promise<boolean> {
  const [row] = await getDatabase()
    .select({ id: connectSiteSessions.id })
    .from(connectSiteSessions)
    .innerJoin(
      connectSiteOrigins,
      eq(connectSiteOrigins.id, connectSiteSessions.originId),
    )
    .where(
      and(
        eq(connectSiteSessions.id, claims.sessionId),
        eq(connectSiteSessions.personId, claims.personId),
        eq(connectSiteSessions.organizationId, claims.organizationId),
        eq(connectSiteSessions.origin, claims.origin),
        isNull(connectSiteSessions.revokedAt),
        gt(connectSiteSessions.expiresAt, now),
        isNull(connectSiteOrigins.removedAt),
      ),
    )
    .limit(1);
  return Boolean(row);
}

// ---------- The member's own list ----------

export interface MemberSiteConnection {
  readonly grantId: string;
  readonly organizationName: string;
  readonly origin: string;
  readonly host: string;
  readonly approvedAt: string;
  readonly lastUsedAt?: string;
}

export async function listMemberSiteConnections(
  personId: string,
): Promise<readonly MemberSiteConnection[]> {
  const database = getDatabase();
  const grants = await database
    .select({
      grantId: connectSiteGrants.id,
      approvedAt: connectSiteGrants.grantedAt,
      origin: connectSiteOrigins.origin,
      organizationName: organizations.name,
    })
    .from(connectSiteGrants)
    .innerJoin(
      connectSiteOrigins,
      eq(connectSiteOrigins.id, connectSiteGrants.originId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, connectSiteGrants.organizationId),
    )
    .where(
      and(
        eq(connectSiteGrants.personId, personId),
        isNull(connectSiteGrants.revokedAt),
        isNull(connectSiteOrigins.removedAt),
      ),
    )
    .orderBy(desc(connectSiteGrants.grantedAt));
  const used = grants.length
    ? await database
        .select({
          grantId: connectSiteSessions.grantId,
          lastUsedAt: sql<Date>`max(${connectSiteSessions.lastUsedAt})`,
        })
        .from(connectSiteSessions)
        .where(
          inArray(
            connectSiteSessions.grantId,
            grants.map((grant) => grant.grantId),
          ),
        )
        .groupBy(connectSiteSessions.grantId)
    : [];
  const lastUsed = new Map(
    used.map((row) => [row.grantId, new Date(row.lastUsedAt).toISOString()]),
  );
  return grants.map((grant) => ({
    grantId: grant.grantId,
    organizationName: grant.organizationName,
    origin: grant.origin,
    host: originHost(grant.origin),
    approvedAt: grant.approvedAt.toISOString(),
    ...(lastUsed.get(grant.grantId)
      ? { lastUsedAt: lastUsed.get(grant.grantId)! }
      : {}),
  }));
}

/** "Sign out of this site": the member's own approval and its sessions. */
export async function revokeMemberSiteConnection(input: {
  readonly personId: string;
  readonly grantId: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<{ readonly revoked: boolean }> {
  const database = getDatabase();
  const grant = await database.query.connectSiteGrants.findFirst({
    where: and(
      eq(connectSiteGrants.id, input.grantId),
      eq(connectSiteGrants.personId, input.personId),
      isNull(connectSiteGrants.revokedAt),
    ),
    columns: { id: true, organizationId: true },
  });
  if (!grant) return { revoked: false };
  await database.batch([
    database
      .update(connectSiteSessions)
      .set({ revokedAt: input.now, revokedReason: "member-revoked" })
      .where(
        and(
          eq(connectSiteSessions.grantId, grant.id),
          isNull(connectSiteSessions.revokedAt),
        ),
      ),
    database
      .update(connectSiteGrants)
      .set({ revokedAt: input.now, revokedReason: "member-revoked" })
      .where(eq(connectSiteGrants.id, grant.id)),
    database.insert(auditLog).values({
      organizationId: grant.organizationId,
      actorPersonId: input.personId,
      actorType: "person",
      action: "connect.site_connection_revoked",
      entityType: "connect-site-grant",
      entityId: grant.id,
      reason: "The member signed out of the club's website from Duna settings.",
      traceId: input.requestId,
      createdAt: input.now,
    }),
  ]);
  log.info("connect.grant.member_revoked", { grantId: grant.id });
  return { revoked: true };
}
