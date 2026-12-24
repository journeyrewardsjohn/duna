import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPublicHqRoute } from "./lib/public-routes";

// Loads only inside Next.js; these requests never get as far as sign-in.
vi.mock("@workos-inc/authkit-nextjs", () => ({}));
import proxy from "./proxy";

describe("HQ public routes", () => {
  it("lets the bearer-protected Sand cron reach its route handler", () => {
    expect(isPublicHqRoute("/api/cron/sand")).toBe(true);
    expect(isPublicHqRoute("/api/cron/sand/other")).toBe(false);
  });

  it("lets the bearer-protected event operations cron reach its route handler", () => {
    expect(isPublicHqRoute("/api/cron/event-operations")).toBe(true);
    expect(isPublicHqRoute("/api/cron/event-operations/other")).toBe(false);
  });

  it("lets the bearer-protected money crons reach their route handlers", () => {
    expect(isPublicHqRoute("/api/cron/money-payouts")).toBe(true);
    expect(isPublicHqRoute("/api/cron/money-reconciliation")).toBe(true);
    expect(isPublicHqRoute("/api/cron/money-payouts/other")).toBe(false);
  });

  it("lets the bearer-protected Vision cron reach its route handler", () => {
    expect(isPublicHqRoute("/api/cron/vision-improvement")).toBe(true);
    expect(isPublicHqRoute("/api/cron/vision-improvement/other")).toBe(false);
  });

  it("lets only the exact bearer-protected workflow cron reach its handler", () => {
    expect(isPublicHqRoute("/api/cron/workflows")).toBe(true);
    expect(isPublicHqRoute("/api/cron/workflows/other")).toBe(false);
  });

  it("lets the editor on a club's own site answer without HQ's sign-in", () => {
    // It checks the editing token itself; the way in stays behind WorkOS.
    expect(isPublicHqRoute("/site-editor/390jisjafj8n3e4klm2a")).toBe(true);
    expect(isPublicHqRoute("/api/site-editor/390jisjafj8n3e4klm2a")).toBe(true);
    expect(isPublicHqRoute("/website/on-site")).toBe(false);
    expect(isPublicHqRoute("/api/website/upload")).toBe(false);
  });

  it("keeps unrelated API routes behind WorkOS", () => {
    expect(isPublicHqRoute("/api/media/upload")).toBe(false);
    expect(isPublicHqRoute("/api/places/details")).toBe(false);
  });
});

describe("the addresses of club site previews", () => {
  const code = "390jisjafj8n3e4klm2a";
  const visit = (url: string) =>
    proxy(new NextRequest(url, { headers: { host: new URL(url).host } }));
  beforeEach(() => {
    vi.stubEnv("DUNA_SITE_PREVIEW_HOST", "preview.duna.page");
    vi.stubEnv("DATABASE_URL", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("show the preview and never an HQ page", async () => {
    for (const path of ["/", "/website", "/api/trpc/x", "/_next/static/a.js"]) {
      const answer = await visit(`https://${code}.preview.duna.page${path}`);
      expect(
        new URL(answer!.headers.get("x-middleware-rewrite")!).pathname,
      ).toBe("/api/site-preview");
    }
  });

  it("send the editor with rules about who may frame it", async () => {
    const answer = await visit(`https://hq.duna.coach/site-editor/${code}`);
    expect(answer!.headers.get("content-security-policy")).toContain(
      "frame-ancestors",
    );
    expect(answer!.headers.get("x-robots-tag")).toBe("noindex");
  });
});
