import { describe, expect, it } from "vitest";
import {
  CREDITS_SENTENCE,
  crowdSplit,
  ledgerKindText,
  myPicksView,
  pathDestination,
  pickDestination,
  pickOutcomeText,
  pickPhase,
  pickPromptText,
  pickQuote,
  pickRow,
  picksShown,
  settledOnEarlierResult,
  viewerPicks,
  waitingCredits,
  type PickMarket,
  type WalletPick,
} from "./pick-model";

const MATCH = "11111111-1111-4111-8111-111111111111";

function market(overrides: Partial<PickMarket> = {}): PickMarket {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    subjectType: "pro-match",
    subjectId: MATCH,
    title: "Ortega / Lim vs Haas / Brandt",
    yesLabel: "Ortega / Lim",
    noLabel: "Haas / Brandt",
    status: "open",
    yesPriceBps: 6_200,
    noPriceBps: 3_800,
    lastYesPriceBps: 6_200,
    participantCount: 12,
    viewer: { authenticated: true, positions: [], orders: [] },
    ...overrides,
  };
}

function walletPick(overrides: Partial<WalletPick> = {}): WalletPick {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    marketId: "22222222-2222-4222-8222-222222222222",
    title: "Ortega / Lim vs Haas / Brandt",
    selectedLabel: "Ortega / Lim",
    side: "yes",
    shares: 16,
    costCredits: 10,
    payoutCredits: 0,
    status: "open",
    marketStatus: "open",
    subjectType: "pro-match",
    subjectId: MATCH,
    marketPath: `/events/hermosa-open/match/ortega-lim-vs-haas-brandt/${MATCH}`,
    updatedAt: "2026-11-30T18:00:00.000Z",
    ...overrides,
  };
}

describe("where picks are shown", () => {
  it("never on a junior match, whatever the server said", () => {
    expect(picksShown({ junior: true, policy: { allowed: true } })).toBe(false);
    expect(picksShown({ junior: true, policy: undefined })).toBe(false);
  });

  it("only where the server says the event allows them", () => {
    expect(picksShown({ junior: false, policy: { allowed: true } })).toBe(true);
    expect(picksShown({ junior: false, policy: { allowed: false } })).toBe(
      false,
    );
    // No answer yet, or a read that failed, is not a yes.
    expect(picksShown({ junior: false, policy: undefined })).toBe(false);
  });
});

describe("the words about credits", () => {
  it("says credits are free, for fun and worth nothing", () => {
    expect(CREDITS_SENTENCE).toContain("for fun");
    expect(CREDITS_SENTENCE).toContain("no cash value");
    expect(CREDITS_SENTENCE).toContain("cannot be bought");
  });

  it("never uses the words of money or gambling", () => {
    const words = [
      CREDITS_SENTENCE,
      pickPromptText(market(), "open"),
      pickPromptText(market({ participantCount: 0 }), "open"),
      pickPromptText(market(), "closed"),
      pickPromptText(market({ resolvedSide: "yes" }), "settled"),
      pickPromptText(market(), "void"),
      ...(["open", "won", "lost", "void"] as const).map((status) =>
        pickOutcomeText({
          side: "yes",
          label: "Ortega / Lim",
          credits: 10,
          returns: 16,
          paid: 16,
          status,
        }),
      ),
      ...[
        "initial-grant",
        "monthly-grant",
        "order-reserve",
        "void-refund",
        "settlement-payout",
        "price-improvement-refund",
      ].map(ledgerKindText),
    ].join(" ");
    expect(words).not.toMatch(
      /\b(bet|bets|betting|wager|stake|odds|gambl\w*|payout|winnings|jackpot|cash out|deposit|\$)/i,
    );
  });
});

describe("the crowd split", () => {
  it("is two whole numbers out of 100 once someone has picked", () => {
    expect(crowdSplit(market())).toEqual({ yes: 62, no: 38 });
    expect(crowdSplit(market({ yesPriceBps: 9_990 }))).toEqual({
      yes: 99,
      no: 1,
    });
  });

  it("is nothing before anyone has picked (no made-up 50 / 50)", () => {
    expect(
      crowdSplit(market({ participantCount: 0, yesPriceBps: 5_000 })),
    ).toBeNull();
    expect(pickPromptText(market({ participantCount: 0 }), "open")).toBe(
      "Nobody has picked yet.",
    );
  });
});

describe("a pick's price", () => {
  it("returns more for the side fewer people lean to", () => {
    const favourite = pickQuote(market(), "yes", 10);
    const other = pickQuote(market(), "no", 10);
    expect(favourite.returnsCredits).toBeGreaterThanOrEqual(10);
    expect(other.returnsCredits).toBeGreaterThan(favourite.returnsCredits);
  });

  it("leaves room above the price so the pick is made at once", () => {
    const quote = pickQuote(market(), "yes", 10);
    expect(quote.limitPriceBps).toBeGreaterThan(6_200);
    expect(quote.limitPriceBps).toBeLessThanOrEqual(9_900);
    expect(Number.isInteger(quote.limitPriceBps)).toBe(true);
  });

  it("stays inside the server's price range at the edges", () => {
    for (const price of [0, 50, 9_950, 10_000]) {
      for (const side of ["yes", "no"] as const) {
        const quote = pickQuote(market({ lastYesPriceBps: price }), side, 50);
        expect(quote.limitPriceBps).toBeGreaterThanOrEqual(100);
        expect(quote.limitPriceBps).toBeLessThanOrEqual(9_900);
        expect(quote.returnsCredits).toBeGreaterThanOrEqual(50);
      }
    }
  });
});

describe("the state of a pick", () => {
  it("follows the market: open, closed at first serve, settled, voided", () => {
    expect(pickPhase(market())).toBe("open");
    expect(pickPhase(market({ status: "locked" }))).toBe("closed");
    expect(pickPhase(market({ status: "settled" }))).toBe("settled");
    expect(pickPhase(market({ status: "void" }))).toBe("void");
  });

  it("lists the viewer's picks and leaves out an emptied open one", () => {
    const picks = viewerPicks(
      market({
        viewer: {
          authenticated: true,
          positions: [
            {
              side: "no",
              shares: 0,
              costCredits: 0,
              payoutCredits: 0,
              status: "open",
            },
            {
              side: "yes",
              shares: 16,
              costCredits: 10,
              payoutCredits: 0,
              status: "open",
            },
          ],
          orders: [],
        },
      }),
    );
    expect(picks).toEqual([
      {
        side: "yes",
        label: "Ortega / Lim",
        credits: 10,
        returns: 16,
        paid: 0,
        status: "open",
      },
    ]);
    expect(pickOutcomeText(picks[0]!)).toBe(
      "Your pick: 10 credits on Ortega / Lim. Right returns 16.",
    );
  });

  it("counts credits still waiting for the other side", () => {
    expect(
      waitingCredits(
        market({
          viewer: {
            authenticated: true,
            positions: [],
            orders: [
              {
                intent: "buy",
                side: "yes",
                openCredits: 4,
                status: "partially-filled",
              },
              { intent: "buy", side: "yes", openCredits: 9, status: "filled" },
              { intent: "sell", side: "yes", openCredits: 0, status: "open" },
            ],
          },
        }),
      ),
    ).toBe(4);
  });

  it("says what a right, a wrong and a voided pick did", () => {
    const base = {
      side: "yes",
      label: "Ortega / Lim",
      credits: 10,
      returns: 16,
    } as const;
    expect(pickOutcomeText({ ...base, paid: 16, status: "won" })).toBe(
      "You were right. 10 credits returned 16.",
    );
    expect(pickOutcomeText({ ...base, paid: 0, status: "lost" })).toBe(
      "Not this time. 10 credits on Ortega / Lim did not return.",
    );
    expect(pickOutcomeText({ ...base, paid: 10, status: "void" })).toBe(
      "This match was voided. Your 10 credits came back to your balance.",
    );
    expect(
      pickOutcomeText({ ...base, credits: 1, paid: 0, status: "lost" }),
    ).toContain("1 credit on");
  });

  it("says when a result was corrected after picks were settled", () => {
    const settled = market({ status: "settled", resolvedSide: "no" });
    expect(settledOnEarlierResult({ market: settled, winner: "yes" })).toBe(
      true,
    );
    expect(settledOnEarlierResult({ market: settled, winner: "no" })).toBe(
      false,
    );
    // Not settled yet, or no winner on the match: nothing to explain.
    expect(settledOnEarlierResult({ market: market(), winner: "yes" })).toBe(
      false,
    );
    expect(settledOnEarlierResult({ market: settled, winner: undefined })).toBe(
      false,
    );
    expect(
      pickOutcomeText(
        {
          side: "yes",
          label: "Rivera / Cruz",
          credits: 10,
          returns: 12,
          paid: 0,
          status: "lost",
        },
        { corrected: true, settledOn: "Chen / Patel" },
      ),
    ).toBe(
      "Not this time. 10 credits on Rivera / Cruz did not return. The result was corrected after picks were settled on Chen / Patel. Your pick stays as it was settled.",
    );
  });
});

describe("My picks", () => {
  it("splits open from settled and states the record", () => {
    const view = myPicksView([
      walletPick(),
      walletPick({
        id: "a",
        status: "won",
        payoutCredits: 16,
        marketStatus: "settled",
      }),
      walletPick({ id: "b", status: "lost", marketStatus: "settled" }),
      walletPick({
        id: "c",
        status: "void",
        payoutCredits: 10,
        marketStatus: "void",
      }),
    ]);
    expect(view.open).toHaveLength(1);
    expect(view.settled.map((row) => row.chip.text)).toEqual([
      "You were right",
      "Not this time",
      "Voided, returned",
    ]);
    expect(view.record).toBe("1 right, 1 wrong, 1 voided");
  });

  it("has no record before a pick has settled", () => {
    expect(myPicksView([walletPick()]).record).toBeNull();
    expect(myPicksView([]).record).toBeNull();
  });

  it("marks an open pick whose match has begun", () => {
    expect(pickRow(walletPick({ marketStatus: "locked" })).chip.text).toBe(
      "In play",
    );
    expect(pickRow(walletPick()).chip.text).toBe("Open");
  });

  it("links each row to its match", () => {
    expect(pickDestination(walletPick())).toEqual({
      kind: "pro-match",
      eventSlug: "hermosa-open",
      matchId: MATCH,
    });
    expect(
      pickDestination(
        walletPick({
          subjectType: "match",
          marketPath: `/app/matches/${MATCH}`,
        }),
      ),
    ).toEqual({ kind: "event-match", matchId: MATCH });
    expect(
      pickDestination(
        walletPick({
          subjectType: "pro-event-team",
          subjectId: "event:team",
          marketPath: "/events/hermosa-open#prediction-markets",
        }),
      ),
    ).toEqual({ kind: "pro-event", eventSlug: "hermosa-open" });
    expect(
      pickDestination(
        walletPick({
          subjectType: "event-team",
          subjectId: "event:team",
          marketPath: "/events/golden-hour-open#prediction-markets",
        }),
      ),
    ).toEqual({ kind: "event", eventSlug: "golden-hour-open" });
  });

  it("links nowhere rather than somewhere wrong", () => {
    expect(pickDestination(walletPick({ marketPath: "/app/wallet" }))).toEqual({
      kind: "none",
    });
    expect(
      pickDestination(walletPick({ subjectType: "match", subjectId: "nope" })),
    ).toEqual({ kind: "none" });
    expect(pickDestination(walletPick({ subjectType: "other" }))).toEqual({
      kind: "none",
    });
  });

  it("reads a match from a path alone", () => {
    expect(pathDestination(`/events/a%20b/match/x-vs-y/${MATCH}`)).toEqual({
      kind: "pro-match",
      eventSlug: "a b",
      matchId: MATCH,
    });
    expect(pathDestination(`/app/matches/${MATCH}`)).toEqual({
      kind: "event-match",
      matchId: MATCH,
    });
    expect(pathDestination("/events/hermosa-open#prediction-markets")).toEqual({
      kind: "none",
    });
    expect(pathDestination("/app/wallet")).toEqual({ kind: "none" });
  });
});
