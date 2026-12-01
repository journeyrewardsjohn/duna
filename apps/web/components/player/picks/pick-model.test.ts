/**
 * My picks says the same thing on the web as in the Player app. Until the
 * model moves to a shared package, this test imports the Player app's own
 * pure module and fails when either side changes a word.
 */
import { describe, expect, it } from "vitest";
import * as app from "../../../../player/src/features/predictions/pick-model";
import * as web from "./pick-model";

const base: web.WalletPick = {
  id: "5a1c3d7e-0000-4000-8000-000000000001",
  marketId: "5a1c3d7e-0000-4000-8000-0000000000aa",
  title: "Who wins the semifinal?",
  selectedLabel: "Team A",
  side: "yes",
  shares: 38.4,
  costCredits: 25,
  payoutCredits: 0,
  status: "open",
  marketStatus: "open",
  subjectType: "pro-match",
  subjectId: "5a1c3d7e-0000-4000-8000-0000000000bb",
  marketPath:
    "/events/sample-open/match/semi/5a1c3d7e-0000-4000-8000-0000000000bb",
  updatedAt: "2026-11-30T17:00:00.000Z",
};

const picks: readonly web.WalletPick[] = [
  base,
  { ...base, id: "p2", marketStatus: "locked", costCredits: 1 },
  { ...base, id: "p3", status: "won", payoutCredits: 38.4 },
  { ...base, id: "p4", status: "lost", side: "no", selectedLabel: "Team B" },
  { ...base, id: "p5", status: "void" },
];

describe("the picks words match the Player app", () => {
  it("carries the credits sentence word for word", () => {
    expect(web.CREDITS_SENTENCE).toBe(app.CREDITS_SENTENCE);
    expect(web.CREDITS_SENTENCE).toBe(
      "Credits are for fun. They are free, cannot be bought or sent to anyone, and have no cash value.",
    );
  });

  it("says each pick the same way", () => {
    for (const pick of picks) {
      const mine = web.pickRow(pick);
      const theirs = app.pickRow(pick);
      expect({
        id: mine.id,
        title: mine.title,
        chip: mine.chip,
        line: mine.line,
        sentence: mine.sentence,
      }).toEqual({
        id: theirs.id,
        title: theirs.title,
        chip: theirs.chip,
        line: theirs.line,
        sentence: theirs.sentence,
      });
    }
  });

  it("keeps the same record", () => {
    for (const set of [picks, picks.slice(0, 2), [picks[4]!], []]) {
      const mine = web.myPicksView(set);
      const theirs = app.myPicksView(set);
      expect(mine.record).toBe(theirs.record);
      expect([mine.wins, mine.losses, mine.voids]).toEqual([
        theirs.wins,
        theirs.losses,
        theirs.voids,
      ]);
      expect(mine.open.map((row) => row.id)).toEqual(
        theirs.open.map((row) => row.id),
      );
      expect(mine.settled.map((row) => row.id)).toEqual(
        theirs.settled.map((row) => row.id),
      );
    }
  });

  it("names balance movements and the crowd the same way", () => {
    for (const kind of [
      "initial-grant",
      "monthly-grant",
      "order-reserve",
      "price-improvement-refund",
      "void-refund",
      "settlement-payout",
      "admin-adjustment",
      "share-sale",
      "something-new",
    ])
      expect(web.ledgerKindText(kind)).toBe(app.ledgerKindText(kind));
    for (const value of [0, 1, 12.34, 1200.6])
      expect(web.creditsText(value)).toBe(app.creditsText(value));
    for (const market of [
      { yesPriceBps: 5_000, participantCount: 0 },
      { yesPriceBps: 6_240, participantCount: 3 },
      { yesPriceBps: 9_990, participantCount: 1 },
    ])
      expect(web.crowdSplit(market)).toEqual(app.crowdSplit(market));
  });

  it("links only to a path of ours", () => {
    expect(web.pickHref("/events/sample-open")).toBe("/events/sample-open");
    expect(web.pickHref("//elsewhere.example")).toBeUndefined();
    expect(web.pickHref("https://elsewhere.example")).toBeUndefined();
    expect(web.pickHref(undefined)).toBeUndefined();
  });
});
