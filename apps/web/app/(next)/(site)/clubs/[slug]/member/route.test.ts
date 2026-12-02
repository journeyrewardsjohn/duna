import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: undefined as { personId: string } | undefined,
  organization: {
    id: "10000000-0000-4000-8000-000000000001",
    name: "Beach Test",
  } as { id: string; name: string } | undefined,
  select: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  getServerCaller: async () => ({
    public: {
      organizationBySlug: async () => {
        if (!state.organization) {
          throw Object.assign(new Error("not found"), { code: "NOT_FOUND" });
        }
        return state.organization;
      },
    },
  }),
  getServerContext: async () => ({ actor: state.actor }),
}));
vi.mock("@/components/app-shell/organization-context", () => ({
  selectPlayerOrganization: state.select,
}));

import { GET } from "./route";

async function visit(path: string) {
  const request = new NextRequest(`https://duna.coach${path}`);
  const slug = path.split("/")[2]!;
  const response = await GET(request, { params: Promise.resolve({ slug }) });
  const location = new URL(response.headers.get("location")!);
  return {
    status: response.status,
    path: `${location.pathname}${location.search}${location.hash}`,
  };
}

describe("club member link", () => {
  beforeEach(() => {
    state.actor = undefined;
    state.organization = {
      id: "10000000-0000-4000-8000-000000000001",
      name: "Beach Test",
    };
    state.select.mockReset();
  });

  it("signed out: to sign in, back to this link, with the club's name", async () => {
    const { status, path } = await visit("/clubs/beach-test/member?to=plans");
    expect(status).toBe(303);
    const url = new URL(path, "https://duna.coach");
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("returnTo")).toBe(
      "/clubs/beach-test/member?to=plans",
    );
    expect(url.searchParams.get("organization")).toBe("Beach Test");
    expect(state.select).not.toHaveBeenCalled();
  });

  it("a club name that ends in capitals and digits works the same", async () => {
    const { path } = await visit("/clubs/beach-test-X3N0ZSW4/member?to=wallet");
    const url = new URL(path, "https://duna.coach");
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("returnTo")).toBe(
      "/clubs/beach-test-X3N0ZSW4/member?to=wallet",
    );
  });

  it("a member: the club becomes active and the page opens", async () => {
    state.actor = { personId: "p" };
    state.select.mockResolvedValue({ organizationId: state.organization!.id });
    expect((await visit("/clubs/beach-test/member")).path).toBe(
      "/app/wallet?card=10000000-0000-4000-8000-000000000001",
    );
    expect(state.select).toHaveBeenCalledWith(state.organization!.id);
    expect((await visit("/clubs/beach-test/member?to=plans")).path).toBe(
      "/app/play",
    );
    expect((await visit("/clubs/beach-test/member?to=messages")).path).toBe(
      "/app/messages?club=beach-test",
    );
    expect((await visit("/clubs/beach-test/member?to=book")).path).toBe(
      "/clubs/beach-test#train",
    );
    expect(
      (await visit("/clubs/beach-test/member?to=https://evil.example")).path,
    ).toBe("/app/wallet?card=10000000-0000-4000-8000-000000000001");
  });

  it("signed in, not a member: the club's join section", async () => {
    state.actor = { personId: "p" };
    state.select.mockRejectedValue(
      Object.assign(new Error("no"), { code: "FORBIDDEN" }),
    );
    expect((await visit("/clubs/beach-test/member")).path).toBe(
      "/clubs/beach-test#join",
    );
  });

  it("unknown club: the club page's own not-found", async () => {
    state.organization = undefined;
    expect((await visit("/clubs/no-such-club/member")).path).toBe(
      "/clubs/no-such-club",
    );
  });
});
