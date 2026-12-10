/**
 * Court rentals in the past, today and ahead, booked by demo people through
 * the real court checkout (quoted, then confirmed at that price; a demo
 * club's payment is simulated). Each is booked a few days before it starts.
 */
import { quoteCourtCheckout, startCourtCheckout } from "../court-checkout";
import type { DemoMoment } from "./clock";
import {
  count,
  type DemoSeedContext,
  demoUrls,
  personActor,
  seedRequest,
} from "./context";

export async function seedRentals(context: DemoSeedContext): Promise<void> {
  const { clock } = context;
  const offset = clock.offset(150);
  const soon: DemoMoment =
    offset.local.slice(0, 10) === clock.today &&
    Number(offset.local.slice(11, 13)) < 20
      ? { local: roundedLocal(offset.local), at: offset.at }
      : clock.day(0, 20);
  // Courts 5 and 6: tournaments and leagues play on courts 1–4.
  const rentals: readonly [string, number, DemoMoment, number][] = [
    ["marcus", 4, clock.day(-9, 17), 90],
    ["marcus", 5, clock.day(-2, 18), 60],
    ["kai", 4, clock.day(-5, 8), 120],
    ["diego", 5, clock.day(-1, 19), 60],
    // Today: one this morning, one later on.
    ["andre", 5, clock.day(0, 7), 60],
    ["marcus", 4, soon, 90],
    // Ahead.
    ["marcus", 4, clock.day(3, 18), 90],
    ["noor", 5, clock.day(5, 9), 60],
    ["felix", 4, clock.day(6, 8), 120],
    ["ivy", 5, clock.day(9, 17, 30), 60],
  ];
  const courts = context.courtIds.length;
  const shortest = Math.min(...context.profile.venue.durationsMinutes);
  for (const [key, sample, start, sampleMinutes] of rentals) {
    // The sample club rents its last two courts; a smaller club, its own.
    const court = courts - 6 + sample;
    const minutes = context.profile.venue.durationsMinutes.includes(
      sampleMinutes,
    )
      ? sampleMinutes
      : shortest;
    const actor = personActor(context, key);
    const bookedAt = new Date(
      Math.min(
        start.at.getTime() - 2 * 86_400_000,
        clock.now.getTime() - 3 * 3_600_000,
      ),
    );
    const request = {
      actor,
      courtId: context.courtIds[Math.max(0, court)]!,
      localStartsAt: start.local,
      durationMinutes: minutes,
      paymentMode: "full" as const,
      participants: [],
      now: bookedAt,
    };
    const quote = await quoteCourtCheckout(request);
    await startCourtCheckout({
      ...request,
      paymentSurface: "hosted",
      inviteDelivery: "self",
      expectedPayNowMinor: quote.payNowMinor,
      expectedTotalMinor: quote.totalMinor,
      policyAccepted: true,
      policyFullScrollConfirmed: true,
      successUrl: demoUrls.success,
      cancelUrl: demoUrls.cancel,
      idempotencyKey: crypto.randomUUID(),
      requestId: seedRequest("rental"),
    });
    count(context, "courtRentals");
  }
}

/** Rentals start on the half hour. */
function roundedLocal(local: string): string {
  const minute = Number(local.slice(14, 16));
  return `${local.slice(0, 14)}${minute < 30 ? "00" : "30"}`;
}
