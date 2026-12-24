import { describe, expect, it } from "vitest";
import type { Site } from "./website-data";
import {
  askBlocked,
  canDiscard,
  fileSize,
  isMoving,
  pageAddress,
  planPrice,
  takesMessages,
  when,
} from "./website-words";

const site = () => ({}) as unknown as Site;

describe("Website's words", () => {
  it("looks again only while something is on its way", () => {
    expect(isMoving(site(), [{ status: "ready-for-review" }])).toBe(false);
    expect(isMoving(site(), [{ status: "in-progress" }])).toBe(true);
    const publishing = (status: string) =>
      ({ publishing: { status } }) as unknown as Site;
    expect(isMoving(publishing("deploying"), [])).toBe(true);
    expect(isMoving(publishing("failed"), [])).toBe(false);
  });

  it("shows a page made for each name without the code's brackets", () => {
    expect(pageAddress("/coaches/[slug]")).toBe("/coaches/…");
    expect(pageAddress("/docs/[[...path]]")).toBe("/docs/…");
    expect(pageAddress("/book")).toBe("/book");
  });

  it("takes requests and discards only on open changes", () => {
    expect(takesMessages("failed")).toBe(true);
    expect(takesMessages("in-progress")).toBe(false);
    expect(canDiscard("in-progress")).toBe(true);
    for (const status of ["published", "undone", "discarded"] as const) {
      expect(takesMessages(status)).toBe(false);
      expect(canDiscard(status)).toBe(false);
    }
  });

  it("names the first thing that keeps Duna from starting", () => {
    const ready = { editor: true, hosting: true };
    const plan = { active: true, creditsAvailable: 25, changeCredits: 25 };
    expect(askBlocked(plan, ready)).toBeUndefined();
    expect(askBlocked({ ...plan, creditsAvailable: 24 }, ready)).toBe(
      "credits",
    );
    expect(askBlocked({ ...plan, active: false }, ready)).toBe("plan");
    expect(askBlocked(plan, { ...ready, hosting: false })).toBe("setup");
  });

  it("says prices, times and sizes plainly", () => {
    expect(planPrice(20_000, "usd")).toBe("$200 a month");
    expect(when("2027-01-02T19:00:00Z", "Pacific/Honolulu")).toMatch(
      /Jan 2, 9:00\sAM/,
    );
    expect(fileSize(412_000)).toBe("412 KB");
    expect(fileSize(12_340_000)).toBe("12.3 MB");
  });
});
