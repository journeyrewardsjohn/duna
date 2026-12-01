/**
 * M-TOUR: where a pick may be offered on a Duna event, and who may make one.
 * The rule lives on the server: a competitive event (tournament or league),
 * never a match with a junior on it, and never a junior or signed-out
 * person as the one picking. Credits stay free-play only.
 */
import { describe, expect, it } from "vitest";
import type { PersonRole } from "@duna/core";
import { createDemoActor, type ApiActor } from "./context";
import {
  defaultPredictionMarketRules,
  matchPicksAllowed,
  predictionCreditRules,
} from "./prediction-market";
import { createCaller } from "./router";

const matchId = "30000000-0000-4000-8000-000000000001";
const at = "2026-11-30T18:00:00.000Z";

function caller(actor: ApiActor | undefined) {
  return createCaller({
    actor,
    requestId: crypto.randomUUID(),
    now: new Date(at),
  });
}

const ROLES: readonly PersonRole[] = [
  "player",
  "guardian",
  "coach",
  "owner",
  "manager",
  "front-desk",
  "scorekeeper",
  "accountant",
];

describe("where a pick may be offered", () => {
  it.each(["tournament", "league", null, undefined])(
    "allows a competition of adults (%s)",
    (eventKind) => {
      expect(matchPicksAllowed({ eventKind, anyJunior: false })).toBe(true);
    },
  );

  it.each(["clinic", "open-play", "private-lesson", "court-rental", "pickup"])(
    "refuses an event that is not competitive (%s)",
    (eventKind) => {
      expect(matchPicksAllowed({ eventKind, anyJunior: false })).toBe(false);
    },
  );

  it.each(["tournament", "league", "clinic", null])(
    "never allows a match with a junior on it (%s)",
    (eventKind) => {
      expect(matchPicksAllowed({ eventKind, anyJunior: true })).toBe(false);
    },
  );
});

describe("public.matchPicks says yes or no, the same to everyone", () => {
  it("answers a signed-out reader without a reason", async () => {
    const answer = await caller(undefined).public.matchPicks({ matchId });
    expect(Object.keys(answer)).toEqual(["allowed"]);
    // Without the connected database no match can be checked: not offered.
    expect(answer.allowed).toBe(false);
  });

  it.each(ROLES)("answers %s the same", async (role) => {
    const answer = await caller(createDemoActor([role])).public.matchPicks({
      matchId,
    });
    expect(answer).toEqual({ allowed: false });
  });

  it("answers a junior the same", async () => {
    const junior: ApiActor = {
      ...createDemoActor(["player"]),
      ageBand: "teen",
    };
    expect(await caller(junior).public.matchPicks({ matchId })).toEqual({
      allowed: false,
    });
  });
});

describe("who may make a pick", () => {
  const order = {
    matchId,
    side: "A" as const,
    credits: 10,
    limitPriceBps: 5_200,
    idempotencyKey: "30000000-0000-4000-8000-0000000000aa",
  };

  it("refuses a signed-out person", async () => {
    await expect(
      caller(undefined).player.placeMatchPredictionOrder(order),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it.each(["under-13", "teen", "unknown"] as const)(
    "refuses a person whose age band is %s",
    async (ageBand) => {
      const actor: ApiActor = { ...createDemoActor(["player"]), ageBand };
      await expect(
        caller(actor).player.placeMatchPredictionOrder(order),
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      await expect(
        caller(actor).player.placeProMatchPredictionOrder({
          ...order,
          eventSlug: "any-event",
        }),
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    },
  );

  it.each(ROLES)(
    "an adult %s is not offered a pick on a match that has no question",
    async (role) => {
      await expect(
        caller(createDemoActor([role])).player.placeMatchPredictionOrder(order),
      ).rejects.toBeTruthy();
    },
  );
});

describe("credits stay free-play only", () => {
  it("cannot be bought, sent, redeemed or worth anything", () => {
    expect(predictionCreditRules).toMatchObject({
      purchasable: false,
      transferable: false,
      redeemable: false,
      cashValue: false,
      prizes: false,
    });
    expect(
      defaultPredictionMarketRules({
        subjectType: "match",
        yesLabel: "A",
        noLabel: "B",
      }).publicNote,
    ).toContain("free-play only");
  });
});
