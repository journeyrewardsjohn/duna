/** The venue, its courts, their rate and weekly schedule: operator services. */
import {
  activateCourt,
  createCourt,
  createRatePlan,
  createVenue,
  publishVenue,
} from "../operator-service";
import { count, type DemoSeedContext, seedRequest } from "./context";

export async function seedFacility(context: DemoSeedContext): Promise<void> {
  const actor = context.owner;
  const venueProfile = context.profile.venue;
  const now = context.clock.day(-120, 9).at;
  const rate = await createRatePlan({
    actor,
    name: "Court rental",
    baseAmountMinor: venueProfile.rateMinor,
    memberAmountMinor: venueProfile.memberRateMinor,
    nonMemberAmountMinor: venueProfile.rateMinor,
    rateUnitMinutes: venueProfile.rateUnitMinutes,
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
    name: venueProfile.name,
    locationKind: "private-venue",
    environment: venueProfile.environment,
    description: venueProfile.description,
    capacity: venueProfile.courts * 20,
    amenities: [...venueProfile.amenities],
    ...(venueProfile.addressLine1
      ? { addressLine1: venueProfile.addressLine1 }
      : {}),
    ...(venueProfile.locality ? { locality: venueProfile.locality } : {}),
    ...(venueProfile.administrativeArea
      ? { administrativeArea: venueProfile.administrativeArea }
      : {}),
    ...(venueProfile.postalCode ? { postalCode: venueProfile.postalCode } : {}),
    countryCode: venueProfile.countryCode,
    ...(venueProfile.latitude !== undefined &&
    venueProfile.longitude !== undefined
      ? { latitude: venueProfile.latitude, longitude: venueProfile.longitude }
      : {}),
    timezone: context.clock.timezone,
    temporary: false,
    requestId: seedRequest("venue"),
    now,
  });
  context.venueId = venue.id;
  const weekly = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    startsAtMinute: venueProfile.opensAtHour * 60,
    endsAtMinute: venueProfile.closesAtHour * 60,
    mode: "open" as const,
  }));
  for (let index = 0; index < venueProfile.courts; index += 1) {
    const court = await createCourt({
      actor,
      venueId: venue.id,
      name: `Court ${index + 1}`,
      surface: "sand",
      lit: true,
      capacity: 4,
      bookingPolicy: "public",
      ratePlanId: rate.id,
      minimumDurationMinutes: Math.min(...venueProfile.durationsMinutes),
      maximumDurationMinutes: Math.max(180, ...venueProfile.durationsMinutes),
      durationOptionsMinutes: [...venueProfile.durationsMinutes],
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
  count(context, "courts", venueProfile.courts);
}
