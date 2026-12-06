import { describe, expect, it } from "vitest";
import { isPublicHqRoute } from "./lib/public-routes";

describe("HQ public routes", () => {
  it("lets the bearer-protected Sand cron reach its route handler", () => {
    expect(isPublicHqRoute("/api/cron/sand")).toBe(true);
    expect(isPublicHqRoute("/api/cron/sand/other")).toBe(false);
  });

  it("lets the bearer-protected event operations cron reach its route handler", () => {
    expect(isPublicHqRoute("/api/cron/event-operations")).toBe(true);
    expect(isPublicHqRoute("/api/cron/event-operations/other")).toBe(false);
  });

  it("lets the bearer-protected Vision cron reach its route handler", () => {
    expect(isPublicHqRoute("/api/cron/vision-improvement")).toBe(true);
    expect(isPublicHqRoute("/api/cron/vision-improvement/other")).toBe(false);
  });

  it("lets only the exact bearer-protected workflow cron reach its handler", () => {
    expect(isPublicHqRoute("/api/cron/workflows")).toBe(true);
    expect(isPublicHqRoute("/api/cron/workflows/other")).toBe(false);
  });

  it("lets the bearer-protected Duna Pay crons reach their route handlers", () => {
    expect(isPublicHqRoute("/api/cron/money-payouts")).toBe(true);
    expect(isPublicHqRoute("/api/cron/money-payouts/other")).toBe(false);
    expect(isPublicHqRoute("/api/cron/money-reconciliation")).toBe(true);
    expect(isPublicHqRoute("/api/cron/money-reconciliation/other")).toBe(false);
  });

  it("keeps unrelated API routes behind WorkOS", () => {
    expect(isPublicHqRoute("/api/media/upload")).toBe(false);
    expect(isPublicHqRoute("/api/places/details")).toBe(false);
  });
});
