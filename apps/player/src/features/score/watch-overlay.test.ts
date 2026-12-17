import { describe, expect, it } from "vitest";
import { hasOtherLiveScorer } from "./watch-overlay";

const now = Date.parse("2026-12-17T18:00:00.000Z");
const at = (minutesAgo: number) =>
  new Date(now - minutesAgo * 60_000).toISOString();

describe("other live scorer", () => {
  it("is false with no match scoring", () => {
    expect(hasOtherLiveScorer(undefined, new Set(), now)).toBe(false);
  });

  it("ignores the events this phone and Watch sent", () => {
    expect(
      hasOtherLiveScorer(
        [{ id: "ABC", occurredAt: at(1) }],
        new Set(["abc"]),
        now,
      ),
    ).toBe(false);
  });

  it("sees someone else scoring in the last ten minutes", () => {
    expect(
      hasOtherLiveScorer([{ id: "x", occurredAt: at(3) }], new Set(), now),
    ).toBe(true);
  });

  it("forgets a scorer who stopped long ago", () => {
    expect(
      hasOtherLiveScorer([{ id: "x", occurredAt: at(45) }], new Set(), now),
    ).toBe(false);
  });
});
