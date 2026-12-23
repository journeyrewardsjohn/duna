import { describe, expect, it } from "vitest";
import {
  activeOrganizationIdFromCookie,
  bootstrapPlatformRole,
  createApiContext,
  createApiContextFromWorkOSSession,
  createDemoActor,
  isWorkOSAccessTokenForClient,
  scopesForRoles,
  workOSAccessTokenExpiresAt,
} from "./context";

describe("API identity context", () => {
  it("marks the seeded preview actor as a verified adult demo identity", () => {
    expect(createDemoActor()).toMatchObject({
      ageBand: "adult",
      isDemo: true,
      roles: ["player", "manager"],
    });
  });

  it("can explicitly disable the demo actor at an authenticated boundary", () => {
    expect(createApiContext({ useDemoActor: false }).actor).toBeUndefined();
  });

  it("unions role scopes without duplicates", () => {
    const scopes = scopesForRoles(["player", "guardian", "player"]);
    expect(new Set(scopes).size).toBe(scopes.length);
    expect(scopes).toContain("bookings:write");
    expect(scopes).toContain("minor:write");
  });

  it("lets managers review Money without granting money movement", () => {
    const scopes = scopesForRoles(["manager"]);
    expect(scopes).toContain("payments:read");
    expect(scopes).not.toContain("payments:write");
  });

  it("keeps a missing WorkOS session anonymous even when demo mode is enabled", async () => {
    const context = await createApiContextFromWorkOSSession({ user: null });
    expect(context.actor).toBeUndefined();
  });

  it("accepts only a valid Duna organization context cookie", () => {
    const organizationId = "10000000-0000-4000-8000-000000000001";
    expect(
      activeOrganizationIdFromCookie(
        `theme=light; duna-organization-context=${organizationId}; session=sealed`,
      ),
    ).toBe(organizationId);
    expect(
      activeOrganizationIdFromCookie(
        "duna-organization-context=../../another-organization",
      ),
    ).toBeUndefined();
    expect(activeOrganizationIdFromCookie(undefined)).toBeUndefined();
  });

  it("reads WorkOS access-token expiration for native session refresh", () => {
    const payload = Buffer.from(
      JSON.stringify({ exp: 1_900_000_000 }),
    ).toString("base64url");
    expect(workOSAccessTokenExpiresAt(`header.${payload}.signature`)).toBe(
      1_900_000_000_000,
    );
    expect(workOSAccessTokenExpiresAt("not-a-token")).toBeLessThanOrEqual(
      Date.now(),
    );
  });

  it("accepts WorkOS application tokens regardless of issuer URL formatting", () => {
    expect(
      isWorkOSAccessTokenForClient(
        {
          sub: "user_test",
          client_id: "client_test",
          iss: "https://api.workos.com/",
        },
        "client_test",
      ),
    ).toBe(true);
    expect(
      isWorkOSAccessTokenForClient(
        {
          sub: "user_test",
          client_id: "another_client",
          iss: "https://auth.duna.coach",
        },
        "client_test",
      ),
    ).toBe(false);
  });

  describe("bootstrapPlatformRole", () => {
    const verified = { emailVerified: true };

    it("makes the owner bootstrap address a Super Admin", () => {
      expect(
        bootstrapPlatformRole({ ...verified, email: "John@BeachElite.org" }),
      ).toBe("super-admin");
    });

    it("makes any verified @duna.coach address a Super Admin", () => {
      expect(
        bootstrapPlatformRole({ ...verified, email: "coach@duna.coach" }),
      ).toBe("super-admin");
    });

    it("refuses the domain rule for unverified or look-alike addresses", () => {
      expect(
        bootstrapPlatformRole({
          emailVerified: false,
          email: "someone@duna.coach",
        }),
      ).toBeUndefined();
      expect(
        bootstrapPlatformRole({
          ...verified,
          email: "a@notduna.coach.evil.com",
        }),
      ).toBeUndefined();
      expect(
        bootstrapPlatformRole({ ...verified, email: "a@evilduna.coach" }),
      ).toBeUndefined();
    });

    it("keeps the Admin allowlist and metadata role as Admin", () => {
      expect(
        bootstrapPlatformRole({
          ...verified,
          email: "ops@example.com",
          configuredAdminEmails: " ops@example.com ,x@y.z",
        }),
      ).toBe("admin");
      expect(
        bootstrapPlatformRole({
          ...verified,
          email: "a@example.com",
          metadataRole: "admin",
        }),
      ).toBe("admin");
      expect(
        bootstrapPlatformRole({ ...verified, email: "a@example.com" }),
      ).toBeUndefined();
    });
  });
});
