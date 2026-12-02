import { describe, expect, it } from "vitest";
import {
  authorizePath,
  parseAuthorizeParams,
  queryFromForm,
} from "./authorize-request";

const valid = {
  organization: "beach-test",
  redirect_uri: "https://beachelite.org/cb",
  state: "xyz-123",
  code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  code_challenge_method: "S256",
};

describe("parseAuthorizeParams", () => {
  it("accepts a complete request and rebuilds it as a relative path", () => {
    const parsed = parseAuthorizeParams({ ...valid, screen_hint: "sign-up" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const path = authorizePath(parsed.params);
    expect(path.startsWith("/connect/authorize?")).toBe(true);
    const back = new URL(path, "https://duna.coach");
    expect(Object.fromEntries(back.searchParams)).toEqual({
      ...valid,
      screen_hint: "sign-up",
    });
  });

  it("accepts a club name that ends in capitals and digits, as Duna's do", () => {
    const organization = "beach-test-vb-academy-X3N0ZSW4";
    const parsed = parseAuthorizeParams({ ...valid, organization });
    expect(parsed.ok && parsed.params.organization).toBe(organization);
  });

  it.each([
    ["organization", undefined, "missing-parameter"],
    ["redirect_uri", "", "missing-parameter"],
    ["state", undefined, "missing-parameter"],
    ["state", "has space", "malformed-parameter"],
    ["code_challenge", "short", "malformed-parameter"],
    ["code_challenge_method", "plain", "unsupported-method"],
    ["organization", "Beach Test", "malformed-parameter"],
  ])("refuses %s=%j", (name, value, problem) => {
    const query: Record<string, string | undefined> = {
      ...valid,
      [name]: value,
    };
    const parsed = parseAuthorizeParams(query);
    expect(parsed).toMatchObject({ ok: false, problem });
  });

  it("refuses repeated parameters and unknown hints", () => {
    expect(
      parseAuthorizeParams({ ...valid, redirect_uri: ["a", "b"] }),
    ).toMatchObject({ ok: false, parameter: "redirect_uri" });
    expect(
      parseAuthorizeParams({ ...valid, screen_hint: "admin" }),
    ).toMatchObject({ ok: false, parameter: "screen_hint" });
    expect(
      parseAuthorizeParams({ ...valid, response_type: "token" }),
    ).toMatchObject({ ok: false, parameter: "response_type" });
  });

  it("reads the forms back with single values only", () => {
    const form = new FormData();
    for (const [key, value] of Object.entries(valid)) form.append(key, value);
    form.append("state", "second");
    expect(queryFromForm(form)).toEqual({ ...valid, state: undefined });
  });
});
