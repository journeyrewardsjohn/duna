import "server-only";

import {
  ConnectGrantError,
  exchangeAuthorizationCode,
  isConnectAvailable,
  refreshSiteSession,
  revokeSiteSessionByRefreshToken,
} from "@duna/api/connect";
import { consumeRateLimit } from "@duna/api/rate-limit";
import { log, report, requestIdFromHeaders } from "@duna/observability";

/**
 * `POST /api/connect/token` and `POST /api/connect/revoke` (CONNECT): server
 * to server, JSON only, no CORS headers (a browser page on another origin
 * cannot read them, and a JSON body always needs a preflight that is never
 * granted). Every answer is `cache-control: no-store`. Nothing here logs a
 * code, a token or a verifier.
 */
const MAX_BODY_BYTES = 8 * 1024;

function json(status: number, body: unknown, requestId: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      pragma: "no-cache",
      "x-request-id": requestId,
    },
  });
}

function oauthError(
  status: number,
  error: string,
  description: string,
  requestId: string,
): Response {
  return json(status, { error, error_description: description }, requestId);
}

async function readJson(
  request: Request,
): Promise<Record<string, unknown> | undefined> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) return undefined;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function clientKey(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  );
}

async function limited(
  id: string,
  request: Request,
  now: Date,
): Promise<boolean> {
  const decision = await consumeRateLimit({
    key: `${id}:${clientKey(request)}`,
    capacity: 60,
    refillPerMinute: 60,
    now,
  });
  return !decision.allowed;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

export async function handleTokenRequest(
  request: Request,
  now = new Date(),
): Promise<Response> {
  const requestId = requestIdFromHeaders(request.headers);
  if (!isConnectAvailable()) {
    return oauthError(
      503,
      "temporarily_unavailable",
      "Club website sign-in is not configured.",
      requestId,
    );
  }
  if (await limited("connect-token", request, now)) {
    return oauthError(429, "slow_down", "Too many requests.", requestId);
  }
  const body = await readJson(request);
  if (!body) {
    return oauthError(
      400,
      "invalid_request",
      "Send a JSON object with content-type application/json.",
      requestId,
    );
  }
  const grantType = text(body.grant_type);
  try {
    if (grantType === "authorization_code") {
      const code = text(body.code);
      const codeVerifier = text(body.code_verifier);
      const redirectUri = text(body.redirect_uri);
      if (!code || !codeVerifier || !redirectUri) {
        return oauthError(
          400,
          "invalid_request",
          "code, code_verifier and redirect_uri are required.",
          requestId,
        );
      }
      const tokens = await exchangeAuthorizationCode({
        code,
        codeVerifier,
        redirectUri,
        now,
      });
      log.info("connect.token.issued", { grantType, requestId });
      return json(200, tokens, requestId);
    }
    if (grantType === "refresh_token") {
      const refreshToken = text(body.refresh_token);
      if (!refreshToken) {
        return oauthError(
          400,
          "invalid_request",
          "refresh_token is required.",
          requestId,
        );
      }
      const tokens = await refreshSiteSession({ refreshToken, now });
      log.info("connect.token.issued", { grantType, requestId });
      return json(200, tokens, requestId);
    }
    return oauthError(
      400,
      "unsupported_grant_type",
      "grant_type must be authorization_code or refresh_token.",
      requestId,
    );
  } catch (error) {
    if (error instanceof ConnectGrantError) {
      return oauthError(400, error.code, error.message, requestId);
    }
    const reference = report(error, {
      event: "connect.token.failed",
      tags: { grantType: grantType ?? "none" },
    });
    return oauthError(
      500,
      "server_error",
      `Something went wrong on Duna's side (reference ${reference}).`,
      requestId,
    );
  }
}

export async function handleRevokeRequest(
  request: Request,
  now = new Date(),
): Promise<Response> {
  const requestId = requestIdFromHeaders(request.headers);
  if (!isConnectAvailable()) {
    return oauthError(
      503,
      "temporarily_unavailable",
      "Club website sign-in is not configured.",
      requestId,
    );
  }
  if (await limited("connect-revoke", request, now)) {
    return oauthError(429, "slow_down", "Too many requests.", requestId);
  }
  const body = await readJson(request);
  const refreshToken = body ? text(body.refresh_token) : undefined;
  if (!refreshToken) {
    return oauthError(
      400,
      "invalid_request",
      'Send {"refresh_token": "…"} as JSON.',
      requestId,
    );
  }
  try {
    await revokeSiteSessionByRefreshToken({ refreshToken, now });
  } catch (error) {
    const reference = report(error, { event: "connect.revoke.failed" });
    return oauthError(
      500,
      "server_error",
      `Something went wrong on Duna's side (reference ${reference}).`,
      requestId,
    );
  }
  // Unknown or already revoked tokens answer the same (RFC 7009).
  return json(200, { revoked: true }, requestId);
}
