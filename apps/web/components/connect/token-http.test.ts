import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  available: true,
  exchange: vi.fn(),
  refresh: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock("@duna/api/connect", () => {
  class ConnectGrantError extends Error {
    constructor(
      readonly code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    ConnectGrantError,
    isConnectAvailable: () => api.available,
    exchangeAuthorizationCode: api.exchange,
    refreshSiteSession: api.refresh,
    revokeSiteSessionByRefreshToken: api.revoke,
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@duna/api/rate-limit", () => ({
  consumeRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
}));

import { ConnectGrantError } from "@duna/api/connect";
import { handleRevokeRequest, handleTokenRequest } from "./token-http";

function post(body: unknown, type = "application/json") {
  return new Request("https://duna.coach/api/connect/token", {
    method: "POST",
    headers: { "content-type": type },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/connect/token", () => {
  beforeEach(() => {
    api.available = true;
    api.exchange.mockReset();
    api.refresh.mockReset();
  });

  it("exchanges a code: no-store, no CORS headers", async () => {
    api.exchange.mockResolvedValue({ accessToken: "a", refreshToken: "r" });
    const response = await handleTokenRequest(
      post({
        grant_type: "authorization_code",
        code: "c",
        code_verifier: "v",
        redirect_uri: "https://beachelite.org/cb",
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(api.exchange).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "c",
        codeVerifier: "v",
        redirectUri: "https://beachelite.org/cb",
      }),
    );
  });

  it("answers OAuth errors", async () => {
    api.refresh.mockRejectedValue(
      new (
        ConnectGrantError as unknown as new (
          code: string,
          message: string,
        ) => Error
      )("invalid_grant", "nope"),
    );
    const refused = await handleTokenRequest(
      post({ grant_type: "refresh_token", refresh_token: "x" }),
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: "invalid_grant" });
    expect(
      (
        await (
          await handleTokenRequest(post({ grant_type: "password" }))
        ).json()
      ).error,
    ).toBe("unsupported_grant_type");
    expect(
      (
        await handleTokenRequest(
          post("grant_type=refresh_token", "application/x-www-form-urlencoded"),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await (
          await handleTokenRequest(post({ grant_type: "authorization_code" }))
        ).json()
      ).error,
    ).toBe("invalid_request");
    api.available = false;
    expect((await handleTokenRequest(post({}))).status).toBe(503);
  });

  it("revoke answers the same for unknown tokens", async () => {
    api.revoke.mockResolvedValue(undefined);
    const response = await handleRevokeRequest(post({ refresh_token: "x" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revoked: true });
  });
});
