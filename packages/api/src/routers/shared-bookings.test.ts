import {
  demoSharedIds,
  resetDemoSharedBookings,
} from "@duna/core/demo/shared-bookings";
import type { PersonRole } from "@duna/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../context";
import { createCaller } from "../router";

// player.sharedBookings and operator.sharedBookings in demo mode (no
// database: CI and Playwright). Every fixture is parsed by its output schema
// on the way out, and the per-role money rules are decided on the server.
describe("shared bookings (demo mode)", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    resetDemoSharedBookings();
  });
  afterEach(() => vi.unstubAllEnvs());

  const now = new Date("2026-12-05T02:00:00.000Z");
  const caller = (...roles: PersonRole[]) =>
    createCaller(createApiContext({ actor: createDemoActor(roles), now }));
  const key = () => crypto.randomUUID();
  const { ownerBooking, balanceBooking, requestToDecide, match } =
    demoSharedIds;

  describe("a player", () => {
    const player = () => caller("player").player.sharedBookings;

    it("sees who has paid, each share, the deadline and one next action", async () => {
      const mine = await player().mine();
      expect(mine.map((booking) => booking.nextAction.kind)).toEqual([
        "nudge",
        "pay-share",
        "pay-balance",
      ]);
      const owned = await player().booking({ bookingId: ownerBooking });
      expect(owned.shares.map((share) => share.state)).toEqual([
        "paid",
        "paid",
        "unpaid",
        "unpaid",
      ]);
      expect(owned).toMatchObject({
        viewerRole: "owner",
        unpaidMinor: 4000,
        ownerGuarantee: { capMinor: 6000 },
      });
      expect(owned.whatHappensNext).toMatch(
        /you are charged \$40\.00 for them, unless they are paid first/,
      );
      expect(owned.ownerGuarantee!.consentText).toContain("at most $60.00");
    });

    it("nudges once, and pays a balance from the notice", async () => {
      expect(
        await player().nudge({
          bookingId: ownerBooking,
          idempotencyKey: key(),
        }),
      ).toEqual({ nudged: 2 });
      expect(
        (await player().booking({ bookingId: ownerBooking })).canNudge,
      ).toBe(false);
      const pay = await player().payBalance({
        bookingId: balanceBooking,
        successUrl: "https://duna.coach/app/play",
        cancelUrl: "https://duna.coach/app/play",
        idempotencyKey: key(),
      });
      expect(pay).toMatchObject({ mode: "hosted", amountMinor: 4000 });
      expect((await player().mine()).map((row) => row.bookingId)).not.toContain(
        balanceBooking,
      );
    });

    it("answers a join request with the tally, and gets notices with their words", async () => {
      const status = await player().match({ pickupSessionId: match });
      expect(status.court).toMatchObject({ state: "held", playersNeeded: 1 });
      expect(status.court!.line).toMatch(/^Court held until .+ to lock it\.$/);
      expect(status.nextAction.kind).toBe("decide-request");
      const [request] = await player().joinRequests();
      expect(request).toMatchObject({
        tally: "1 of 2 approvals",
        mayDecide: true,
      });
      const voted = await player().voteOnJoinRequest({
        requestId: requestToDecide,
        vote: "approve",
        idempotencyKey: key(),
      });
      expect(voted).toMatchObject({
        status: "approved",
        tally: "2 of 2 approvals",
      });
      const notices = await player().notices();
      expect(notices.map((notice) => notice.kind)).toContain("share-final");
      await player().markNoticesRead({ noticeIds: [notices[0]!.id] });
      expect((await player().notices())[0]!.read).toBe(true);
    });
  });

  describe("club staff", () => {
    const staff = (...roles: PersonRole[]) =>
      caller(...roles).operator.sharedBookings;
    const view = async (...roles: PersonRole[]) =>
      staff(...roles).booking({ bookingId: ownerBooking });

    it("shows amounts, the owner's guarantee and the balance to roles that may see money", async () => {
      for (const role of ["owner", "manager", "accountant"] as const) {
        const booking = await view(role);
        expect(booking).toMatchObject({
          totalMinor: 8000,
          unpaidMinor: 4000,
          unpaidCount: 2,
          ownerGuarantee: { capMinor: 6000 },
        });
        expect(booking.shares[2]).toMatchObject({
          state: "unpaid",
          shareMinor: 2000,
        });
        expect(
          (await staff(role).balancesOwed())
            .map((row) => row.amountMinor)
            .sort(),
        ).toEqual([1800, 4000]);
      }
    });

    it("shows the front desk who has paid, without any amount", async () => {
      const booking = await view("front-desk");
      expect(booking.shares.map((share) => share.state)).toEqual([
        "paid",
        "paid",
        "unpaid",
        "unpaid",
      ]);
      expect(booking.unpaidCount).toBe(2);
      expect(JSON.stringify(booking)).not.toMatch(/Minor":\d/);
      expect(booking.ownerGuarantee).toBeUndefined();
      await expect(staff("front-desk").balancesOwed()).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("shows coaches and scorers participation only", async () => {
      for (const role of ["coach", "scorekeeper"] as const) {
        const booking = await view(role);
        expect(booking.shares.map((share) => share.displayName)).toHaveLength(
          4,
        );
        expect(booking.shares.every((share) => share.state === undefined)).toBe(
          true,
        );
        expect(booking.unpaidCount).toBeUndefined();
        expect(booking.settlement).toBeUndefined();
        expect(JSON.stringify(booking)).not.toMatch(/Minor":\d/);
        await expect(staff(role).balancesOwed()).rejects.toMatchObject({
          code: "FORBIDDEN",
        });
        await expect(
          staff(role).waiveBalance({
            bookingId: balanceBooking,
            reason: "Not allowed",
            idempotencyKey: key(),
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        const owes = await caller(role).operator.whoStillOwes();
        expect(owes).toEqual({ moneyVisible: false, bookings: [] });
      }
    });

    it('answers "who still owes for tonight?" from the same read', async () => {
      const owner = await caller("owner").operator.whoStillOwes();
      expect(owner.moneyVisible).toBe(true);
      expect(owner.bookings.map((booking) => booking.unpaidMinor)).toEqual([
        4000, 1800, 4000,
      ]);
      expect(owner.balancesOwed).toHaveLength(2);
      const desk = await caller("front-desk").operator.whoStillOwes();
      expect(desk.moneyVisible).toBe(false);
      expect(desk.bookings.map((booking) => booking.unpaidCount)).toEqual([
        2, 1, 2,
      ]);
      expect(desk.balancesOwed).toBeUndefined();
    });

    it("gives whoever collects at the desk the one share's amount, and nothing more", async () => {
      for (const role of ["front-desk", "coach", "owner"] as const) {
        const share = (await view("owner")).shares[2]!;
        expect(
          await staff(role).deskShareQuote({
            bookingId: ownerBooking,
            participantId: share.participantId,
          }),
        ).toMatchObject({ amountMinor: 2000, currency: "USD", payable: true });
      }
      // The collector's view of the booking itself still carries no amounts.
      expect(JSON.stringify(await view("front-desk"))).not.toMatch(/Minor":\d/);
      expect(JSON.stringify(await view("coach"))).not.toMatch(/Minor":\d/);
      await expect(
        staff("scorekeeper").deskShareQuote({
          bookingId: ownerBooking,
          participantId: (await view("owner")).shares[2]!.participantId,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("quotes and creates an open match where every player pays a place", async () => {
      const slot = {
        courtId: crypto.randomUUID(),
        localStartsAt: "2026-12-12T18:00",
        durationMinutes: 90,
        format: "2s" as const,
      };
      const player = caller("player").player.sharedBookings;
      const quote = await player.quoteOpenMatch(slot);
      expect(quote).toMatchObject({
        placePriceMinor: 1800,
        requiredPlayers: 4,
      });
      expect(
        await player.createOpenMatch({
          ...slot,
          expectedPlacePriceMinor: quote.placePriceMinor,
          idempotencyKey: key(),
        }),
      ).toMatchObject({ placePriceMinor: 1800, slug: `pickup-${match}` });
    });

    it("lets a role that may move money change the club's rules and waive with a reason; nobody else", async () => {
      const settings = await staff("owner").setSettings({
        graceHours: 24,
        halfHoldHours: 10,
        idempotencyKey: key(),
      });
      expect(settings).toMatchObject({
        graceHours: 24,
        halfHoldHours: 10,
        fixed: { shareDeadlineHoursAfterEnd: 2 },
        defaults: { graceHours: 48 },
      });
      for (const role of ["manager", "coach", "front-desk"] as const) {
        await expect(
          staff(role).setSettings({ graceHours: 1, idempotencyKey: key() }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          staff(role).waiveBalance({
            bookingId: balanceBooking,
            reason: "Not allowed",
            idempotencyKey: key(),
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      // A manager reads the list (payments:read) but cannot waive.
      expect(await staff("manager").balancesOwed()).toHaveLength(2);
      await expect(
        staff("owner").waiveBalance({
          bookingId: balanceBooking,
          reason: "x",
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(
        await staff("owner").waiveBalance({
          bookingId: balanceBooking,
          reason: "Card reader was down on the night.",
          idempotencyKey: key(),
        }),
      ).toMatchObject({ status: "waived" });
      expect(
        (await staff("owner").balancesOwed()).map((row) => row.bookingId),
      ).not.toContain(balanceBooking);
      // The desk records a share paid in cash (the existing desk scope).
      expect(
        await staff("front-desk").recordDeskShare({
          bookingId: ownerBooking,
          participantId: (await view("front-desk")).shares[2]!.participantId,
          method: "cash",
          idempotencyKey: key(),
        }),
      ).toMatchObject({ currency: "USD" });
      await expect(
        staff("scorekeeper").recordDeskShare({
          bookingId: ownerBooking,
          participantId: (await view("scorekeeper")).shares[2]!.participantId,
          method: "cash",
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  });
});
