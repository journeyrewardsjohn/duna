import { describe, expect, it } from "vitest";
import {
  PARTICIPATION_SOLO_PRIVATE_DEFAULT_OPENS_MINUTES,
  readParticipationRuleV2,
  readSoloPrivateOfferRecord,
  resolveParticipationRules,
  serializeParticipationRule,
  soloPrivateLockDecision,
  soloPrivateOfferView,
  validateParticipationRuleV2,
  type SoloPrivateOfferFacts,
} from "./index";
import { readParticipationRules } from "../participation";

// The owner's small group lesson: 2 to 6 players, 2 credits each, called off
// under 2 players 3 hours before the start. Illustrative private price.
const smallGroup = {
  minParticipants: 2,
  minimumPolicy: "cancel",
  lockMinutesBeforeStart: 180,
};
const withOffer = {
  ...smallGroup,
  soloPrivateOffer: { privateCredits: 5 },
};
const context = { capacity: 6, allowCredits: true, creditCost: 2 };

describe("the solo private offer on the rule", () => {
  it("is accepted with a club price and defaults its opening to 24 hours", () => {
    const result = validateParticipationRuleV2(withOffer, context);
    expect(result.issues).toEqual([]);
    expect(result.rule!.soloPrivateOffer).toEqual({
      privateCredits: 5,
      opensMinutesBeforeLock: 1_440,
    });
    expect(PARTICIPATION_SOLO_PRIVATE_DEFAULT_OPENS_MINUTES).toBe(1_440);
  });

  it("is snapshotted and read back with the rule", () => {
    const rule = validateParticipationRuleV2(
      {
        ...withOffer,
        soloPrivateOffer: { privateCredits: 5, opensMinutesBeforeLock: 360 },
      },
      context,
    ).rule!;
    const stored = serializeParticipationRule(rule);
    expect(stored.soloPrivateOffer).toEqual({
      privateCredits: 5,
      opensMinutesBeforeLock: 360,
    });
    expect(readParticipationRuleV2(stored)!.soloPrivateOffer).toEqual({
      privateCredits: 5,
      opensMinutesBeforeLock: 360,
    });
  });

  it("leaves every existing stored rule reading exactly as before", () => {
    const legacy = {
      minParticipants: 2,
      minimumPolicy: "cancel",
      cutoffMinutesBeforeStart: 180,
      settlementBasis: "cutoff",
      creditTiers: [],
    };
    const read = readParticipationRuleV2(legacy)!;
    expect("soloPrivateOffer" in read).toBe(false);
    expect(serializeParticipationRule(read)).not.toHaveProperty(
      "soloPrivateOffer",
    );
    expect(readParticipationRules(legacy, 6)).toEqual(
      readParticipationRules({ ...legacy }, 6),
    );
  });

  it("never reads an offer onto a rule that runs anyway or has no minimum", () => {
    expect(
      readParticipationRuleV2({ ...withOffer, minimumPolicy: "run" })!
        .soloPrivateOffer,
    ).toBeUndefined();
    expect(
      readParticipationRuleV2({ ...withOffer, minParticipants: 1 })!
        .soloPrivateOffer,
    ).toBeUndefined();
    expect(
      readParticipationRuleV2({
        ...smallGroup,
        soloPrivateOffer: { privateCredits: 0 },
      })!.soloPrivateOffer,
    ).toBeUndefined();
  });

  it("refuses an offer without a price, never inventing one", () => {
    expect(
      validateParticipationRuleV2(
        { ...smallGroup, soloPrivateOffer: {} },
        context,
      ).issues,
    ).toEqual([
      "Enter what a private lesson costs, a whole number of credits, 1 or more.",
    ]);
  });

  it("refuses a price below what a player already holds", () => {
    expect(
      validateParticipationRuleV2(
        { ...smallGroup, soloPrivateOffer: { privateCredits: 1 } },
        context,
      ).issues,
    ).toEqual([
      "A private lesson must cost at least 2 credits, what a player already pays to book.",
    ]);
    // A ladder reserves its highest rung: the private must cover it.
    expect(
      validateParticipationRuleV2(
        {
          ...smallGroup,
          tiers: [
            { minParticipants: 2, maxParticipants: 3, creditsPerPlayer: 3 },
            { minParticipants: 4, maxParticipants: 6, creditsPerPlayer: 2 },
          ],
          soloPrivateOffer: { privateCredits: 2 },
        },
        { ...context, creditCost: 3 },
      ).issues,
    ).toEqual([
      "A private lesson must cost at least 3 credits, what a player already pays to book.",
    ]);
  });

  it("refuses the offer where it cannot apply", () => {
    expect(
      validateParticipationRuleV2(
        { ...withOffer, minimumPolicy: "run" },
        context,
      ).issues,
    ).toEqual([
      "A private-lesson offer needs a minimum of 2 or more players and a session that is cancelled when fewer book.",
    ]);
    expect(
      validateParticipationRuleV2(withOffer, {
        ...context,
        allowCredits: false,
      }).issues,
    ).toEqual([
      "A private-lesson offer is paid in credits. Turn on credit payment first.",
    ]);
    expect(
      validateParticipationRuleV2(withOffer, { forClubDefault: true }).issues,
    ).toEqual([
      "A private-lesson offer is set on each offering, not the club default.",
    ]);
  });

  it("bounds when the offer opens", () => {
    for (const opensMinutesBeforeLock of [0, 10, 20_000, 1.5]) {
      expect(
        validateParticipationRuleV2(
          {
            ...smallGroup,
            soloPrivateOffer: { privateCredits: 5, opensMinutesBeforeLock },
          },
          context,
        ).issues,
      ).toEqual([
        "Open the private-lesson offer between 30 minutes and 7 days before we decide.",
      ]);
    }
  });

  it("is never inherited from the club default", () => {
    const resolved = resolveParticipationRules({
      clubDefault: withOffer,
      kind: "service",
      capacity: 6,
    });
    expect(resolved.source).toBe("club-default");
    expect(resolved.rule!.soloPrivateOffer).toBeUndefined();
  });
});

const lockAt = new Date("2026-12-10T14:00:00.000Z");
const rule = readParticipationRuleV2(withOffer)!;
const opensAt = new Date(lockAt.getTime() - 24 * 3_600_000);
const soleBooking = {
  confirmed: true,
  quantity: 1,
  paidWithCredits: true,
  heldCredits: 2,
};

function view(
  overrides: Partial<SoloPrivateOfferFacts> = {},
): ReturnType<typeof soloPrivateOfferView> {
  return soloPrivateOfferView({
    rule,
    lockAt,
    now: new Date(lockAt.getTime() - 3_600_000),
    confirmedPlaces: 1,
    booking: soleBooking,
    ...overrides,
  });
}

describe("the offer's state", () => {
  it("is absent without an offer on the rule", () => {
    expect(
      soloPrivateOfferView({
        rule: readParticipationRuleV2(smallGroup)!,
        lockAt,
        now: lockAt,
        confirmedPlaces: 1,
      }),
    ).toBeUndefined();
  });

  it("opens for the only booked player inside the window, until the lock", () => {
    expect(view()).toEqual({
      status: "open",
      privateCredits: 5,
      heldCredits: 2,
      extraCredits: 3,
      opensAt: opensAt.toISOString(),
      answerBy: lockAt.toISOString(),
      canAnswer: true,
    });
    expect(view({ now: new Date(opensAt.getTime() - 1) })).toMatchObject({
      status: "not-open",
      canAnswer: false,
    });
    expect(view({ now: opensAt })).toMatchObject({
      status: "open",
      canAnswer: true,
    });
    expect(view({ now: lockAt })).toMatchObject({ canAnswer: false });
  });

  it("is not needed once a second player books, or when it runs anyway", () => {
    expect(view({ confirmedPlaces: 2 })).toMatchObject({
      status: "not-needed",
      canAnswer: false,
    });
    expect(view({ confirmedPlaces: 0, booking: undefined })).toMatchObject({
      status: "not-needed",
    });
    expect(view({ forcedRun: true })).toMatchObject({ status: "not-needed" });
    // One booking holding two places already meets the minimum.
    expect(
      view({ booking: { ...soleBooking, quantity: 2 }, confirmedPlaces: 2 }),
    ).toMatchObject({ status: "not-needed" });
  });

  it("says unavailable for a booking not paid with credits", () => {
    expect(
      view({ booking: { ...soleBooking, paidWithCredits: false } }),
    ).toMatchObject({ status: "unavailable", canAnswer: false });
  });

  it("carries the answer until the lock", () => {
    expect(
      view({
        booking: {
          ...soleBooking,
          record: { answer: "accepted", answeredAt: opensAt.toISOString() },
        },
      }),
    ).toMatchObject({
      status: "accepted",
      answer: "accepted",
      answeredAt: opensAt.toISOString(),
      canAnswer: true,
    });
    expect(
      view({ booking: { ...soleBooking, record: { answer: "declined" } } }),
    ).toMatchObject({ status: "declined", canAnswer: true });
  });

  it("reports the decided outcome", () => {
    expect(
      view({
        outcome: "run-under-minimum",
        booking: {
          ...soleBooking,
          record: { answer: "accepted", ranPrivateAt: lockAt.toISOString() },
        },
      }),
    ).toMatchObject({ status: "private", canAnswer: false });
    expect(view({ outcome: "cancel-under-minimum" })).toMatchObject({
      status: "called-off",
    });
    expect(view({ outcome: "minimum-met", confirmedPlaces: 3 })).toMatchObject({
      status: "closed",
    });
    expect(
      view({
        outcome: "run-under-minimum",
        booking: undefined,
        ranPrivate: true,
      }),
    ).toMatchObject({ status: "private" });
  });

  it("shows a session-level view without anyone's answer or credits", () => {
    const session = view({ booking: undefined });
    expect(session).toMatchObject({ status: "open", canAnswer: false });
    expect(session).not.toHaveProperty("heldCredits");
    expect(session).not.toHaveProperty("answer");
  });

  it("reads the stored record leniently", () => {
    expect(
      readSoloPrivateOfferRecord({ answer: "maybe", privateCredits: "5" }),
    ).toEqual({});
    expect(readSoloPrivateOfferRecord("accepted")).toBeUndefined();
  });
});

describe("the lock with a solo private offer", () => {
  const accepted = {
    ...soleBooking,
    record: { answer: "accepted" as const },
  };

  it("runs as a private only for the accepted sole booking", () => {
    expect(
      soloPrivateLockDecision({ rule, confirmedPlaces: 1, booking: accepted }),
    ).toEqual({ kind: "run-private", privateCredits: 5, extraCredits: 3 });
  });

  it("calls it off when the player declined or never answered", () => {
    for (const record of [{ answer: "declined" as const }, undefined, {}]) {
      expect(
        soloPrivateLockDecision({
          rule,
          confirmedPlaces: 1,
          booking: { ...soleBooking, record },
        }),
      ).toEqual({ kind: "default" });
    }
  });

  it("lapses when a second player booked, and never runs late", () => {
    expect(
      soloPrivateLockDecision({ rule, confirmedPlaces: 2, booking: accepted }),
    ).toEqual({ kind: "default" });
    expect(
      soloPrivateLockDecision({
        rule,
        confirmedPlaces: 1,
        booking: accepted,
        late: true,
      }),
    ).toEqual({ kind: "default" });
    expect(
      soloPrivateLockDecision({
        rule,
        confirmedPlaces: 1,
        booking: accepted,
        forcedRun: true,
      }),
    ).toEqual({ kind: "default" });
  });

  it("never charges a booking that holds more than the private price", () => {
    expect(
      soloPrivateLockDecision({
        rule,
        confirmedPlaces: 1,
        booking: { ...accepted, heldCredits: 6 },
      }),
    ).toEqual({ kind: "default" });
  });
});
