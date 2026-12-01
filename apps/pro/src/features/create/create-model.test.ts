import { describe, expect, it } from "vitest";
import {
  addPhotos,
  createSummary,
  draftIssues,
  goodInput,
  hasWork,
  initialDraft,
  planInput,
  serviceInput,
  sessionInput,
} from "./create-model";

const now = new Date(2026, 11, 1, 10);
const context = {
  currency: "USD",
  venues: [{ id: "v1", name: "Main courts" }],
};

describe("create draft", () => {
  it("starts tomorrow at the first location", () => {
    const draft = initialDraft(now, "v1");
    expect(draft.sessionDate).toBe("2026-12-02");
    expect(draft.venueId).toBe("v1");
    expect(hasWork(draft)).toBe(false);
  });

  it("names what a session still needs, in form order", () => {
    const draft = { ...initialDraft(now), sessionDate: "next week" };
    expect(
      draftIssues("session", draft, false).map((issue) => issue.field),
    ).toEqual(["title", "venue", "city", "date"]);
    expect(
      draftIssues(
        "session",
        { ...initialDraft(now, "v1"), title: "Clinic" },
        true,
      ),
    ).toEqual([]);
  });

  it("asks a good for a photo, and a price only when it is for sale", () => {
    const draft = { ...initialDraft(now), title: "Ball" };
    expect(draftIssues("good", draft, true).map((i) => i.field)).toEqual([
      "photos",
      "price",
    ]);
    expect(
      draftIssues(
        "good",
        { ...draft, forSale: false, photos: [{ uri: "a" }] },
        true,
      ),
    ).toEqual([]);
  });

  it("keeps eight different photos at most", () => {
    const many = Array.from({ length: 10 }, (_, index) => ({
      uri: `p${index}`,
    }));
    expect(addPhotos([{ uri: "p0" }], many)).toHaveLength(8);
  });
});

describe("live summary", () => {
  it("says what a session will be and that no one is told", () => {
    const summary = createSummary(
      "session",
      { ...initialDraft(now, "v1"), title: "Morning clinic", price: "25" },
      context,
    );
    expect(summary.title).toBe("Morning clinic");
    expect(summary.lines).toEqual([
      "Private lesson",
      "2026-12-02 at 4 PM, 60 min",
      "Main courts",
      "1 place",
      "$25.00",
    ]);
    expect(summary.told).toMatch(/No one is told/);
  });

  it("never shows a price for a good that is not for sale", () => {
    const summary = createSummary(
      "good",
      { ...initialDraft(now), forSale: false, price: "12" },
      context,
    );
    expect(summary.lines).toContain("Not for sale");
    expect(summary.lines.join(" ")).not.toMatch(/\$/);
  });
});

describe("inputs sent to Duna", () => {
  const draft = {
    ...initialDraft(now, "v1"),
    title: " Serve clinic ",
    price: "40.50",
    duration: "90",
  };

  it("builds the session with local start and end", () => {
    expect(sessionInput(draft, "v1", "key")).toMatchObject({
      title: "Serve clinic",
      localStartsAt: "2026-12-02T16:00",
      localEndsAt: "2026-12-02T17:30",
      priceMinor: 4050,
      venueId: "v1",
      idempotencyKey: "key",
    });
  });

  it("builds a service, a good and a plan as before", () => {
    expect(serviceInput({ ...draft, serviceCredits: "2" }, "k")).toMatchObject({
      type: "service",
      allowCredits: true,
      creditCost: 2,
      configuration: { durationMinutes: 90, deliveryMode: "at-club" },
    });
    const good = goodInput(
      { ...draft, goodColors: "Blue, Blue, Red", unitCost: "3", quantity: "4" },
      [{ url: "https://img/1" }, { url: "https://img/2" }],
      "2026-12-01",
      "k",
    );
    expect(good.options).toEqual([{ name: "Color", values: ["Blue", "Red"] }]);
    expect(good.media[1]?.alt).toBe("Serve clinic gallery image 2");
    expect(good.initialInventory).toMatchObject({
      quantity: 4,
      unitCostMinor: 300,
      totalCostMinor: 1200,
      purpose: "sale",
    });
    expect(planInput({ ...draft, planType: "credit-pack" }, "k")).toMatchObject(
      {
        recurringInterval: undefined,
        configuration: { creditsGranted: 10 },
      },
    );
  });
});
