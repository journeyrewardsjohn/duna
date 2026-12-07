/** The venue, its courts, their rate and weekly schedule: operator services. */
import {
  activateCourt,
  createCourt,
  createRatePlan,
  createVenue,
  publishVenue,
} from "../operator-service";
import { DEMO_TIMEZONE } from "./clock";
import { count, type DemoSeedContext, seedRequest } from "./context";

const COURTS = 6;

export async function seedFacility(context: DemoSeedContext): Promise<void> {
  const actor = context.owner;
  const now = context.clock.day(-120, 9).at;
  const rate = await createRatePlan({
    actor,
    name: "Court rental",
    baseAmountMinor: 4_000,
    memberAmountMinor: 3_000,
    nonMemberAmountMinor: 4_000,
    rateUnitMinutes: 60,
    audience: "everyone",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    specificDates: [],
    courtIds: [],
    eligiblePersonIds: [],
    confirmed: true,
    requestId: seedRequest("rate"),
    now,
  });
  const venue = await createVenue({
    actor,
    name: "Harbor Sands Courts",
    locationKind: "private-venue",
    environment: "outdoor",
    description:
      "Six lit sand courts a block from the pier, with a shaded deck and rental balls.",
    capacity: 120,
    amenities: ["Lights", "Showers", "Ball rental", "Shade deck"],
    addressLine1: "1550 Ocean Front Walk",
    locality: "Santa Monica",
    administrativeArea: "CA",
    postalCode: "90401",
    countryCode: "US",
    latitude: 34.0083,
    longitude: -118.4988,
    timezone: DEMO_TIMEZONE,
    temporary: false,
    requestId: seedRequest("venue"),
    now,
  });
  context.venueId = venue.id;
  const weekly = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    startsAtMinute: 7 * 60,
    endsAtMinute: 22 * 60,
    mode: "open" as const,
  }));
  for (let index = 0; index < COURTS; index += 1) {
    const court = await createCourt({
      actor,
      venueId: venue.id,
      name: `Court ${index + 1}`,
      surface: "sand",
      lit: true,
      capacity: 4,
      bookingPolicy: "public",
      ratePlanId: rate.id,
      minimumDurationMinutes: 60,
      maximumDurationMinutes: 180,
      durationOptionsMinutes: [60, 90, 120],
      bookingIncrementMinutes: 30,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      minimumNoticeMinutes: 30,
      maximumAdvanceDays: 60,
      weeklySchedule: weekly,
      requestId: seedRequest("court"),
      now,
    });
    await activateCourt({
      actor,
      courtId: court.id,
      confirmed: true,
      requestId: seedRequest("court-activate"),
      now,
    });
    context.courtIds.push(court.id);
  }
  await publishVenue({
    actor,
    venueId: venue.id,
    confirmed: true,
    requestId: seedRequest("venue-publish"),
    now,
  });
  count(context, "venues");
  count(context, "courts", COURTS);
}
