import { describe, expect, it } from "vitest";
import {
  isUrlOnOrigin,
  normalizeSiteOrigin,
  parseRedirectUri,
  redirectUriMatches,
  redirectWith,
} from "./origins";
import {
  looksLikeSiteAccessToken,
  pkceChallengeFor,
  pkceMatches,
  safeEqual,
  signSiteAccessToken,
  verifySiteAccessToken,
} from "./tokens";

describe("site origins", () => {
  it("normalizes a typed address to its exact origin", () => {
    expect(normalizeSiteOrigin(" https://BeachElite.org/ ")).toEqual({
      ok: true,
      origin: "https://beachelite.org",
    });
    expect(normalizeSiteOrigin("https://beachelite.org:8443")).toEqual({
      ok: true,
      origin: "https://beachelite.org:8443",
    });
    expect(normalizeSiteOrigin("http://localhost:3005")).toEqual({
      ok: true,
      origin: "http://localhost:3005",
    });
    expect(normalizeSiteOrigin("http://127.0.0.1:8080").ok).toBe(true);
  });

  it.each([
    ["http://beachelite.org", "scheme"],
    ["http://localhost", "scheme"],
    ["ftp://beachelite.org", "scheme"],
    ["https://duna.coach", "duna-host"],
    ["https://www.duna.coach", "duna-host"],
    ["https://beachelite.org.", "host"],
    ["https://*.beachelite.org", "host"],
    ["https://beachelite.org/path", "path"],
    ["https://beachelite.org?x=1", "path"],
    ["https://beachelite.org#x", "path"],
    ["https://user@beachelite.org", "credentials"],
    ["https://192.168.1.1", "host"],
    ["https://intranet", "host"],
    ["beachelite.org", "malformed"],
    ["https://beach elite.org", "malformed"],
  ])("refuses %s", (input, reason) => {
    expect(normalizeSiteOrigin(input)).toEqual({ ok: false, reason });
  });

  it("matches a redirect only by its exact parsed origin", () => {
    const listed = ["https://beachelite.org"];
    expect(redirectUriMatches("https://beachelite.org/cb?x=1", listed)).toBe(
      true,
    );
    for (const candidate of [
      "https://beachelite.org.evil.example/cb",
      "https://beachelite.org@evil.example/cb",
      "https://evil.example/https://beachelite.org",
      "https://beachelite.org:444/cb",
      "http://beachelite.org/cb",
      "https://beachelite.org./cb",
      "https://BEACHELITE.org/cb#frag",
      "/\\evil.example",
    ]) {
      expect(redirectUriMatches(candidate, listed), candidate).toBe(false);
    }
    expect(parseRedirectUri("https://BeachElite.org/cb")).toMatchObject({
      ok: true,
      origin: "https://beachelite.org",
    });
    expect(isUrlOnOrigin("https://beachelite.org/ok", listed[0]!)).toBe(true);
  });

  it("adds code and state without dropping the site's own query", () => {
    expect(
      redirectWith("https://beachelite.org/cb?from=nav", {
        code: "abc",
        state: "s 1",
      }),
    ).toBe("https://beachelite.org/cb?from=nav&code=abc&state=s+1");
  });
});

describe("tokens", () => {
  it("checks PKCE S256 in constant time", () => {
    const verifier = "a".repeat(43);
    const challenge = pkceChallengeFor(verifier);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches("b".repeat(43), challenge)).toBe(false);
    expect(pkceMatches("short", challenge)).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  it("signs a typed, audience-bound token that only Duna's key verifies", async () => {
    process.env.DUNA_CONNECT_TOKEN_SECRET = "x".repeat(40);
    const now = new Date("2026-12-01T12:00:00.000Z");
    const claims = {
      personId: "30000000-0000-4000-8000-000000000001",
      organizationId: "10000000-0000-4000-8000-000000000001",
      origin: "https://beachelite.org",
      sessionId: "70000000-0000-4000-8000-000000000001",
    };
    const { token, expiresAt } = await signSiteAccessToken(claims, now);
    expect(expiresAt.getTime() - now.getTime()).toBe(600_000);
    expect(looksLikeSiteAccessToken(token)).toBe(true);
    expect(await verifySiteAccessToken(token, now)).toEqual(claims);
    await expect(
      verifySiteAccessToken(token, new Date(now.getTime() + 601_000)),
    ).rejects.toThrow();
    process.env.DUNA_CONNECT_TOKEN_SECRET = "y".repeat(40);
    await expect(verifySiteAccessToken(token, now)).rejects.toThrow();
    delete process.env.DUNA_CONNECT_TOKEN_SECRET;
  });
});
