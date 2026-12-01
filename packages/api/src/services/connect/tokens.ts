/**
 * Duna Connect (CONNECT): codes, refresh tokens, PKCE and the site access
 * token. Server only.
 *
 * - Codes and refresh tokens are 32 random bytes, base64url. Only their
 *   SHA-256 (hex) is stored.
 * - The access token is a Duna-signed HS256 JWT with its own issuer,
 *   audience and `typ`, so it can never be mistaken for a WorkOS token (an
 *   RS256 token from WorkOS's key set) and a WorkOS token can never pass here.
 * - The key is `DUNA_CONNECT_TOKEN_SECRET`, or, when that is not set, a key
 *   derived from `WORKOS_COOKIE_PASSWORD` for this purpose alone (HMAC with a
 *   Connect label), in the style of `apps/hq/lib/ask-duna-tokens.ts`.
 */
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { decodeJwt, jwtVerify, SignJWT } from "jose";
import { z } from "zod";

export const SITE_TOKEN_ISSUER = "https://duna.coach/connect";
export const SITE_TOKEN_AUDIENCE = "duna-api:club-site";
export const SITE_TOKEN_TYPE = "duna-site-access";
export const SITE_ACCESS_TOKEN_SECONDS = 10 * 60;
export const AUTHORIZATION_CODE_SECONDS = 60;
export const SITE_SESSION_IDLE_DAYS = 30;

const MIN_SECRET_LENGTH = 32;

function configuredSecret(): string | undefined {
  const dedicated = process.env.DUNA_CONNECT_TOKEN_SECRET;
  if (dedicated && dedicated.length >= MIN_SECRET_LENGTH) {
    return `dedicated:${dedicated}`;
  }
  const cookie = process.env.WORKOS_COOKIE_PASSWORD;
  if (cookie && cookie.length >= MIN_SECRET_LENGTH) return `derived:${cookie}`;
  return undefined;
}

export function isConnectConfigured(): boolean {
  return configuredSecret() !== undefined;
}

function signingKey(): Uint8Array {
  const secret = configuredSecret();
  if (!secret) {
    throw new Error(
      "Configure DUNA_CONNECT_TOKEN_SECRET (or WORKOS_COOKIE_PASSWORD) with at least 32 characters.",
    );
  }
  return createHmac("sha256", secret)
    .update("duna-connect-site-access-token-v1")
    .digest();
}

/** 32 random bytes, base64url (43 characters). */
export function randomSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Constant-time equality of two strings (false on any length difference). */
export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

/** RFC 7636: 43–128 characters of the unreserved set. */
export const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;
/** S256 challenge: base64url of a SHA-256, 43 characters. */
export const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** Codes and refresh tokens as Duna issues them. */
export const OPAQUE_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function pkceChallengeFor(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function pkceMatches(verifier: string, challenge: string): boolean {
  if (!PKCE_VERIFIER_PATTERN.test(verifier)) return false;
  return safeEqual(pkceChallengeFor(verifier), challenge);
}

export interface SiteTokenClaims {
  readonly personId: string;
  readonly organizationId: string;
  readonly origin: string;
  readonly sessionId: string;
}

const claimsSchema = z.object({
  sub: z.string().uuid(),
  typ: z.literal(SITE_TOKEN_TYPE),
  org: z.string().uuid(),
  origin: z.string().min(8).max(300),
  sid: z.string().uuid(),
});

export async function signSiteAccessToken(
  claims: SiteTokenClaims,
  now: Date,
): Promise<{ readonly token: string; readonly expiresAt: Date }> {
  const issuedAt = Math.floor(now.getTime() / 1_000);
  const expiresAt = new Date((issuedAt + SITE_ACCESS_TOKEN_SECONDS) * 1_000);
  const token = await new SignJWT({
    typ: SITE_TOKEN_TYPE,
    org: claims.organizationId,
    origin: claims.origin,
    sid: claims.sessionId,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.personId)
    .setIssuer(SITE_TOKEN_ISSUER)
    .setAudience(SITE_TOKEN_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1_000))
    .sign(signingKey());
  return { token, expiresAt };
}

/** Verifies signature, algorithm, issuer, audience, type and expiry. */
export async function verifySiteAccessToken(
  token: string,
  now: Date,
): Promise<SiteTokenClaims> {
  const { payload } = await jwtVerify(token, signingKey(), {
    issuer: SITE_TOKEN_ISSUER,
    audience: SITE_TOKEN_AUDIENCE,
    algorithms: ["HS256"],
    currentDate: now,
  });
  const claims = claimsSchema.parse(payload);
  return {
    personId: claims.sub,
    organizationId: claims.org,
    origin: claims.origin,
    sessionId: claims.sid,
  };
}

/**
 * Whether a bearer CLAIMS to be a Duna site token (unverified). Used only to
 * route it away from the WorkOS path; the claim grants nothing by itself.
 */
export function looksLikeSiteAccessToken(token: string): boolean {
  try {
    const claims = decodeJwt(token);
    return claims.iss === SITE_TOKEN_ISSUER || claims.typ === SITE_TOKEN_TYPE;
  } catch {
    return false;
  }
}
