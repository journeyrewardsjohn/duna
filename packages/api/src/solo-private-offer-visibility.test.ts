/**
 * The solo private offer in staff read models: every staff role sees that a
 * session has an offer and its state; the credits (the club's private price
 * and what a person adds) reach only payments roles. Tested at the procedure
 * level, through the real router and its output schema, in demo mode.
 */
import { describe, expect, it } from "vitest";
import { participationDemo } from "@duna/core/demo/participation";
import { createDemoActor } from "./context";
import { createCaller } from "./router";

function callerFor(role: "owner" | "coach" | "front-desk") {
  return createCaller({
    actor: createDemoActor([role]),
    requestId: crypto.randomUUID(),
    now: new Date(participationDemo.now),
  });
}

async function offeredSession(role: "owner" | "coach" | "front-desk") {
  const sessions = await callerFor(role).operator.catalogSessionOccurrences();
  const session = sessions.find(
    (entry) => entry.participation?.soloPrivateOffer !== undefined,
  );
  expect(
    session,
    "the demo has a session with a solo private offer",
  ).toBeDefined();
  return session!;
}

describe("operator.catalogSessionOccurrences and the solo private offer", () => {
  it.each(["coach", "front-desk"] as const)(
    "%s sees the offer's state, never its credits",
    async (role) => {
      const session = await offeredSession(role);
      expect(session.participation!.soloPrivateOffer).toMatchObject({
        status: "open",
      });
      expect(session.participation!.soloPrivateOffer).not.toHaveProperty(
        "privateCredits",
      );
      const answered = session.bookings.find(
        (booking) => booking.soloPrivateOffer !== undefined,
      );
      expect(answered?.soloPrivateOffer).toMatchObject({ status: "accepted" });
      expect(answered?.soloPrivateOffer).not.toHaveProperty("extraCredits");
    },
  );

  it("the owner sees the private price and what the player adds", async () => {
    const session = await offeredSession("owner");
    expect(session.participation!.soloPrivateOffer?.privateCredits).toBe(4);
    const answered = session.bookings.find(
      (booking) => booking.soloPrivateOffer !== undefined,
    );
    expect(answered?.soloPrivateOffer?.extraCredits).toBe(2);
  });
});
