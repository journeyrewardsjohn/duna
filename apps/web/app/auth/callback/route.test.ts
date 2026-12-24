import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const record = vi.hoisted(() => vi.fn(async () => undefined));
const flow = vi.hoisted(() => ({ state: undefined as string | undefined }));
vi.mock("@duna/api/legal-acceptance", () => ({
  SIGN_UP_TERMS_SHOWN: "sign-up-terms-shown",
  recordSignUpAcceptanceSafely: record,
}));
vi.mock("@workos-inc/authkit-nextjs", () => ({
  handleAuth:
    (options: { onSuccess: (data: unknown) => Promise<void> }) => async () => {
      await options.onSuccess({ state: flow.state, user: { id: "user_1" } });
      return new Response(null, { status: 307 });
    },
}));

import { GET } from "./route";

const request = new Request("https://duna.coach/auth/callback?code=x", {
  headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1", "user-agent": "Test" },
}) as NextRequest;

describe("the sign-in callback", () => {
  beforeEach(() => record.mockClear());

  it("records the agreement after a sign-up that showed the terms", async () => {
    flow.state = "sign-up-terms-shown";
    await GET(request);
    expect(record).toHaveBeenCalledWith({
      user: { id: "user_1" },
      surface: "web-sign-up",
      siteUrl: "https://duna.coach",
      ipAddress: "203.0.113.7",
      userAgent: "Test",
    });
  });

  it("records nothing for a sign-in", async () => {
    flow.state = undefined;
    await GET(request);
    expect(record).not.toHaveBeenCalled();
  });
});
