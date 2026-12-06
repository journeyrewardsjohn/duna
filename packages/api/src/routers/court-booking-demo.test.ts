import {
  DEMO_CHARGE_LABEL,
  demoCourtIds,
  resetDemoCourtBooking,
} from "@duna/core/demo/court-booking";
import {
  demoSharedIds,
  resetDemoSharedBookings,
} from "@duna/core/demo/shared-bookings";
import { SHARED_BOOKING_DEFAULTS } from "@duna/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../context";
import { createCaller } from "../router";
import { sharedBookingTermsRow } from "../services/shared-bookings/terms";

// The court checkout in demo mode (no database: CI and Playwright). Every
// answer is parsed by its output schema on the way out, the consent rule is
// the server's, and nothing reaches a payment provider.
describe("court checkout (demo mode)", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    resetDemoSharedBookings();
    resetDemoCourtBooking();
  });
  afterEach(() => vi.unstubAllEnvs());

  // 6:00 PM on 4 December at the venue.
  const now = new Date("2026-12-05T02:00:00.000Z");
  const api = () =>
    createCaller(createApiContext({ actor: createDemoActor(["player"]), now }));
  const key = () => crypto.randomUUID();
  const venueId = demoCourtIds.venue;
  const players = [
    { name: "Maya Reyes", email: "maya@example.com" },
    { name: "Jonah Kim", email: "jonah@example.com" },
    { email: "priya@example.com" },
  ];
  const urls = {
    successUrl: "https://duna.coach/app/venues/x?checkout=success",
    cancelUrl: "https://duna.coach/app/venues/x?checkout=cancelled",
  };

  async function slot() {
    const availability = await api().public.courtAvailability({
      venueId,
      date: "2026-12-05",
      durationMinutes: 90,
    });
    return availability.slots[0]!;
  }

  it("lists the demo club's courts and their free times at the venue's clock", async () => {
    const inventory = await api().public.courtBookingInventory({ venueId });
    expect(inventory.venue).toMatchObject({
      name: "Beach Elite",
      paymentsReady: true,
    });
    expect(inventory.courts.map((court) => court.name)).toEqual([
      "Court 1",
      "Court 2",
      "Court 3",
    ]);
    const first = await slot();
    expect(first).toMatchObject({
      localStartsAt: "2026-12-05T08:00",
      // 8:00 AM Pacific Standard Time.
      startsAt: "2026-12-05T16:00:00.000Z",
      price: { amountMinor: 7200, currency: "USD" },
    });
    // Nothing inside the notice period on the day itself.
    const today = await api().public.courtAvailability({
      venueId,
      date: "2026-12-04",
      durationMinutes: 60,
    });
    expect(
      today.slots.every((row) => Date.parse(row.startsAt) > now.getTime()),
    ).toBe(true);
    await expect(
      api().public.courtBookingInventory({
        venueId: "10000000-0000-4000-8000-000000000002",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("quotes the shares and the all-in cap the owner would agree to", async () => {
    const first = await slot();
    const quote = await api().player.courtCheckoutQuote({
      courtId: first.courtId,
      localStartsAt: first.localStartsAt,
      durationMinutes: 90,
      paymentMode: "split",
      participants: players,
    });
    expect(quote).toMatchObject({
      totalMinor: 7200,
      payNowMinor: 1800,
      participantShareMinor: 1800,
      shareCount: 4,
      sharedPayment: { offered: true, capMinor: 5400 },
    });
    expect(quote.sharedPayment!.consentText).toContain(
      "at most $54.00 in total, including any sales tax",
    );
  });

  it("refuses a split without the agreement or with another cap, in the server's words", async () => {
    const first = await slot();
    const input = {
      courtId: first.courtId,
      localStartsAt: first.localStartsAt,
      durationMinutes: 90,
      paymentMode: "split" as const,
      participants: players,
      expectedPayNowMinor: 1800,
      expectedTotalMinor: 7200,
      policyAccepted: true,
      policyFullScrollConfirmed: true,
      ...urls,
    };
    const serverWords = (ownerGuarantee?: {
      accepted: boolean;
      capMinor: number;
    }) => {
      try {
        sharedBookingTermsRow({
          settings: SHARED_BOOKING_DEFAULTS,
          ownerGuarantee,
          ownerPersonId: key(),
          organizationId: key(),
          totalMinor: 7200,
          ownerShareMinor: 1800,
          currency: "USD",
          endsAt: new Date(first.endsAt),
          timeZone: "America/Los_Angeles",
          now,
        });
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error("The server accepted it.");
    };

    await expect(
      api().player.startCourtCheckout({ ...input, idempotencyKey: key() }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: serverWords(),
    });
    await expect(
      api().player.startCourtCheckout({
        ...input,
        ownerGuarantee: { accepted: false, capMinor: 5400 },
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(
      api().player.startCourtCheckout({
        ...input,
        ownerGuarantee: { accepted: true, capMinor: 5000 },
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: serverWords({ accepted: true, capMinor: 5000 }),
    });
  });

  it("confirms a shared court with no provider, then shows who has paid and each invitation", async () => {
    const first = await slot();
    const idempotencyKey = key();
    const input = {
      courtId: first.courtId,
      localStartsAt: first.localStartsAt,
      durationMinutes: 90,
      paymentMode: "split" as const,
      participants: players,
      expectedPayNowMinor: 1800,
      expectedTotalMinor: 7200,
      ownerGuarantee: { accepted: true, capMinor: 5400 },
      policyAccepted: true,
      policyFullScrollConfirmed: true,
      ...urls,
      idempotencyKey,
    };
    const result = await api().player.startCourtCheckout(input);
    expect(result).toMatchObject({
      mode: "free",
      bookingStatus: "confirmed",
      paymentMode: "split",
      startsAt: first.startsAt,
      charge: {
        lines: [{ label: DEMO_CHARGE_LABEL, amountMinor: 1800 }],
        totalMinor: 1800,
      },
    });
    // No payment page and no payment sheet: nothing is charged.
    expect(result.checkoutUrl).toBeUndefined();
    expect(result.paymentSheet).toBeUndefined();
    expect(result.participants).toHaveLength(3);
    // The same request again is the same booking.
    expect((await api().player.startCourtCheckout(input)).bookingId).toBe(
      result.bookingId,
    );

    const status = await api().player.sharedBookings.booking({
      bookingId: result.bookingId!,
    });
    expect(status).toMatchObject({
      courtName: first.courtName,
      viewerRole: "owner",
      paidCount: 1,
      unpaidCount: 3,
      totalMinor: 7200,
      ownerGuarantee: { capMinor: 5400 },
    });
    expect(status.shares.map((share) => share.displayName)).toEqual([
      "You",
      "Maya Reyes",
      "Jonah Kim",
      "priya@example.com",
    ]);

    const checkout = await api().player.courtCheckoutStatus({
      checkoutSessionId: result.checkoutSessionId!,
    });
    expect(checkout).toMatchObject({
      bookingId: result.bookingId,
      bookingStatus: "confirmed",
      sharePaid: true,
      awaitingParticipants: true,
    });

    const seat = result.participants![0]!;
    const invite = await api().public.courtBookingInvite({
      inviteToken: seat.inviteToken!,
    });
    expect(invite).toMatchObject({
      bookingId: result.bookingId,
      participant: { displayName: "Maya Reyes", shareAmountMinor: 1800 },
      sharedPayment: { afterDeadline: false },
    });
  });

  it("pays a court in full with no provider", async () => {
    const first = await slot();
    const result = await api().player.startCourtCheckout({
      courtId: first.courtId,
      localStartsAt: first.localStartsAt,
      durationMinutes: 90,
      expectedPayNowMinor: 7200,
      expectedTotalMinor: 7200,
      policyAccepted: true,
      policyFullScrollConfirmed: true,
      ...urls,
      idempotencyKey: key(),
    });
    expect(result).toMatchObject({
      mode: "free",
      bookingStatus: "confirmed",
      paymentMode: "full",
      charge: { lines: [{ label: DEMO_CHARGE_LABEL }], totalMinor: 7200 },
    });
    expect(result.participants).toBeUndefined();
  });

  it("opens the demo invitation and pays its share without a provider", async () => {
    const invite = await api().public.courtBookingInvite({
      inviteToken: demoSharedIds.inviteToken,
    });
    expect(invite).toMatchObject({
      bookingId: demoSharedIds.playerBooking,
      organizerName: "Sam Torres",
      bookingStatus: "confirmed",
      available: true,
      participant: { status: "invited", shareAmountMinor: 1800 },
    });
    expect(invite.sharedPayment).toBeDefined();
    const paid = await api().player.startParticipantShareCheckout({
      inviteToken: demoSharedIds.inviteToken,
      policyAccepted: true,
      policyFullScrollConfirmed: true,
      successUrl: "https://duna.coach/app/booking-invite/x?checkout=success",
      cancelUrl: "https://duna.coach/app/booking-invite/x?checkout=cancelled",
      idempotencyKey: key(),
    });
    expect(paid).toMatchObject({
      mode: "free",
      bookingStatus: "confirmed",
      charge: {
        lines: [{ label: DEMO_CHARGE_LABEL, amountMinor: 1800 }],
        totalMinor: 1800,
      },
    });
    expect(paid.checkoutUrl).toBeUndefined();
    expect(
      await api().player.courtCheckoutStatus({
        checkoutSessionId: paid.checkoutSessionId!,
      }),
    ).toMatchObject({ sharePaid: true, bookingStatus: "confirmed" });
    await expect(
      api().public.courtBookingInvite({ inviteToken: key() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
