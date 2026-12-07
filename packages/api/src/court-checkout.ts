import {
  appliedFees,
  availabilityAlerts,
  auditLog,
  sharedBookingTerms,
  bookingPolicyAcceptances,
  courtBookingParticipants,
  courtBookings,
  courtRatePlanAssignments,
  courts,
  getDatabase,
  getTransactionalDatabase,
  memberships,
  membershipTiers,
  organizationMemberships,
  organizations,
  orderItems,
  orderTaxContexts,
  orders,
  people,
  pickupParticipants,
  pickupSessions,
  ratePlans,
  ratePlanEligiblePeople,
  scheduleBlocks,
  scheduleOverrides,
  schedules,
  venues,
} from "@duna/db";
import {
  calculateOrganizationCommissionFee,
  calculateOperatorProcessingFee,
  priceConsumerOrder,
  selectLowestQualifiedCourtRate,
  type AppliedFee,
  type CourtRatePlanCandidate,
  type CurrencyCode,
} from "@duna/pricing";
import { solveAvailableSlots } from "@duna/scheduling";
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import {
  isDemoOrganization,
  recordSimulatedDemoPayment,
} from "./demo-workspaces";
import type {
  CourtAvailability,
  CourtBookingInventory,
  CourtCancellationPolicy,
  CourtCheckoutResult,
  CourtCheckoutStatus,
} from "./contracts";
import { stableHash } from "./canonical";
import { resolvePickupParticipantForCourtParticipant } from "./court-booking-roster-link";
import { canonicalPublicWebUrl } from "./public-web-url";
import { assertSubjectAuthority, createCourtHold } from "./commerce";
import {
  assertNoBalanceOwed,
  loadSharedBookingSettings,
  loadSharedBookingTerms,
  releaseStaleShareOrder,
  sharedPaymentOffer,
  sharedBookingTermsRow,
  type SharedPaymentOffer,
} from "./services/shared-bookings/terms";
import type { ApiActor } from "./context";
import { ensureCourtBookingMatch } from "./database-repository";
import { hasActiveDunaPlusMembership } from "./membership";
import { loadOrganizationCommissionPolicy } from "./organization-billing";
import {
  calculateNativePaymentTax,
  createCourtBookingPaymentIntent,
  createCourtCheckoutSession,
  ensureCustomerTaxLocation,
  type NativeBillingAddress,
  type NativeTaxCalculation,
  createMobilePaymentCustomerSession,
  automaticTaxEnabledInCurrentStripeMode,
  getStripeClient,
  getOrCreatePlayerStripeCustomer,
  getStripePublishableKey,
  isStripeConfigured,
} from "./payments";
import { sendTemplateSms } from "./sent";
import { MARKETPLACE_TAX_POLICY_VERSION, STRIPE_TAX_CODES } from "./tax-policy";
import {
  daylightStatus,
  loadWeatherForecast,
  weatherAt,
  weatherDay,
} from "./weather";

export class CourtCheckoutError extends Error {
  constructor(
    readonly code:
      | "DATABASE_REQUIRED"
      | "COURT_NOT_FOUND"
      | "RATE_NOT_CONFIGURED"
      | "PAYMENTS_NOT_READY"
      | "INVALID_LOCAL_TIME"
      | "INVALID_DURATION"
      | "POLICY_ACCEPTANCE_REQUIRED"
      | "ALERT_LIMIT_REACHED"
      | "PARTICIPANT_NOT_FOUND"
      | "AMOUNT_MISMATCH"
      | "CHECKOUT_UNAVAILABLE",
    message: string,
  ) {
    super(message);
    this.name = "CourtCheckoutError";
  }
}

const supportedCurrencies: readonly CurrencyCode[] = [
  "USD",
  "CAD",
  "AUD",
  "BRL",
  "EUR",
];

function currencyCode(value: string): CurrencyCode | undefined {
  return supportedCurrencies.includes(value as CurrencyCode)
    ? (value as CurrencyCode)
    : undefined;
}

interface StoredCourtRateCandidate extends CourtRatePlanCandidate {
  readonly organizationId: string;
  readonly currency: CurrencyCode;
}

async function loadCourtRateCandidates(
  courtIds: readonly string[],
  database: ReturnType<typeof getDatabase> = getDatabase(),
): Promise<ReadonlyMap<string, readonly StoredCourtRateCandidate[]>> {
  const result = new Map<string, StoredCourtRateCandidate[]>();
  if (courtIds.length === 0) return result;

  const [courtRows, assignmentRows] = await Promise.all([
    database
      .select({ id: courts.id, primaryRatePlanId: courts.ratePlanId })
      .from(courts)
      .where(inArray(courts.id, [...courtIds])),
    database
      .select({
        courtId: courtRatePlanAssignments.courtId,
        ratePlanId: courtRatePlanAssignments.ratePlanId,
      })
      .from(courtRatePlanAssignments)
      .where(inArray(courtRatePlanAssignments.courtId, [...courtIds])),
  ]);
  const planIdsByCourt = new Map<string, Set<string>>();
  for (const court of courtRows) {
    planIdsByCourt.set(
      court.id,
      new Set(court.primaryRatePlanId ? [court.primaryRatePlanId] : []),
    );
  }
  for (const assignment of assignmentRows) {
    const planIds = planIdsByCourt.get(assignment.courtId) ?? new Set<string>();
    planIds.add(assignment.ratePlanId);
    planIdsByCourt.set(assignment.courtId, planIds);
  }
  const planIds = [
    ...new Set([...planIdsByCourt.values()].flatMap((ids) => [...ids])),
  ];
  if (planIds.length === 0) return result;

  const [planRows, eligibleRows] = await Promise.all([
    database.select().from(ratePlans).where(inArray(ratePlans.id, planIds)),
    database
      .select({
        ratePlanId: ratePlanEligiblePeople.ratePlanId,
        personId: ratePlanEligiblePeople.personId,
      })
      .from(ratePlanEligiblePeople)
      .where(inArray(ratePlanEligiblePeople.ratePlanId, planIds)),
  ]);
  const eligiblePeopleByPlan = new Map<string, string[]>();
  for (const row of eligibleRows) {
    const personIds = eligiblePeopleByPlan.get(row.ratePlanId) ?? [];
    personIds.push(row.personId);
    eligiblePeopleByPlan.set(row.ratePlanId, personIds);
  }
  const candidatesById = new Map<string, StoredCourtRateCandidate>();
  for (const plan of planRows) {
    const currency = currencyCode(plan.currency);
    if (!currency) continue;
    candidatesById.set(plan.id, {
      id: plan.id,
      name: plan.name,
      organizationId: plan.organizationId,
      currency,
      baseAmountMinor: plan.baseAmountMinor,
      memberAmountMinor: plan.memberAmountMinor,
      nonMemberAmountMinor: plan.nonMemberAmountMinor,
      rateUnitMinutes: plan.rateUnitMinutes,
      audience:
        plan.audience === "selected-users" ? "selected-users" : "everyone",
      eligiblePersonIds: eligiblePeopleByPlan.get(plan.id) ?? [],
      weekdays: plan.weekdays,
      startsOn: plan.startsOn,
      endsOn: plan.endsOn,
      specificDates: plan.specificDates,
    });
  }
  for (const courtId of courtIds) {
    result.set(
      courtId,
      [...(planIdsByCourt.get(courtId) ?? [])].flatMap((planId) => {
        const plan = candidatesById.get(planId);
        return plan ? [plan] : [];
      }),
    );
  }
  return result;
}

const defaultCancellationPolicy: CourtCancellationPolicy = {
  title: "Reservation cancellation policy",
  markdown:
    "Cancel at least 24 hours before your reservation for a refund to the original payment method. Later cancellations are non-refundable unless the operator states otherwise.",
  refundBeforeHours: 24,
  lateCancellation: "Non-refundable inside the cancellation window.",
  requireFullScroll: true,
};

export function normalizeCourtCancellationPolicy(
  value: Readonly<Record<string, unknown>> | null | undefined,
): CourtCancellationPolicy {
  if (!value) return defaultCancellationPolicy;
  return {
    title:
      typeof value.title === "string" && value.title.trim()
        ? value.title
        : defaultCancellationPolicy.title,
    markdown:
      typeof value.markdown === "string" && value.markdown.trim()
        ? value.markdown
        : defaultCancellationPolicy.markdown,
    refundBeforeHours:
      typeof value.refundBeforeHours === "number" &&
      Number.isInteger(value.refundBeforeHours) &&
      value.refundBeforeHours >= 0
        ? value.refundBeforeHours
        : defaultCancellationPolicy.refundBeforeHours,
    creditBeforeHours:
      typeof value.creditBeforeHours === "number" &&
      Number.isInteger(value.creditBeforeHours) &&
      value.creditBeforeHours >= 0
        ? value.creditBeforeHours
        : undefined,
    lateCancellation:
      typeof value.lateCancellation === "string"
        ? value.lateCancellation
        : defaultCancellationPolicy.lateCancellation,
    requireFullScroll:
      typeof value.requireFullScroll === "boolean"
        ? value.requireFullScroll
        : true,
  };
}

function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function localMinute(date: string, minute: number): string {
  if (minute === 1440) return `${addCalendarDays(date, 1)}T00:00`;
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${date}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function localDateTime(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function personInitials(displayName: string): string {
  return displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

async function loadVenueOpenMatches(input: {
  readonly venueId: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly timezone: string;
  readonly now: Date;
}): Promise<CourtAvailability["openMatches"]> {
  const database = getDatabase();
  const windowStart = input.now > input.startsAt ? input.now : input.startsAt;
  const matches = await database
    .select({
      id: pickupSessions.id,
      title: pickupSessions.title,
      startsAt: pickupSessions.startsAt,
      endsAt: pickupSessions.endsAt,
      capacity: pickupSessions.capacity,
      format: pickupSessions.format,
      matchType: pickupSessions.matchType,
      genderPreference: pickupSessions.genderPreference,
      approvalRequired: pickupSessions.approvalRequired,
      costMinor: pickupSessions.costMinor,
      currency: pickupSessions.currency,
      ratingMinimum: pickupSessions.ratingMinimum,
      ratingMaximum: pickupSessions.ratingMaximum,
      hostId: people.id,
      hostName: people.displayName,
      hostHandle: people.handle,
      hostAvatarUrl: people.avatarUrl,
    })
    .from(pickupSessions)
    .innerJoin(people, eq(pickupSessions.hostPersonId, people.id))
    .where(
      and(
        eq(pickupSessions.venueId, input.venueId),
        eq(pickupSessions.visibility, "public"),
        eq(pickupSessions.status, "active"),
        gte(pickupSessions.startsAt, windowStart),
        lt(pickupSessions.startsAt, input.endsAt),
        gt(pickupSessions.endsAt, windowStart),
      ),
    )
    .orderBy(asc(pickupSessions.startsAt));
  if (matches.length === 0) return [];

  const participants = await database
    .select({
      pickupSessionId: pickupParticipants.pickupSessionId,
      status: pickupParticipants.status,
      holdExpiresAt: pickupParticipants.holdExpiresAt,
      personId: people.id,
      displayName: people.displayName,
      handle: people.handle,
      avatarUrl: people.avatarUrl,
      personStatus: people.status,
      profileVisibility: people.profileVisibility,
      isMinor: people.isMinor,
    })
    .from(pickupParticipants)
    .innerJoin(people, eq(pickupParticipants.personId, people.id))
    .where(
      inArray(
        pickupParticipants.pickupSessionId,
        matches.map((match) => match.id),
      ),
    );

  return matches.flatMap((match) => {
    const occupied = participants.filter(
      (participant) =>
        participant.pickupSessionId === match.id &&
        (participant.status === "confirmed" ||
          participant.status === "checked-in" ||
          (participant.status === "pending" &&
            Boolean(
              participant.holdExpiresAt &&
              participant.holdExpiresAt > input.now,
            ))),
    );
    const spotsRemaining = Math.max(0, match.capacity - occupied.length);
    if (spotsRemaining === 0) return [];
    const attendees = occupied
      .filter(
        (participant) =>
          (participant.status === "confirmed" ||
            participant.status === "checked-in") &&
          participant.personStatus === "active" &&
          participant.profileVisibility === "public" &&
          !participant.isMinor,
      )
      .map((participant) => ({
        id: participant.personId,
        displayName: participant.displayName,
        handle: participant.handle,
        initials: personInitials(participant.displayName),
        avatarUrl: participant.avatarUrl ?? undefined,
      }));
    return [
      {
        id: match.id,
        slug: `pickup-${match.id}`,
        title: match.title,
        startsAt: match.startsAt.toISOString(),
        endsAt: match.endsAt.toISOString(),
        localStartsAt: localDateTime(match.startsAt, input.timezone),
        localEndsAt: localDateTime(match.endsAt, input.timezone),
        spotsRemaining,
        capacity: match.capacity,
        format: match.format,
        matchType:
          match.matchType === "casual"
            ? ("casual" as const)
            : ("competitive" as const),
        genderPreference:
          match.genderPreference === "mens" ||
          match.genderPreference === "womens" ||
          match.genderPreference === "mixed"
            ? match.genderPreference
            : ("open" as const),
        approvalRequired: match.approvalRequired,
        price: {
          amountMinor: match.costMinor,
          currency: currencyCode(match.currency) ?? "USD",
        },
        ratingRange:
          match.ratingMinimum !== null && match.ratingMaximum !== null
            ? ([match.ratingMinimum, match.ratingMaximum] as const)
            : undefined,
        host: {
          id: match.hostId,
          displayName: match.hostName,
          handle: match.hostHandle,
          initials: personInitials(match.hostName),
          avatarUrl: match.hostAvatarUrl ?? undefined,
        },
        attendees,
      },
    ];
  });
}

function dateOfLocalDateTime(value: string): string {
  return value.slice(0, 10);
}

export interface CourtBookingInviteInput {
  readonly personId?: string;
  readonly name?: string;
  readonly email?: string;
  readonly phoneE164?: string;
}

function formattedParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
    second: value("second"),
  };
}

export function venueWallTimeToUtc(
  localDateTime: string,
  timeZone: string,
): Date {
  const match =
    /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})T(?<hour>\d{2}):(?<minute>\d{2})$/.exec(
      localDateTime,
    );
  if (!match?.groups) {
    throw new CourtCheckoutError(
      "INVALID_LOCAL_TIME",
      "Choose a valid venue date and time.",
    );
  }
  const desired = {
    year: Number(match.groups.year),
    month: Number(match.groups.month),
    day: Number(match.groups.day),
    hour: Number(match.groups.hour),
    minute: Number(match.groups.minute),
    second: 0,
  };
  const desiredEpoch = Date.UTC(
    desired.year,
    desired.month - 1,
    desired.day,
    desired.hour,
    desired.minute,
  );
  let candidate = desiredEpoch;
  try {
    for (let iteration = 0; iteration < 3; iteration += 1) {
      const actual = formattedParts(new Date(candidate), timeZone);
      const actualEpoch = Date.UTC(
        actual.year,
        actual.month - 1,
        actual.day,
        actual.hour,
        actual.minute,
        actual.second,
      );
      candidate += desiredEpoch - actualEpoch;
    }
    const projected = formattedParts(new Date(candidate), timeZone);
    if (
      projected.year !== desired.year ||
      projected.month !== desired.month ||
      projected.day !== desired.day ||
      projected.hour !== desired.hour ||
      projected.minute !== desired.minute
    ) {
      throw new Error("Venue time does not exist");
    }
  } catch {
    throw new CourtCheckoutError(
      "INVALID_LOCAL_TIME",
      "That venue time is invalid or falls inside a daylight-saving transition.",
    );
  }
  return new Date(candidate);
}

export async function loadCourtBookingInventory(
  venueId: string,
): Promise<CourtBookingInventory> {
  if (!process.env.DATABASE_URL) {
    throw new CourtCheckoutError(
      "DATABASE_REQUIRED",
      "Court inventory requires the connected Duna database.",
    );
  }
  const database = getDatabase();
  const venue = (
    await database
      .select({
        id: venues.id,
        name: venues.name,
        description: venues.description,
        city: venues.locality,
        region: venues.administrativeArea,
        timezone: venues.timezone,
        status: venues.status,
        capacity: venues.capacity,
        heroImageUrl: venues.heroImageUrl,
        heroImageTreatmentUrl: venues.heroImageTreatmentUrl,
        amenities: venues.amenities,
        latitude: venues.latitude,
        longitude: venues.longitude,
        addressLine1: venues.addressLine1,
        addressLine2: venues.addressLine2,
        postalCode: venues.postalCode,
        countryCode: venues.countryCode,
        googlePlaceId: venues.googlePlaceId,
        organizationId: organizations.id,
        organizationName: organizations.name,
        organizationSlug: organizations.slug,
        paymentsReady: organizations.stripeChargesEnabled,
      })
      .from(venues)
      .innerJoin(organizations, eq(venues.organizationId, organizations.id))
      .where(eq(venues.id, venueId))
      .limit(1)
  )[0];
  if (!venue || venue.status !== "active") {
    throw new CourtCheckoutError(
      "COURT_NOT_FOUND",
      "Bookable venue was not found.",
    );
  }
  const courtRows = await database
    .select({
      id: courts.id,
      name: courts.name,
      surface: courts.surface,
      lit: courts.lit,
      capacity: courts.capacity,
      status: courts.status,
      bookingPolicy: courts.bookingPolicy,
      minimumDurationMinutes: courts.minimumDurationMinutes,
      maximumDurationMinutes: courts.maximumDurationMinutes,
      durationOptionsMinutes: courts.durationOptionsMinutes,
      bookingIncrementMinutes: courts.bookingIncrementMinutes,
      minimumNoticeMinutes: courts.minimumNoticeMinutes,
      maximumAdvanceDays: courts.maximumAdvanceDays,
      cancellationPolicy: courts.cancellationPolicy,
      rateName: ratePlans.name,
      rateCurrency: ratePlans.currency,
      baseAmountMinor: ratePlans.baseAmountMinor,
      memberAmountMinor: ratePlans.memberAmountMinor,
      nonMemberAmountMinor: ratePlans.nonMemberAmountMinor,
      rateUnitMinutes: ratePlans.rateUnitMinutes,
    })
    .from(courts)
    .leftJoin(ratePlans, eq(courts.ratePlanId, ratePlans.id))
    .where(eq(courts.venueId, venueId))
    .orderBy(asc(courts.name));
  return {
    venue: {
      id: venue.id,
      name: venue.name,
      description: venue.description ?? undefined,
      city: venue.city ?? "City not set",
      region: venue.region ?? "Region not set",
      timezone: venue.timezone,
      organizationId: venue.organizationId,
      organizationName: venue.organizationName,
      organizationSlug: venue.organizationSlug,
      paymentsReady: venue.paymentsReady,
      capacity: venue.capacity,
      heroImageUrl: venue.heroImageUrl ?? undefined,
      heroImageTreatmentUrl: venue.heroImageTreatmentUrl ?? undefined,
      amenities: venue.amenities,
      latitude: venue.latitude ?? undefined,
      longitude: venue.longitude ?? undefined,
      address:
        [
          venue.addressLine1,
          venue.addressLine2,
          [venue.city, venue.region, venue.postalCode]
            .filter(Boolean)
            .join(", "),
          venue.countryCode,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      googlePlaceId: venue.googlePlaceId ?? undefined,
    },
    courts: courtRows.flatMap((court) => {
      if (court.status !== "active" || court.bookingPolicy === "none")
        return [];
      const rateCurrency = court.rateCurrency
        ? currencyCode(court.rateCurrency)
        : undefined;
      return [
        {
          id: court.id,
          name: court.name,
          surface: court.surface,
          lit: court.lit,
          capacity: court.capacity,
          bookingPolicy: court.bookingPolicy,
          minimumDurationMinutes: court.minimumDurationMinutes,
          maximumDurationMinutes: court.maximumDurationMinutes,
          durationOptionsMinutes: court.durationOptionsMinutes,
          bookingIncrementMinutes: court.bookingIncrementMinutes,
          minimumNoticeMinutes: court.minimumNoticeMinutes,
          maximumAdvanceDays: court.maximumAdvanceDays,
          cancellationPolicy: normalizeCourtCancellationPolicy(
            court.cancellationPolicy,
          ),
          pricing:
            court.rateName &&
            rateCurrency &&
            court.baseAmountMinor !== null &&
            court.rateUnitMinutes !== null
              ? {
                  name: court.rateName,
                  currency: rateCurrency,
                  baseAmountMinor: court.baseAmountMinor,
                  memberAmountMinor: court.memberAmountMinor ?? undefined,
                  nonMemberAmountMinor: court.nonMemberAmountMinor ?? undefined,
                  rateUnitMinutes: court.rateUnitMinutes,
                }
              : undefined,
        },
      ];
    }),
  };
}

export async function loadCourtAvailability(input: {
  readonly venueId: string;
  readonly date: string;
  readonly durationMinutes: number;
  readonly now?: Date;
}): Promise<CourtAvailability> {
  if (!process.env.DATABASE_URL) {
    throw new CourtCheckoutError(
      "DATABASE_REQUIRED",
      "Court availability requires the connected Duna database.",
    );
  }
  const now = input.now ?? new Date();
  const inventory = await loadCourtBookingInventory(input.venueId);
  const candidates = inventory.courts.filter((court) =>
    court.durationOptionsMinutes.includes(input.durationMinutes),
  );
  if (candidates.length === 0) {
    throw new CourtCheckoutError(
      "INVALID_DURATION",
      "Choose one of the rental lengths configured by this venue.",
    );
  }
  const dayStart = venueWallTimeToUtc(
    `${input.date}T00:00`,
    inventory.venue.timezone,
  );
  const nextDate = addCalendarDays(input.date, 1);
  const dayEnd = venueWallTimeToUtc(
    `${nextDate}T00:00`,
    inventory.venue.timezone,
  );
  const openMatchesPromise = loadVenueOpenMatches({
    venueId: input.venueId,
    startsAt: dayStart,
    endsAt: dayEnd,
    timezone: inventory.venue.timezone,
    now,
  });
  const courtIds = candidates.map((court) => court.id);
  const database = getDatabase();
  const rateCandidatesByCourt = await loadCourtRateCandidates(courtIds);
  const scheduleRows = await database
    .select({
      id: schedules.id,
      resourceId: schedules.resourceId,
    })
    .from(schedules)
    .where(
      and(
        eq(schedules.resourceType, "court"),
        inArray(schedules.resourceId, courtIds),
      ),
    );
  const scheduleIds = scheduleRows.map((schedule) => schedule.id);
  const [blockRows, overrideRows, bookingRows] = await Promise.all([
    scheduleIds.length > 0
      ? database
          .select()
          .from(scheduleBlocks)
          .where(inArray(scheduleBlocks.scheduleId, scheduleIds))
      : Promise.resolve([]),
    scheduleIds.length > 0
      ? database
          .select()
          .from(scheduleOverrides)
          .where(
            and(
              inArray(scheduleOverrides.scheduleId, scheduleIds),
              lt(scheduleOverrides.startsAt, dayEnd),
              gt(scheduleOverrides.endsAt, dayStart),
            ),
          )
      : Promise.resolve([]),
    database
      .select({
        id: courtBookings.id,
        courtId: courtBookings.courtId,
        startsAt: courtBookings.startsAt,
        endsAt: courtBookings.endsAt,
        bufferBeforeMinutes: courtBookings.bufferBeforeMinutes,
        bufferAfterMinutes: courtBookings.bufferAfterMinutes,
      })
      .from(courtBookings)
      .where(
        and(
          inArray(courtBookings.courtId, courtIds),
          inArray(courtBookings.status, ["held", "confirmed"]),
          lt(courtBookings.startsAt, dayEnd),
          gt(courtBookings.endsAt, dayStart),
          or(
            eq(courtBookings.status, "confirmed"),
            gt(courtBookings.holdExpiresAt, now),
          ),
        ),
      ),
  ]);
  const forecast =
    inventory.venue.latitude !== undefined &&
    inventory.venue.longitude !== undefined
      ? await loadWeatherForecast({
          latitude: inventory.venue.latitude,
          longitude: inventory.venue.longitude,
          timezone: inventory.venue.timezone,
          startsAt: dayStart,
          endsAt: dayEnd,
          now,
        })
      : undefined;
  const openMatches = await openMatchesPromise;
  const forecastDay = weatherDay(forecast, input.date);
  const scheduleById = new Map(
    scheduleRows.map((schedule) => [schedule.id, schedule]),
  );
  const schedulesByCourt = new Map<string, string[]>();
  for (const schedule of scheduleRows) {
    const existing = schedulesByCourt.get(schedule.resourceId) ?? [];
    existing.push(schedule.id);
    schedulesByCourt.set(schedule.resourceId, existing);
  }
  const weekday = new Date(`${input.date}T12:00:00Z`).getUTCDay();
  let excludedAfterDarkCount = 0;
  const slots = candidates.flatMap((court) => {
    const courtScheduleIds = schedulesByCourt.get(court.id) ?? [];
    const recurringBlocks = blockRows.filter(
      (block) =>
        courtScheduleIds.includes(block.scheduleId) &&
        block.weekday === weekday &&
        (!block.effectiveFrom || block.effectiveFrom <= input.date) &&
        (!block.effectiveTo || block.effectiveTo >= input.date),
    );
    const availability = recurringBlocks
      .filter(
        (block) =>
          block.mode === "open" ||
          block.mode === "rentals-only" ||
          block.mode === "members-only",
      )
      .map((block) => ({
        id: block.id,
        resourceId: court.id,
        startsAt: venueWallTimeToUtc(
          localMinute(input.date, block.startsAtMinute),
          inventory.venue.timezone,
        ).toISOString(),
        endsAt: venueWallTimeToUtc(
          localMinute(input.date, block.endsAtMinute),
          inventory.venue.timezone,
        ).toISOString(),
        mode: block.mode,
      }));
    const hasConfiguredSchedule = courtScheduleIds.length > 0;
    if (!hasConfiguredSchedule) {
      availability.push({
        id: `default-${court.id}`,
        resourceId: court.id,
        startsAt: venueWallTimeToUtc(
          `${input.date}T08:00`,
          inventory.venue.timezone,
        ).toISOString(),
        endsAt: venueWallTimeToUtc(
          `${input.date}T22:00`,
          inventory.venue.timezone,
        ).toISOString(),
        mode: "rentals-only",
      });
    }
    const matchingOverrides = overrideRows.filter(
      (override) =>
        scheduleById.get(override.scheduleId)?.resourceId === court.id,
    );
    for (const override of matchingOverrides) {
      if (
        override.mode === "open" ||
        override.mode === "rentals-only" ||
        override.mode === "members-only"
      ) {
        availability.push({
          id: override.id,
          resourceId: court.id,
          startsAt: override.startsAt.toISOString(),
          endsAt: override.endsAt.toISOString(),
          mode: override.mode,
        });
      }
    }
    const busyRanges = [
      ...bookingRows
        .filter((booking) => booking.courtId === court.id)
        .map((booking) => ({
          id: booking.id,
          resourceId: court.id,
          startsAt: new Date(
            booking.startsAt.getTime() - booking.bufferBeforeMinutes * 60_000,
          ).toISOString(),
          endsAt: new Date(
            booking.endsAt.getTime() + booking.bufferAfterMinutes * 60_000,
          ).toISOString(),
          kind: "booking" as const,
        })),
      ...matchingOverrides
        .filter(
          (override) =>
            override.mode === "blocked" || override.mode === "maintenance",
        )
        .map((override) => ({
          id: override.id,
          resourceId: court.id,
          startsAt: override.startsAt.toISOString(),
          endsAt: override.endsAt.toISOString(),
          kind: "blackout" as const,
        })),
    ];
    const noticeBoundary = new Date(
      now.getTime() + court.minimumNoticeMinutes * 60_000,
    );
    const advanceBoundary = new Date(
      now.getTime() + court.maximumAdvanceDays * 24 * 60 * 60_000,
    );
    const solved = solveAvailableSlots({
      courtIds: [court.id],
      durationMinutes: input.durationMinutes,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      incrementMinutes: court.bookingIncrementMinutes,
      window: {
        startsAt: dayStart.toISOString(),
        endsAt: dayEnd.toISOString(),
      },
      allowedModes: ["open", "rentals-only", "members-only"],
      courtAvailability: availability,
      busyRanges,
    }).filter(
      (slot) =>
        new Date(slot.startsAt) >= noticeBoundary &&
        new Date(slot.endsAt) <= advanceBoundary,
    );
    const publicRate = selectLowestQualifiedCourtRate({
      plans: rateCandidatesByCourt.get(court.id) ?? [],
      localDate: input.date,
      durationMinutes: input.durationMinutes,
      isMember: false,
    });
    const selectedPlan = publicRate
      ? (rateCandidatesByCourt.get(court.id) ?? []).find(
          (plan) => plan.id === publicRate.planId,
        )
      : undefined;
    const price =
      publicRate && selectedPlan
        ? {
            amountMinor: publicRate.amountMinor,
            currency: selectedPlan.currency,
          }
        : undefined;
    return solved.flatMap((slot) => {
      const startsAt = new Date(slot.startsAt);
      const endsAt = new Date(slot.endsAt);
      const slotDaylightStatus = daylightStatus(startsAt, endsAt, forecastDay);
      if (!court.lit && slotDaylightStatus !== "daylight") {
        excludedAfterDarkCount += 1;
        return [];
      }
      return [
        {
          courtId: court.id,
          courtName: court.name,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          localStartsAt: localDateTime(startsAt, inventory.venue.timezone),
          localEndsAt: localDateTime(endsAt, inventory.venue.timezone),
          durationMinutes: input.durationMinutes,
          price,
          daylightStatus: slotDaylightStatus,
          weather: weatherAt(forecast, startsAt),
        },
      ];
    });
  });
  return {
    venueId: input.venueId,
    date: input.date,
    durationMinutes: input.durationMinutes,
    timezone: inventory.venue.timezone,
    generatedAt: now.toISOString(),
    forecast,
    excludedAfterDarkCount,
    openMatches,
    slots: slots.sort(
      (left, right) =>
        Date.parse(left.startsAt) - Date.parse(right.startsAt) ||
        left.courtName.localeCompare(right.courtName),
    ),
  };
}

export async function createAvailabilityAlert(input: {
  readonly actor: ApiActor;
  readonly venueId: string;
  readonly courtId?: string;
  readonly targetDate: string;
  readonly earliestMinute: number;
  readonly latestMinute: number;
  readonly durationMinutes: number;
  readonly channel: "sms" | "push" | "in-app";
  readonly now: Date;
}): Promise<{
  readonly alertId?: string;
  readonly created: boolean;
  readonly status: "active";
  readonly freeAlertsRemaining: number;
  readonly premiumRequired: boolean;
}> {
  if (!process.env.DATABASE_URL) {
    throw new CourtCheckoutError(
      "DATABASE_REQUIRED",
      "Availability alerts require the connected Duna database.",
    );
  }
  const inventory = await loadCourtBookingInventory(input.venueId);
  const targetCourts = input.courtId
    ? inventory.courts.filter((court) => court.id === input.courtId)
    : inventory.courts;
  if (
    targetCourts.length === 0 ||
    !targetCourts.some((court) =>
      court.durationOptionsMinutes.includes(input.durationMinutes),
    )
  ) {
    throw new CourtCheckoutError(
      "INVALID_DURATION",
      "The selected venue or court does not offer that rental length.",
    );
  }
  const database = getDatabase();
  const hasDunaPlus = await hasActiveDunaPlusMembership(
    input.actor.personId,
    input.now,
  );
  const existing = await database.query.availabilityAlerts.findFirst({
    where: and(
      eq(availabilityAlerts.personId, input.actor.personId),
      eq(availabilityAlerts.venueId, input.venueId),
      input.courtId
        ? eq(availabilityAlerts.courtId, input.courtId)
        : sql`${availabilityAlerts.courtId} IS NULL`,
      eq(availabilityAlerts.targetDate, input.targetDate),
      eq(availabilityAlerts.durationMinutes, input.durationMinutes),
      eq(availabilityAlerts.status, "active"),
    ),
  });
  if (existing) {
    return {
      alertId: existing.id,
      created: false,
      status: "active",
      freeAlertsRemaining: hasDunaPlus ? 999 : 0,
      premiumRequired: false,
    };
  }
  const countRows = await database
    .select({ count: sql<number>`count(*)::integer` })
    .from(availabilityAlerts)
    .where(
      and(
        eq(availabilityAlerts.personId, input.actor.personId),
        eq(availabilityAlerts.status, "active"),
      ),
    );
  const activeCount = countRows[0]?.count ?? 0;
  if (!hasDunaPlus && activeCount >= 1) {
    return {
      created: false,
      status: "active",
      freeAlertsRemaining: 0,
      premiumRequired: true,
    };
  }
  const created = (
    await database
      .insert(availabilityAlerts)
      .values({
        personId: input.actor.personId,
        venueId: input.venueId,
        courtId: input.courtId,
        targetDate: input.targetDate,
        earliestMinute: input.earliestMinute,
        latestMinute: input.latestMinute,
        durationMinutes: input.durationMinutes,
        channel: input.channel,
        status: "active",
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning({ id: availabilityAlerts.id })
  )[0];
  if (!created) {
    throw new CourtCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "The availability alert could not be created.",
    );
  }
  return {
    alertId: created.id,
    created: true,
    status: "active",
    freeAlertsRemaining: hasDunaPlus ? 999 : Math.max(0, 1 - activeCount - 1),
    premiumRequired: false,
  };
}

export async function checkoutResource(courtId: string) {
  const row = (
    await getDatabase()
      .select({
        courtId: courts.id,
        courtName: courts.name,
        courtStatus: courts.status,
        venueId: venues.id,
        venueName: venues.name,
        venueStatus: venues.status,
        timezone: venues.timezone,
        venueAddressLine1: venues.addressLine1,
        venueAddressLine2: venues.addressLine2,
        venueLocality: venues.locality,
        venueAdministrativeArea: venues.administrativeArea,
        venuePostalCode: venues.postalCode,
        venueCountryCode: venues.countryCode,
        organizationId: organizations.id,
        organizationName: organizations.name,
        stripeAccountId: organizations.stripeAccountId,
        stripeChargesEnabled: organizations.stripeChargesEnabled,
        stripeTaxEnabled: organizations.stripeTaxEnabled,
        bookingPolicy: courts.bookingPolicy,
        minimumDurationMinutes: courts.minimumDurationMinutes,
        maximumDurationMinutes: courts.maximumDurationMinutes,
        durationOptionsMinutes: courts.durationOptionsMinutes,
        bookingIncrementMinutes: courts.bookingIncrementMinutes,
        bufferBeforeMinutes: courts.bufferBeforeMinutes,
        bufferAfterMinutes: courts.bufferAfterMinutes,
        minimumNoticeMinutes: courts.minimumNoticeMinutes,
        maximumAdvanceDays: courts.maximumAdvanceDays,
        cancellationPolicy: courts.cancellationPolicy,
        ratePlanId: ratePlans.id,
        rateOrganizationId: ratePlans.organizationId,
        rateName: ratePlans.name,
        currency: ratePlans.currency,
        baseAmountMinor: ratePlans.baseAmountMinor,
        memberAmountMinor: ratePlans.memberAmountMinor,
        nonMemberAmountMinor: ratePlans.nonMemberAmountMinor,
        rateUnitMinutes: ratePlans.rateUnitMinutes,
      })
      .from(courts)
      .innerJoin(venues, eq(courts.venueId, venues.id))
      .innerJoin(organizations, eq(venues.organizationId, organizations.id))
      .leftJoin(ratePlans, eq(courts.ratePlanId, ratePlans.id))
      .where(eq(courts.id, courtId))
      .limit(1)
  )[0];
  if (!row) {
    throw new CourtCheckoutError("COURT_NOT_FOUND", "Court was not found.");
  }
  if (
    row.courtStatus !== "active" ||
    row.venueStatus !== "active" ||
    row.bookingPolicy === "none"
  ) {
    throw new CourtCheckoutError(
      "COURT_NOT_FOUND",
      "This court is not open for consumer booking.",
    );
  }
  return {
    ...row,
    currency: row.currency ? (currencyCode(row.currency) ?? "USD") : "USD",
    rateUnitMinutes: row.rateUnitMinutes ?? 60,
  };
}

async function hasOrganizationMembership(
  input: {
    readonly personId: string;
    readonly organizationId: string;
  },
  database: ReturnType<typeof getDatabase> = getDatabase(),
): Promise<boolean> {
  const [staff, member] = await Promise.all([
    database.query.organizationMemberships.findFirst({
      where: and(
        eq(organizationMemberships.personId, input.personId),
        eq(organizationMemberships.organizationId, input.organizationId),
        eq(organizationMemberships.active, true),
      ),
    }),
    database
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
      .where(
        and(
          eq(memberships.personId, input.personId),
          eq(membershipTiers.organizationId, input.organizationId),
          inArray(memberships.status, ["active", "trialing"]),
        ),
      )
      .limit(1)
      .then((rows) => rows[0]),
  ]);
  return Boolean(staff || member);
}

/**
 * Duplicate invitees are collapsed the same way for quotes and for checkout so a
 * displayed share and a charged share can never be computed from different
 * participant counts.
 */
/**
 * Sales tax on the shares the owner might have to cover, worked out at
 * booking from the tax location already on their payment customer, so the
 * cap they agree to is one all-in figure. Zero when tax is off or cannot be
 * known yet (then an automatic charge that tax would push past the cap is
 * not made; the owner is asked to pay instead).
 */
async function estimateSharedCapTax(input: {
  readonly resource: Awaited<ReturnType<typeof checkoutResource>>;
  readonly buyerPersonId: string;
  readonly otherSharesMinor: number;
  readonly currency: CurrencyCode;
}): Promise<number> {
  if (
    input.otherSharesMinor <= 0 ||
    !isStripeConfigured() ||
    !automaticTaxEnabledInCurrentStripeMode(input.resource.stripeTaxEnabled)
  ) {
    return 0;
  }
  const buyer = await getDatabase().query.people.findFirst({
    where: eq(people.id, input.buyerPersonId),
  });
  if (!buyer?.stripeCustomerId) return 0;
  try {
    const tax = await calculateNativePaymentTax({
      customerId: buyer.stripeCustomerId,
      currency: input.currency,
      lines: [
        {
          reference: "shared-cap",
          amountMinor: input.otherSharesMinor,
          stripeTaxCode: STRIPE_TAX_CODES.singleUseFacilityAccess,
        },
      ],
    });
    return Math.max(0, tax.taxMinor);
  } catch {
    return 0;
  }
}

export function dedupeCourtBookingInvites(input: {
  readonly participants: readonly CourtBookingInviteInput[];
  readonly actorPersonId: string;
  readonly subjectPersonId: string;
}): readonly CourtBookingInviteInput[] {
  const key = (participant: CourtBookingInviteInput) =>
    participant.personId ??
    participant.email?.trim().toLowerCase() ??
    participant.phoneE164?.trim();
  return input.participants.filter((participant, index, all) => {
    const participantKey = key(participant);
    return (
      Boolean(participantKey) &&
      all.findIndex((candidate) => key(candidate) === participantKey) ===
        index &&
      participant.personId !== input.actorPersonId &&
      participant.personId !== input.subjectPersonId
    );
  });
}

export interface CourtCheckoutPricing {
  readonly subtotalMinor: number;
  readonly consumerFees: readonly AppliedFee[];
  readonly feeTotalMinor: number;
  readonly totalMinor: number;
  readonly payNowMinor: number;
  readonly organizerShareMinor: number;
  readonly participantShareMinor: number;
  readonly shareCount: number;
  readonly currency: CurrencyCode;
  readonly rateUnitMinutes: number;
  readonly ratePlanId: string;
  readonly ratePlanName: string;
  readonly priceKind: "base" | "public" | "member";
  readonly memberRateApplied: boolean;
  readonly dunaPlusApplied: boolean;
}

export interface CourtRate {
  /** The rate for the slot, before any consumer fee. */
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly rateUnitMinutes: number;
  readonly planId: string;
  readonly planName: string;
  readonly priceKind: "base" | "public" | "member";
}

/**
 * The court's own rate for one slot: the lowest qualifying rate plan for the
 * person (member price when they belong to the club) on that local date.
 * Shared by the player checkout (`priceCourtCheckout`, which adds the
 * consumer fees) and the front desk (`operator.schedule.*`, SCHED-API). A
 * person-less walk-in is priced as a non-member.
 */
export async function priceCourtRate(input: {
  readonly courtId: string;
  readonly organizationId: string;
  readonly subjectPersonId?: string;
  /** The slot's local date in the place's time zone (YYYY-MM-DD). */
  readonly localDate: string;
  readonly durationMinutes: number;
  /** A caller's transaction (the desk prices inside the write). */
  readonly database?: ReturnType<typeof getDatabase>;
}): Promise<CourtRate> {
  const database = input.database ?? getDatabase();
  const [organizationMember, candidates] = await Promise.all([
    input.subjectPersonId
      ? hasOrganizationMembership(
          {
            personId: input.subjectPersonId,
            organizationId: input.organizationId,
          },
          database,
        )
      : Promise.resolve(false),
    loadCourtRateCandidates([input.courtId], database),
  ]);
  const applicableCandidates = (candidates.get(input.courtId) ?? []).filter(
    (plan) => plan.organizationId === input.organizationId,
  );
  const selectedRate = selectLowestQualifiedCourtRate({
    plans: applicableCandidates,
    localDate: input.localDate,
    durationMinutes: input.durationMinutes,
    isMember: organizationMember,
    personId: input.subjectPersonId,
  });
  const selectedPlan = selectedRate
    ? applicableCandidates.find((plan) => plan.id === selectedRate.planId)
    : undefined;
  if (!selectedRate || !selectedPlan) {
    throw new CourtCheckoutError(
      "RATE_NOT_CONFIGURED",
      "No court rate applies to this player and date.",
    );
  }
  return {
    amountMinor: selectedRate.amountMinor,
    currency: selectedPlan.currency,
    rateUnitMinutes: selectedRate.rateUnitMinutes,
    planId: selectedRate.planId,
    planName: selectedRate.planName,
    priceKind: selectedRate.priceKind,
  };
}

/**
 * The single source of truth for what a court reservation costs the buyer.
 * `quoteCourtCheckout` and `startCourtCheckout` both price through this so the
 * amount a player confirms is the amount Stripe is asked to charge.
 */
async function priceCourtCheckout(input: {
  readonly resource: Awaited<ReturnType<typeof checkoutResource>>;
  readonly buyerPersonId: string;
  readonly subjectPersonId: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly paymentMode: "full" | "split";
  readonly invitedCount: number;
  readonly now: Date;
}): Promise<CourtCheckoutPricing> {
  const { resource } = input;
  const [selectedRate, hasDunaPlus] = await Promise.all([
    priceCourtRate({
      courtId: resource.courtId,
      organizationId: resource.organizationId,
      subjectPersonId: input.subjectPersonId,
      localDate: dateOfLocalDateTime(input.localStartsAt),
      durationMinutes: input.durationMinutes,
    }),
    hasActiveDunaPlusMembership(input.buyerPersonId, input.now),
  ]);
  const subtotalMinor = selectedRate.amountMinor;
  const priced = priceConsumerOrder({
    currency: selectedRate.currency,
    isDunaPlus: hasDunaPlus,
    items: [
      {
        id: resource.courtId,
        kind: "booking",
        description: `${resource.venueName} · ${resource.courtName}`,
        quantity: 1,
        unitAmountMinor: subtotalMinor,
      },
    ],
  });
  const feeTotalMinor = priced.fees.reduce(
    (total, fee) => total + fee.amountMinor,
    0,
  );
  const shareCount = input.paymentMode === "split" ? input.invitedCount + 1 : 1;
  const splitting = input.paymentMode === "split" && priced.totalMinor > 0;
  if (splitting && priced.totalMinor < shareCount) {
    throw new CourtCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "There are too many payment shares for this booking total.",
    );
  }
  const participantShareMinor = splitting
    ? Math.floor(priced.totalMinor / shareCount)
    : priced.totalMinor;
  const organizerShareMinor = splitting
    ? participantShareMinor +
      (priced.totalMinor - participantShareMinor * shareCount)
    : priced.totalMinor;
  return {
    subtotalMinor: priced.subtotalMinor,
    consumerFees: priced.fees,
    feeTotalMinor,
    totalMinor: priced.totalMinor,
    payNowMinor: organizerShareMinor,
    organizerShareMinor,
    participantShareMinor,
    shareCount,
    currency: priced.currency,
    rateUnitMinutes: selectedRate.rateUnitMinutes,
    ratePlanId: selectedRate.planId,
    ratePlanName: selectedRate.planName,
    priceKind: selectedRate.priceKind,
    memberRateApplied: selectedRate.priceKind === "member",
    dunaPlusApplied: hasDunaPlus,
  };
}

function formatMinor(amountMinor: number, currency: CurrencyCode): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
    amountMinor / 100,
  );
}

/**
 * Refuses the charge when the buyer confirmed a different amount than the one
 * this request would capture. Both values are required: a payment surface must
 * render an authoritative quote before it can create a hold or a charge.
 */
export function assertConfirmedCourtAmount(input: {
  readonly quote: CourtCheckoutPricing;
  readonly expectedPayNowMinor: number;
  readonly expectedTotalMinor: number;
}): void {
  const { quote } = input;
  const mismatch =
    input.expectedPayNowMinor !== quote.payNowMinor ||
    input.expectedTotalMinor !== quote.totalMinor;
  if (!mismatch) return;
  throw new CourtCheckoutError(
    "AMOUNT_MISMATCH",
    `This reservation now costs ${formatMinor(quote.payNowMinor, quote.currency)} of a ${formatMinor(quote.totalMinor, quote.currency)} total. Nothing was charged. Review the new price and confirm again.`,
  );
}

/**
 * Read-only price for the signed-in buyer. Clients render this and echo
 * `payNowMinor` back through `startCourtCheckout` so a stale or public price can
 * never be charged silently.
 */
export async function quoteCourtCheckout(input: {
  readonly actor: ApiActor;
  readonly subjectPersonId?: string;
  readonly courtId: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly paymentMode: "full" | "split";
  readonly participants: readonly CourtBookingInviteInput[];
  readonly now: Date;
}): Promise<
  CourtCheckoutPricing & { readonly sharedPayment: SharedPaymentOffer }
> {
  if (!process.env.DATABASE_URL) {
    throw new CourtCheckoutError(
      "DATABASE_REQUIRED",
      "Court checkout requires the connected Duna database.",
    );
  }
  const subjectPersonId = input.subjectPersonId ?? input.actor.personId;
  await assertSubjectAuthority({ actor: input.actor, subjectPersonId });
  const resource = await checkoutResource(input.courtId);
  const quotedStartsAt = venueWallTimeToUtc(
    input.localStartsAt,
    resource.timezone,
  );
  if (!resource.durationOptionsMinutes.includes(input.durationMinutes)) {
    throw new CourtCheckoutError(
      "INVALID_DURATION",
      "Choose one of the rental lengths configured by this venue.",
    );
  }
  const quote = await priceCourtCheckout({
    resource,
    buyerPersonId: input.actor.personId,
    subjectPersonId,
    localStartsAt: input.localStartsAt,
    durationMinutes: input.durationMinutes,
    paymentMode: input.paymentMode,
    invitedCount: dedupeCourtBookingInvites({
      participants: input.participants,
      actorPersonId: input.actor.personId,
      subjectPersonId,
    }).length,
    now: input.now,
  });
  return {
    ...quote,
    sharedPayment: await sharedPaymentOffer({
      organizationId: resource.organizationId,
      ownerPersonId: input.actor.personId,
      totalMinor: quote.totalMinor,
      ownerShareMinor: quote.organizerShareMinor,
      currency: quote.currency,
      endsAt: new Date(
        quotedStartsAt.getTime() + input.durationMinutes * 60_000,
      ),
      timeZone: resource.timezone,
      estimatedTaxMinor:
        input.paymentMode === "split"
          ? await estimateSharedCapTax({
              resource,
              buyerPersonId: input.actor.personId,
              otherSharesMinor: quote.totalMinor - quote.organizerShareMinor,
              currency: quote.currency,
            })
          : 0,
    }),
  };
}

async function sendBookingInviteSms(input: {
  readonly participantRows: readonly {
    readonly id: string;
    readonly invitedName: string | null;
    readonly invitedPhoneE164: string | null;
    readonly inviteToken: string;
    readonly role: string;
    readonly shareAmountMinor: number;
  }[];
  readonly organizationId: string;
  readonly organizerName: string;
  readonly venueName: string;
  readonly courtName: string;
  readonly startsAt: Date;
  readonly timeZone: string;
  readonly currency: string;
  readonly applicationOrigin: string;
  /** Shared payment: the deadline the invitation states. */
  readonly shareDeadlineAt?: Date;
}): Promise<void> {
  const startsAt = new Intl.DateTimeFormat("en-US", {
    timeZone: input.timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(input.startsAt);
  await Promise.all(
    input.participantRows
      .filter(
        (participant) =>
          participant.role !== "organizer" &&
          Boolean(participant.invitedPhoneE164),
      )
      .map(async (participant) => {
        try {
          await sendTemplateSms({
            organizationId: input.organizationId,
            to: participant.invitedPhoneE164!,
            idempotencyKey: `court-invite-${participant.id}`,
            parameters: {
              invitee_name: participant.invitedName ?? "Player",
              organizer_name: input.organizerName,
              venue_name: input.venueName,
              court_name: input.courtName,
              starts_at: startsAt,
              // The same template and channel as before; under shared
              // payment the amount also carries the deadline and what
              // happens then.
              share_amount: `${new Intl.NumberFormat("en-US", {
                style: "currency",
                currency: input.currency,
              }).format(participant.shareAmountMinor / 100)}${
                input.shareDeadlineAt && participant.shareAmountMinor > 0
                  ? ` (pay by ${new Intl.DateTimeFormat("en-US", {
                      timeZone: input.timeZone,
                      weekday: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    }).format(
                      input.shareDeadlineAt,
                    )}; after that ${input.organizerName} is charged your share)`
                  : ""
              }`,
              invite_url: canonicalPublicWebUrl(
                `/app/booking-invite/${participant.inviteToken}`,
                input.applicationOrigin,
              ),
            },
          });
        } catch {
          // Checkout remains successful. The invitation can be retried from HQ.
        }
      }),
  );
}

export async function startCourtCheckout(input: {
  readonly actor: ApiActor;
  readonly subjectPersonId?: string;
  readonly courtId: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly paymentMode: "full" | "split";
  readonly paymentSurface: "hosted" | "native";
  /** The buyer's billing location, when the native sheet needs it for tax. */
  readonly billingAddress?: NativeBillingAddress;
  readonly createMatch?: boolean;
  readonly participants: readonly CourtBookingInviteInput[];
  /**
   * "self": the booker sends each invitation from their own phone (Messages,
   * WhatsApp, the share sheet), so Duna texts no one. "duna" (default): Duna
   * texts invited mobile numbers through the configured provider.
   */
  readonly inviteDelivery?: "duna" | "self";
  readonly expectedPayNowMinor: number;
  readonly expectedTotalMinor: number;
  /**
   * Shared payment only: the owner agreed, in the same confirmation, to be
   * charged the shares still unpaid at the deadline, up to this cap (the
   * amount the quote stated). Without it a booking cannot be shared.
   */
  readonly ownerGuarantee?: {
    readonly accepted: boolean;
    readonly capMinor: number;
  };
  readonly policyAccepted: boolean;
  readonly policyFullScrollConfirmed: boolean;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly now: Date;
}): Promise<CourtCheckoutResult> {
  if (!process.env.DATABASE_URL) {
    throw new CourtCheckoutError(
      "DATABASE_REQUIRED",
      "Court checkout requires the connected Duna database.",
    );
  }
  const database = getDatabase();
  const subjectPersonId = input.subjectPersonId ?? input.actor.personId;
  const subjectAuthority = await assertSubjectAuthority({
    actor: input.actor,
    subjectPersonId,
  });
  const resource = await checkoutResource(input.courtId);
  if (!resource.durationOptionsMinutes.includes(input.durationMinutes)) {
    throw new CourtCheckoutError(
      "INVALID_DURATION",
      "Choose one of the rental lengths configured by this venue.",
    );
  }
  const policy = normalizeCourtCancellationPolicy(resource.cancellationPolicy);
  if (
    !input.policyAccepted ||
    (policy.requireFullScroll && !input.policyFullScrollConfirmed)
  ) {
    throw new CourtCheckoutError(
      "POLICY_ACCEPTANCE_REQUIRED",
      "Read and accept the venue cancellation policy before checkout.",
    );
  }
  const startsAt = venueWallTimeToUtc(input.localStartsAt, resource.timezone);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
  const availability = await loadCourtAvailability({
    venueId: resource.venueId,
    date: dateOfLocalDateTime(input.localStartsAt),
    durationMinutes: input.durationMinutes,
    now: input.now,
  });
  if (
    !availability.slots.some(
      (slot) =>
        slot.courtId === input.courtId &&
        slot.localStartsAt === input.localStartsAt,
    )
  ) {
    return {
      mode: "unavailable",
      bookingStatus: "unavailable",
      paymentMode: input.paymentMode,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      alternatives: availability.slots
        .filter((slot) => slot.courtId === input.courtId)
        .slice(0, 4)
        .map((slot) => ({
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
        })),
      policy,
    };
  }
  const invitedPeople = dedupeCourtBookingInvites({
    participants: input.participants,
    actorPersonId: input.actor.personId,
    subjectPersonId,
  });
  const personIds = invitedPeople.flatMap((participant) =>
    participant.personId ? [participant.personId] : [],
  );
  const invitedPersonRows =
    personIds.length > 0
      ? await database
          .select({
            id: people.id,
            displayName: people.displayName,
            email: people.email,
            isMinor: people.isMinor,
            phoneE164: people.phoneE164,
            profileVisibility: people.profileVisibility,
            status: people.status,
          })
          .from(people)
          .where(inArray(people.id, personIds))
      : [];
  if (invitedPersonRows.length !== new Set(personIds).size) {
    throw new CourtCheckoutError(
      "PARTICIPANT_NOT_FOUND",
      "One or more selected Duna players could not be found.",
    );
  }
  if (
    input.createMatch &&
    invitedPersonRows.some(
      (person) =>
        person.status !== "active" ||
        person.profileVisibility !== "public" ||
        person.isMinor,
    )
  ) {
    throw new CourtCheckoutError(
      "PARTICIPANT_NOT_FOUND",
      "Every selected match player must have an active adult Duna profile.",
    );
  }
  const quote = await priceCourtCheckout({
    resource,
    buyerPersonId: input.actor.personId,
    subjectPersonId,
    localStartsAt: input.localStartsAt,
    durationMinutes: input.durationMinutes,
    paymentMode: input.paymentMode,
    invitedCount: invitedPeople.length,
    now: input.now,
  });
  assertConfirmedCourtAmount({
    quote,
    expectedPayNowMinor: input.expectedPayNowMinor,
    expectedTotalMinor: input.expectedTotalMinor,
  });
  // A balance owed to this club (an unpaid shared booking) blocks new
  // bookings here until it is cleared or waived.
  await assertNoBalanceOwed({
    personId: input.actor.personId,
    organizationId: resource.organizationId,
  });
  const sharedSettings = await loadSharedBookingSettings(
    resource.organizationId,
  );
  const shared =
    input.paymentMode === "split" && quote.totalMinor > 0
      ? sharedBookingTermsRow({
          estimatedTaxMinor: await estimateSharedCapTax({
            resource,
            buyerPersonId: input.actor.personId,
            otherSharesMinor: quote.totalMinor - quote.organizerShareMinor,
            currency: quote.currency,
          }),
          settings: sharedSettings,
          ownerGuarantee: input.ownerGuarantee,
          ownerPersonId: input.actor.personId,
          organizationId: resource.organizationId,
          totalMinor: quote.totalMinor,
          ownerShareMinor: quote.organizerShareMinor,
          currency: quote.currency,
          endsAt,
          timeZone: resource.timezone,
          ipAddress: input.ipAddress,
          now: input.now,
        })
      : undefined;
  const priced = {
    subtotalMinor: quote.subtotalMinor,
    fees: quote.consumerFees,
    totalMinor: quote.totalMinor,
    currency: quote.currency,
  };
  const pricing = {
    subtotalMinor: quote.subtotalMinor,
    feeTotalMinor: quote.feeTotalMinor,
    totalMinor: quote.totalMinor,
    payNowMinor: quote.payNowMinor,
    currency: quote.currency,
    rateUnitMinutes: quote.rateUnitMinutes,
  };
  // A demo club never reaches Stripe: a booking paid in full is confirmed by a
  // simulated payment.
  const demoClub =
    priced.totalMinor > 0 &&
    (await isDemoOrganization(resource.organizationId));
  if (demoClub && input.paymentMode !== "full") {
    throw new CourtCheckoutError(
      "PAYMENTS_NOT_READY",
      "Demo: split payments are not simulated yet. Book the court in full.",
    );
  }
  if (
    priced.totalMinor > 0 &&
    !demoClub &&
    (!resource.stripeChargesEnabled ||
      !resource.stripeAccountId ||
      !isStripeConfigured())
  ) {
    throw new CourtCheckoutError(
      "PAYMENTS_NOT_READY",
      "This operator must finish payment activation before accepting paid court bookings.",
    );
  }
  const hold = await createCourtHold({
    actor: input.actor,
    subjectPersonId,
    courtId: input.courtId,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    idempotencyKey: input.idempotencyKey,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    // The owner's own payment confirms a shared booking, so its hold is
    // the same length as a booking paid in full.
    holdMinutes: priced.totalMinor > 0 ? 35 : 10,
    now: input.now,
  });
  if (!hold.success || !hold.bookingId) {
    return {
      mode: "unavailable",
      bookingStatus: "unavailable",
      paymentMode: input.paymentMode,
      startsAt: hold.startsAt,
      endsAt: hold.endsAt,
      alternatives: hold.alternatives,
      pricing,
      policy,
    };
  }

  const buyer = await database.query.people.findFirst({
    where: eq(people.id, input.actor.personId),
  });
  if (!buyer) {
    throw new CourtCheckoutError(
      "PARTICIPANT_NOT_FOUND",
      "The booking organizer could not be found.",
    );
  }
  if (
    input.paymentSurface === "native" &&
    priced.totalMinor > 0 &&
    isStripeConfigured() &&
    automaticTaxEnabledInCurrentStripeMode(resource.stripeTaxEnabled)
  ) {
    // Before the court is held: a billing location the tax engine accepts.
    const taxCustomerId = await getOrCreatePlayerStripeCustomer({
      personId: buyer.id,
      existingCustomerId: buyer.stripeCustomerId ?? undefined,
      email: buyer.email ?? undefined,
      displayName: buyer.displayName,
    });
    if (buyer.stripeCustomerId !== taxCustomerId) {
      await database
        .update(people)
        .set({ stripeCustomerId: taxCustomerId, updatedAt: input.now })
        .where(eq(people.id, buyer.id));
      buyer.stripeCustomerId = taxCustomerId;
    }
    await ensureCustomerTaxLocation({
      customerId: taxCustomerId,
      billingAddress: input.billingAddress,
    });
  }
  const orderId = priced.totalMinor > 0 ? crypto.randomUUID() : undefined;
  const participantCount = quote.shareCount;
  const baseShare = quote.participantShareMinor;
  const organizerShare = quote.organizerShareMinor;
  const participantRows = [
    {
      id: crypto.randomUUID(),
      bookingId: hold.bookingId,
      personId: subjectPersonId,
      invitedName: subjectAuthority.person.displayName,
      invitedEmail: subjectAuthority.person.email,
      invitedPhoneE164: subjectAuthority.person.phoneE164,
      inviteToken: crypto.randomUUID(),
      role: "organizer",
      status:
        priced.totalMinor === 0 || demoClub
          ? ("paid" as const)
          : ("payment-pending" as const),
      shareAmountMinor: organizerShare,
      orderId,
      paidAt: priced.totalMinor === 0 || demoClub ? input.now : null,
      acceptedAt: input.now,
      createdAt: input.now,
      updatedAt: input.now,
    },
    ...invitedPeople.map((participant) => {
      const linked = participant.personId
        ? invitedPersonRows.find((person) => person.id === participant.personId)
        : undefined;
      return {
        id: crypto.randomUUID(),
        bookingId: hold.bookingId!,
        personId: linked?.id,
        invitedName:
          linked?.displayName ?? participant.name?.trim() ?? "Invited player",
        invitedEmail:
          linked?.email ?? participant.email?.trim().toLowerCase() ?? null,
        invitedPhoneE164:
          linked?.phoneE164 ?? participant.phoneE164?.trim() ?? null,
        inviteToken: crypto.randomUUID(),
        role: "player",
        status: "invited" as const,
        shareAmountMinor: input.paymentMode === "split" ? baseShare : 0,
        orderId: null,
        paidAt: null,
        acceptedAt: null,
        createdAt: input.now,
        updatedAt: input.now,
      };
    }),
  ];
  const participantOutput = participantRows.map((participant) => ({
    id: participant.id,
    personId: participant.personId ?? undefined,
    displayName: participant.invitedName ?? "Invited player",
    role: participant.role,
    status: participant.status,
    shareAmountMinor: participant.shareAmountMinor,
    inviteToken:
      participant.role === "organizer" ? undefined : participant.inviteToken,
  }));
  const policyHash = stableHash(policy.markdown);
  const policyAcceptance = {
    acceptanceKey: stableHash({
      bookingId: hold.bookingId,
      personId: subjectPersonId,
      policyHash,
    }),
    bookingId: hold.bookingId,
    subjectPersonId,
    acceptedByPersonId: input.actor.personId,
    policyTitle: policy.title,
    documentText: policy.markdown,
    documentTextHash: policyHash,
    fullScrollConfirmed: input.policyFullScrollConfirmed,
    ipAddress: input.ipAddress,
    acceptedAt: input.now,
    createdAt: input.now,
  };

  if (priced.totalMinor === 0 || demoClub) {
    if (demoClub && orderId) {
      await recordSimulatedDemoPayment({
        organizationId: resource.organizationId,
        buyerPersonId: input.actor.personId,
        currency: priced.currency,
        subtotalMinor: quote.subtotalMinor,
        feeTotalMinor: quote.feeTotalMinor,
        totalMinor: priced.totalMinor,
        idempotencyKey: input.idempotencyKey,
        orderId,
        items: [
          {
            kind: "booking",
            referenceId: hold.bookingId,
            description: `${resource.courtName}, ${resource.venueName}`,
            quantity: 1,
            unitAmountMinor: priced.totalMinor,
          },
        ],
        now: input.now,
      });
    }
    await database.batch([
      database.insert(courtBookingParticipants).values(participantRows),
      database.insert(bookingPolicyAcceptances).values(policyAcceptance),
      database
        .update(courtBookings)
        .set({
          status: "confirmed",
          paymentMode: input.paymentMode,
          totalAmountMinor: demoClub ? priced.totalMinor : 0,
          fundedAmountMinor: demoClub ? priced.totalMinor : 0,
          currency: priced.currency,
          participantTarget: 1,
          createMatch: Boolean(input.createMatch),
          policySnapshot: policy,
          holdExpiresAt: null,
          updatedAt: input.now,
        })
        .where(eq(courtBookings.id, hold.bookingId)),
      database.insert(auditLog).values({
        organizationId: resource.organizationId,
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "court-booking.confirmed",
        entityType: "court-booking",
        entityId: hold.bookingId,
        reason: demoClub
          ? "A demo club's court booking was confirmed by a simulated payment."
          : "A no-charge court booking was confirmed without payment.",
        traceId: input.requestId,
        ipAddress: input.ipAddress,
        createdAt: input.now,
      }),
    ]);
    if (input.inviteDelivery !== "self")
      await sendBookingInviteSms({
        participantRows,
        organizationId: resource.organizationId,
        organizerName: buyer.displayName,
        venueName: resource.venueName,
        courtName: resource.courtName,
        startsAt,
        timeZone: resource.timezone,
        currency: priced.currency,
        applicationOrigin: new URL(input.successUrl).origin,
        shareDeadlineAt: shared?.shareDeadlineAt,
      });
    const match = await ensureCourtBookingMatch({
      bookingId: hold.bookingId,
      hostPersonId: subjectPersonId,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      now: input.now,
    });
    return {
      mode: "free",
      ...(demoClub ? { demoPaymentSimulated: true as const } : {}),
      bookingId: hold.bookingId,
      bookingStatus: "confirmed",
      paymentMode: input.paymentMode,
      startsAt: hold.startsAt,
      endsAt: hold.endsAt,
      alternatives: [],
      pricing: { ...pricing, payNowMinor: demoClub ? pricing.payNowMinor : 0 },
      policy,
      participants: participantOutput,
      match,
    };
  }

  const checkoutExpiresAt = new Date(input.now.getTime() + 30 * 60_000);
  const operatorProcessingFee = calculateOperatorProcessingFee({
    amountMinor: priced.subtotalMinor,
    currency: priced.currency,
    method: "online-card",
  });
  const commissionPolicy = await loadOrganizationCommissionPolicy(
    resource.organizationId,
  );
  const organizationCommissionFee = calculateOrganizationCommissionFee({
    amountMinor: priced.subtotalMinor,
    currency: priced.currency,
    rateBps: commissionPolicy.rateBps,
    organizationId: resource.organizationId,
    plan: commissionPolicy.effectivePlan,
    source: commissionPolicy.source,
  });
  const organizerSubtotal =
    input.paymentMode === "split"
      ? Math.min(
          organizerShare,
          Math.round(
            (priced.subtotalMinor * organizerShare) / priced.totalMinor,
          ),
        )
      : priced.subtotalMinor;
  const organizerConsumerFee = organizerShare - organizerSubtotal;
  const organizerOperatorFee =
    input.paymentMode === "split"
      ? Math.round(
          (operatorProcessingFee.amountMinor * organizerShare) /
            priced.totalMinor,
        )
      : operatorProcessingFee.amountMinor;
  const organizerOrganizationCommission =
    input.paymentMode === "split" && priced.subtotalMinor > 0
      ? Math.round(
          (organizationCommissionFee.amountMinor * organizerSubtotal) /
            priced.subtotalMinor,
        )
      : organizationCommissionFee.amountMinor;
  pricing.payNowMinor = organizerShare;
  const organizerOrderItemId = crypto.randomUUID();
  await database.batch([
    database.insert(orders).values({
      id: orderId!,
      organizationId: resource.organizationId,
      buyerPersonId: input.actor.personId,
      status: "pending",
      currency: priced.currency,
      subtotalMinor: organizerSubtotal,
      feeTotalMinor: organizerConsumerFee,
      taxTotalMinor: 0,
      totalMinor: organizerShare,
      idempotencyKey: input.idempotencyKey,
      checkoutIpAddress: input.ipAddress,
      checkoutUserAgent: input.userAgent,
      checkoutSurface: input.paymentSurface,
      expiresAt: checkoutExpiresAt,
    }),
    database.insert(orderItems).values({
      id: organizerOrderItemId,
      orderId: orderId!,
      kind: "booking",
      referenceId: hold.bookingId,
      description: `${resource.venueName} · ${resource.courtName} · ${input.durationMinutes} minutes`,
      quantity: 1,
      unitAmountMinor: organizerSubtotal,
      totalAmountMinor: organizerSubtotal,
    }),
    database.insert(orderTaxContexts).values({
      orderId: orderId!,
      organizationId: resource.organizationId,
      venueId: resource.venueId,
      source: "venue",
      addressSnapshot: {
        line1: resource.venueAddressLine1 ?? undefined,
        line2: resource.venueAddressLine2 ?? undefined,
        city: resource.venueLocality ?? undefined,
        region: resource.venueAdministrativeArea ?? undefined,
        postalCode: resource.venuePostalCode ?? undefined,
        country: resource.venueCountryCode,
      },
      itemTaxCodes: [
        {
          orderItemId: organizerOrderItemId,
          stripeTaxCode: STRIPE_TAX_CODES.singleUseFacilityAccess,
        },
      ],
      policyVersion: MARKETPLACE_TAX_POLICY_VERSION,
      currency: priced.currency,
    }),
    ...(input.paymentMode === "split"
      ? [
          ...(organizerConsumerFee > 0
            ? [
                database.insert(appliedFees).values({
                  orderId: orderId!,
                  ruleId: "duna-booking-split-share",
                  payer: "consumer",
                  amountMinor: organizerConsumerFee,
                  currency: priced.currency,
                  ruleInputs: {
                    bookingTotalMinor: priced.totalMinor,
                    participantTarget: participantCount,
                  },
                }),
              ]
            : []),
          ...(organizerOperatorFee > 0
            ? [
                database.insert(appliedFees).values({
                  orderId: orderId!,
                  ruleId: "stripe-processing-estimate",
                  payer: "operator",
                  amountMinor: organizerOperatorFee,
                  currency: priced.currency,
                  ruleInputs: {
                    bookingTotalMinor: priced.totalMinor,
                    paymentMode: "split",
                  },
                }),
              ]
            : []),
          ...(organizerOrganizationCommission > 0
            ? [
                database.insert(appliedFees).values({
                  orderId: orderId!,
                  ruleId: organizationCommissionFee.id,
                  payer: organizationCommissionFee.payer,
                  amountMinor: organizerOrganizationCommission,
                  currency: organizationCommissionFee.currency,
                  ruleInputs: {
                    ...organizationCommissionFee.ruleInputs,
                    bookingTotalMinor: priced.totalMinor,
                    paymentMode: "split",
                  },
                }),
              ]
            : []),
        ]
      : [...priced.fees, operatorProcessingFee, organizationCommissionFee]
          .filter((fee) => fee.amountMinor > 0)
          .map((fee) =>
            database.insert(appliedFees).values({
              orderId: orderId!,
              ruleId: fee.id,
              payer: fee.payer,
              amountMinor: fee.amountMinor,
              currency: fee.currency,
              ruleInputs: fee.ruleInputs,
            }),
          )),
    database.insert(courtBookingParticipants).values(participantRows),
    database.insert(bookingPolicyAcceptances).values(policyAcceptance),
    ...(shared
      ? [
          database
            .insert(sharedBookingTerms)
            .values({ ...shared, bookingId: hold.bookingId }),
          database.insert(auditLog).values({
            organizationId: resource.organizationId,
            actorPersonId: input.actor.personId,
            actorType: "person",
            action: "court-booking.owner_guarantee_accepted",
            entityType: "court-booking",
            entityId: hold.bookingId,
            reason:
              "The owner agreed to be charged any share still unpaid two hours after the booking ends, up to the stored cap.",
            traceId: input.requestId,
            ipAddress: input.ipAddress,
            createdAt: input.now,
          }),
        ]
      : []),
    database
      .update(courtBookings)
      .set({
        orderId: input.paymentMode === "full" ? orderId : null,
        paymentMode: input.paymentMode,
        totalAmountMinor: priced.totalMinor,
        fundedAmountMinor: 0,
        currency: priced.currency,
        participantTarget: input.paymentMode === "split" ? participantCount : 1,
        createMatch: Boolean(input.createMatch),
        policySnapshot: policy,
        updatedAt: input.now,
      })
      .where(eq(courtBookings.id, hold.bookingId)),
  ]);

  try {
    const applicationFeeMinor = Math.min(
      organizerShare,
      organizerConsumerFee +
        organizerOperatorFee +
        organizerOrganizationCommission,
    );
    const automaticTaxEnabled = automaticTaxEnabledInCurrentStripeMode(
      resource.stripeTaxEnabled,
    );
    if (input.paymentSurface === "native") {
      const customerId = await getOrCreatePlayerStripeCustomer({
        personId: buyer.id,
        existingCustomerId: buyer.stripeCustomerId ?? undefined,
        email: buyer.email ?? undefined,
        displayName: buyer.displayName,
      });
      // The same single line, tax code and tax behaviour as the hosted page.
      let tax: NativeTaxCalculation | undefined;
      if (automaticTaxEnabled) {
        tax = await calculateNativePaymentTax({
          customerId,
          currency: priced.currency,
          lines: [
            {
              reference: orderId!,
              amountMinor: organizerShare,
              stripeTaxCode: STRIPE_TAX_CODES.singleUseFacilityAccess,
            },
          ],
        });
        await database
          .update(orderTaxContexts)
          .set({
            stripeTaxCalculationId: tax.calculationId,
            taxAmountMinor: tax.taxMinor,
          })
          .where(eq(orderTaxContexts.orderId, orderId!));
      }
      const [paymentIntent, customerSessionClientSecret] = await Promise.all([
        createCourtBookingPaymentIntent({
          charge: { tax },
          orderId: orderId!,
          bookingId: hold.bookingId,
          personId: input.actor.personId,
          customerId,
          customerEmail: buyer.email ?? undefined,
          description: `${resource.venueName} · ${resource.courtName}`,
          amountMinor: organizerShare,
          currency: priced.currency,
          applicationFeeMinor,
          organizationCommissionMinor: organizerOrganizationCommission,
          organizationCommissionRateBps: commissionPolicy.rateBps,
          connectedAccountId: resource.stripeAccountId!,
          idempotencyKey: input.idempotencyKey,
          saveForOffSession: Boolean(shared),
        }),
        createMobilePaymentCustomerSession(customerId),
      ]);
      if (buyer.stripeCustomerId !== customerId) {
        await database
          .update(people)
          .set({ stripeCustomerId: customerId, updatedAt: input.now })
          .where(eq(people.id, buyer.id));
      }
      await database.batch([
        database
          .update(orders)
          .set({
            stripePaymentIntentId: paymentIntent.id,
            expiresAt: checkoutExpiresAt,
            updatedAt: input.now,
          })
          .where(eq(orders.id, orderId!)),
        database
          .update(courtBookings)
          .set({
            holdExpiresAt: new Date(checkoutExpiresAt.getTime() + 5 * 60_000),
            updatedAt: input.now,
          })
          .where(eq(courtBookings.id, hold.bookingId)),
      ]);
      if (input.inviteDelivery !== "self")
        await sendBookingInviteSms({
          participantRows,
          organizationId: resource.organizationId,
          organizerName: buyer.displayName,
          venueName: resource.venueName,
          courtName: resource.courtName,
          startsAt,
          timeZone: resource.timezone,
          currency: priced.currency,
          applicationOrigin: new URL(input.successUrl).origin,
          shareDeadlineAt: shared?.shareDeadlineAt,
        });
      return {
        mode: "stripe",
        bookingId: hold.bookingId,
        bookingStatus: "held",
        paymentMode: input.paymentMode,
        paymentSheet: {
          publishableKey: getStripePublishableKey(),
          paymentIntentId: paymentIntent.id,
          paymentIntentClientSecret: paymentIntent.clientSecret,
          customerId,
          customerSessionClientSecret,
        },
        charge: {
          lines: [
            {
              label: `${resource.venueName} · ${resource.courtName}`,
              amountMinor: organizerShare,
            },
          ],
          taxMinor: tax?.taxMinor ?? 0,
          totalMinor: tax?.totalMinor ?? organizerShare,
          currency: priced.currency,
        },
        expiresAt: checkoutExpiresAt.toISOString(),
        startsAt: hold.startsAt,
        endsAt: hold.endsAt,
        alternatives: [],
        pricing,
        policy,
        participants: participantOutput,
      };
    }

    let hostedCustomerId: string | undefined;
    if (shared) {
      // The owner's card is saved on their own payment customer.
      hostedCustomerId = await getOrCreatePlayerStripeCustomer({
        personId: buyer.id,
        existingCustomerId: buyer.stripeCustomerId ?? undefined,
        email: buyer.email ?? undefined,
        displayName: buyer.displayName,
      });
      if (buyer.stripeCustomerId !== hostedCustomerId) {
        await database
          .update(people)
          .set({ stripeCustomerId: hostedCustomerId, updatedAt: input.now })
          .where(eq(people.id, buyer.id));
      }
    }
    const checkout = await createCourtCheckoutSession({
      ...(hostedCustomerId
        ? { saveForOffSession: { customerId: hostedCustomerId } }
        : {}),
      orderId: orderId!,
      bookingId: hold.bookingId,
      personId: input.actor.personId,
      customerEmail: buyer?.email ?? undefined,
      description: `${resource.venueName} · ${resource.courtName}`,
      amountMinor: organizerShare,
      currency: priced.currency,
      applicationFeeMinor,
      organizationCommissionMinor: organizerOrganizationCommission,
      organizationCommissionRateBps: commissionPolicy.rateBps,
      connectedAccountId: resource.stripeAccountId!,
      automaticTaxEnabled,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      expiresAt: checkoutExpiresAt,
      idempotencyKey: input.idempotencyKey,
    });
    if (!checkout.url) {
      throw new CourtCheckoutError(
        "CHECKOUT_UNAVAILABLE",
        "The payment processor did not return a checkout URL.",
      );
    }
    await database.batch([
      database
        .update(orders)
        .set({
          stripeCheckoutSessionId: checkout.id,
          expiresAt: new Date(checkout.expiresAt),
          updatedAt: input.now,
        })
        .where(eq(orders.id, orderId!)),
      database
        .update(courtBookings)
        .set({
          holdExpiresAt: new Date(
            new Date(checkout.expiresAt).getTime() + 5 * 60_000,
          ),
          updatedAt: input.now,
        })
        .where(eq(courtBookings.id, hold.bookingId)),
    ]);
    if (input.inviteDelivery !== "self")
      await sendBookingInviteSms({
        participantRows,
        organizationId: resource.organizationId,
        organizerName: buyer.displayName,
        venueName: resource.venueName,
        courtName: resource.courtName,
        startsAt,
        timeZone: resource.timezone,
        currency: priced.currency,
        applicationOrigin: new URL(input.successUrl).origin,
        shareDeadlineAt: shared?.shareDeadlineAt,
      });
    return {
      mode: "stripe",
      bookingId: hold.bookingId,
      bookingStatus: "held",
      paymentMode: input.paymentMode,
      checkoutSessionId: checkout.id,
      checkoutUrl: checkout.url,
      expiresAt: checkout.expiresAt,
      startsAt: hold.startsAt,
      endsAt: hold.endsAt,
      alternatives: [],
      pricing,
      policy,
      participants: participantOutput,
    };
  } catch (error) {
    await database.batch([
      database
        .update(orders)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(orders.id, orderId!)),
      database
        .update(courtBookingParticipants)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(courtBookingParticipants.orderId, orderId!)),
      // The owner's checkout could not start, so nothing holds the court.
      database
        .update(courtBookings)
        .set({
          status: "cancelled" as const,
          holdExpiresAt: null,
          updatedAt: input.now,
        })
        .where(eq(courtBookings.id, hold.bookingId)),
    ]);
    throw error;
  }
}

export async function resumeCourtBookingCheckout(input: {
  readonly actor: ApiActor;
  readonly bookingId: string;
  readonly now: Date;
}): Promise<CourtCheckoutResult> {
  if (!process.env.DATABASE_URL || !isStripeConfigured()) {
    throw new CourtCheckoutError(
      "PAYMENTS_NOT_READY",
      "Secure court payment is not configured.",
    );
  }
  const database = getDatabase();
  const booking = await database.query.courtBookings.findFirst({
    where: eq(courtBookings.id, input.bookingId),
  });
  if (!booking) {
    throw new CourtCheckoutError(
      "COURT_NOT_FOUND",
      "Court booking was not found.",
    );
  }
  await assertSubjectAuthority({
    actor: input.actor,
    subjectPersonId: booking.personId,
  });
  if (
    booking.status !== "held" ||
    !booking.holdExpiresAt ||
    booking.holdExpiresAt <= input.now
  ) {
    throw new CourtCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "This court hold has expired. Choose the time again to start a fresh reservation.",
    );
  }
  const participant = await database.query.courtBookingParticipants.findFirst({
    where: and(
      eq(courtBookingParticipants.bookingId, booking.id),
      eq(courtBookingParticipants.personId, input.actor.personId),
    ),
  });
  const orderId = booking.orderId ?? participant?.orderId;
  const order = orderId
    ? await database.query.orders.findFirst({ where: eq(orders.id, orderId) })
    : undefined;
  if (!order || order.status !== "pending" || !order.stripePaymentIntentId) {
    throw new CourtCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "A secure payment sheet is not available for this reservation anymore.",
    );
  }
  const intent = await getStripeClient().paymentIntents.retrieve(
    order.stripePaymentIntentId,
  );
  const customerId =
    typeof intent.customer === "string" ? intent.customer : intent.customer?.id;
  if (intent.status === "canceled" || !intent.client_secret || !customerId) {
    throw new CourtCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "A secure payment sheet is not available for this reservation anymore.",
    );
  }
  const paymentMode = booking.paymentMode === "split" ? "split" : "full";
  return {
    mode: "stripe",
    bookingId: booking.id,
    bookingStatus: "held",
    paymentMode,
    paymentSheet: {
      publishableKey: getStripePublishableKey(),
      paymentIntentId: intent.id,
      paymentIntentClientSecret: intent.client_secret,
      customerId,
      customerSessionClientSecret:
        await createMobilePaymentCustomerSession(customerId),
    },
    charge: {
      lines: [{ label: "Court reservation", amountMinor: order.totalMinor }],
      taxMinor: Math.max(0, intent.amount - order.totalMinor),
      totalMinor: intent.amount,
      currency: currencyCode(order.currency) ?? "USD",
    },
    expiresAt: booking.holdExpiresAt.toISOString(),
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    alternatives: [],
    pricing: {
      subtotalMinor: order.subtotalMinor,
      feeTotalMinor: order.feeTotalMinor,
      totalMinor: booking.totalAmountMinor,
      payNowMinor: order.totalMinor,
      currency: currencyCode(order.currency) ?? "USD",
      rateUnitMinutes: 15,
    },
    policy: normalizeCourtCancellationPolicy(booking.policySnapshot),
  };
}

export function canAcceptCourtBookingInvite(input: {
  readonly bookingStatus: string;
  readonly paymentMode: "full" | "split";
  readonly participantStatus: string;
  readonly shareAmountMinor: number;
  readonly holdExpiresAt: Date | null;
  /** Present for a booking made under the owner guarantee. */
  readonly sharedTerms?: { readonly latePayUntil: Date };
  readonly now: Date;
}): boolean {
  if (input.sharedTerms && input.shareAmountMinor > 0) {
    // The owner's payment confirmed the court; a share stays payable until
    // the late window closes (a lapsed share checkout may be started again).
    return (
      input.bookingStatus === "confirmed" &&
      ["invited", "accepted", "payment-pending", "cancelled"].includes(
        input.participantStatus,
      ) &&
      input.now <= input.sharedTerms.latePayUntil
    );
  }
  if (input.participantStatus !== "invited") return false;
  if (input.bookingStatus === "confirmed" && input.shareAmountMinor === 0) {
    return true;
  }
  return (
    input.paymentMode === "split" &&
    input.bookingStatus === "held" &&
    Boolean(input.holdExpiresAt && input.holdExpiresAt > input.now)
  );
}

export async function startParticipantShareCheckout(input: {
  readonly actor: ApiActor;
  readonly inviteToken: string;
  /** "native" returns a payment sheet instead of a hosted page. */
  readonly paymentSurface?: "hosted" | "native";
  readonly billingAddress?: NativeBillingAddress;
  readonly policyAccepted: boolean;
  readonly policyFullScrollConfirmed: boolean;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly now: Date;
}): Promise<CourtCheckoutResult> {
  if (!process.env.DATABASE_URL) {
    throw new CourtCheckoutError(
      "DATABASE_REQUIRED",
      "Participant checkout requires the connected Duna database.",
    );
  }
  const database = getDatabase();
  const participant = await database.query.courtBookingParticipants.findFirst({
    where: eq(courtBookingParticipants.inviteToken, input.inviteToken),
  });
  if (!participant) {
    throw new CourtCheckoutError(
      "PARTICIPANT_NOT_FOUND",
      "This booking invitation is not available.",
    );
  }
  const booking = await database.query.courtBookings.findFirst({
    where: eq(courtBookings.id, participant.bookingId),
  });
  const sharedTerms = booking
    ? await loadSharedBookingTerms(booking.id)
    : undefined;
  if (
    !booking ||
    !canAcceptCourtBookingInvite({
      bookingStatus: booking.status,
      paymentMode: booking.paymentMode === "split" ? "split" : "full",
      participantStatus: participant.status,
      shareAmountMinor: participant.shareAmountMinor,
      holdExpiresAt: booking.holdExpiresAt,
      sharedTerms,
      now: input.now,
    })
  ) {
    throw new CourtCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "This court invitation is no longer available to accept.",
    );
  }
  const actorPerson = await database.query.people.findFirst({
    where: eq(people.id, input.actor.personId),
  });
  if (!actorPerson) {
    throw new CourtCheckoutError(
      "PARTICIPANT_NOT_FOUND",
      "The signed-in player could not be found.",
    );
  }
  if (participant.personId) {
    await assertSubjectAuthority({
      actor: input.actor,
      subjectPersonId: participant.personId,
    });
  } else {
    const emailMatches =
      participant.invitedEmail &&
      actorPerson.email &&
      participant.invitedEmail.trim().toLowerCase() ===
        actorPerson.email.trim().toLowerCase();
    const phoneMatches =
      participant.invitedPhoneE164 &&
      actorPerson.phoneE164 &&
      participant.invitedPhoneE164 === actorPerson.phoneE164;
    if (!emailMatches && !phoneMatches) {
      throw new CourtCheckoutError(
        "PARTICIPANT_NOT_FOUND",
        "Sign in with the email or phone number that received this invitation.",
      );
    }
  }
  const policy = normalizeCourtCancellationPolicy(booking.policySnapshot);
  if (
    !input.policyAccepted ||
    (policy.requireFullScroll && !input.policyFullScrollConfirmed)
  ) {
    throw new CourtCheckoutError(
      "POLICY_ACCEPTANCE_REQUIRED",
      "Read and accept the venue cancellation policy before confirming your place.",
    );
  }
  const resource = await checkoutResource(booking.courtId);
  const shareAmountMinor = participant.shareAmountMinor;
  if (shareAmountMinor <= 0) {
    const linkedPickup = await database.query.pickupSessions.findFirst({
      where: eq(pickupSessions.courtBookingId, booking.id),
    });
    const linkedRoster = linkedPickup
      ? await database
          .select({
            id: pickupParticipants.id,
            personId: pickupParticipants.personId,
            courtBookingParticipantId:
              pickupParticipants.courtBookingParticipantId,
            displayName: people.displayName,
          })
          .from(pickupParticipants)
          .innerJoin(people, eq(pickupParticipants.personId, people.id))
          .where(eq(pickupParticipants.pickupSessionId, linkedPickup.id))
      : [];
    const confirmedPersonId = participant.personId ?? input.actor.personId;
    const linkedParticipant = resolvePickupParticipantForCourtParticipant({
      courtParticipant: participant,
      pickupParticipants: linkedRoster,
    });
    const existingConfirmedPerson = linkedRoster.find(
      (row) => row.personId === confirmedPersonId,
    );
    if (linkedPickup && !linkedParticipant && !existingConfirmedPerson) {
      throw new CourtCheckoutError(
        "CHECKOUT_UNAVAILABLE",
        "This match roster changed while the invitation was open. Ask the host to resend or replace this place.",
      );
    }
    const policyHash = stableHash(policy.markdown);

    await getTransactionalDatabase().transaction(async (transaction) => {
      const [acceptedParticipant] = await transaction
        .update(courtBookingParticipants)
        .set({
          personId: confirmedPersonId,
          status: "accepted",
          acceptedAt: input.now,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(courtBookingParticipants.id, participant.id),
            eq(courtBookingParticipants.status, "invited"),
          ),
        )
        .returning({ id: courtBookingParticipants.id });
      if (!acceptedParticipant) {
        throw new CourtCheckoutError(
          "CHECKOUT_UNAVAILABLE",
          "This court invitation has already been handled.",
        );
      }
      if (linkedParticipant) {
        if (
          existingConfirmedPerson &&
          existingConfirmedPerson.id !== linkedParticipant.id
        ) {
          const [cancelledLinkedParticipant] = await transaction
            .update(pickupParticipants)
            .set({
              status: "cancelled",
              courtBookingParticipantId: null,
              updatedAt: input.now,
            })
            .where(
              and(
                eq(pickupParticipants.id, linkedParticipant.id),
                or(
                  isNull(pickupParticipants.courtBookingParticipantId),
                  eq(
                    pickupParticipants.courtBookingParticipantId,
                    participant.id,
                  ),
                ),
              ),
            )
            .returning({ id: pickupParticipants.id });
          if (!cancelledLinkedParticipant) {
            throw new CourtCheckoutError(
              "CHECKOUT_UNAVAILABLE",
              "The match roster changed while this place was being confirmed. Try again.",
            );
          }
          const [confirmedExistingParticipant] = await transaction
            .update(pickupParticipants)
            .set({
              courtBookingParticipantId: participant.id,
              status: "confirmed",
              updatedAt: input.now,
            })
            .where(
              and(
                eq(pickupParticipants.id, existingConfirmedPerson.id),
                or(
                  isNull(pickupParticipants.courtBookingParticipantId),
                  eq(
                    pickupParticipants.courtBookingParticipantId,
                    participant.id,
                  ),
                ),
              ),
            )
            .returning({ id: pickupParticipants.id });
          if (!confirmedExistingParticipant) {
            throw new CourtCheckoutError(
              "CHECKOUT_UNAVAILABLE",
              "The match roster changed while this place was being confirmed. Try again.",
            );
          }
        } else {
          const [confirmedLinkedParticipant] = await transaction
            .update(pickupParticipants)
            .set({
              personId: confirmedPersonId,
              courtBookingParticipantId: participant.id,
              status: "confirmed",
              holdExpiresAt: null,
              updatedAt: input.now,
            })
            .where(
              and(
                eq(pickupParticipants.id, linkedParticipant.id),
                or(
                  isNull(pickupParticipants.courtBookingParticipantId),
                  eq(
                    pickupParticipants.courtBookingParticipantId,
                    participant.id,
                  ),
                ),
              ),
            )
            .returning({ id: pickupParticipants.id });
          if (!confirmedLinkedParticipant) {
            throw new CourtCheckoutError(
              "CHECKOUT_UNAVAILABLE",
              "The match roster changed while this place was being confirmed. Try again.",
            );
          }
        }
      }
      await transaction.insert(bookingPolicyAcceptances).values({
        acceptanceKey: stableHash({
          bookingId: booking.id,
          subjectPersonId: confirmedPersonId,
          acceptedByPersonId: input.actor.personId,
          policyHash,
        }),
        bookingId: booking.id,
        subjectPersonId: confirmedPersonId,
        acceptedByPersonId: input.actor.personId,
        policyTitle: policy.title,
        documentText: policy.markdown,
        documentTextHash: policyHash,
        fullScrollConfirmed: input.policyFullScrollConfirmed,
        ipAddress: input.ipAddress,
        acceptedAt: input.now,
        createdAt: input.now,
      });
      await transaction.insert(auditLog).values({
        organizationId: booking.organizationId,
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "court-booking.invitation-accepted",
        entityType: "court-booking",
        entityId: booking.id,
        reason: "An invited player accepted a court place with no payment due.",
        traceId: input.requestId,
        ipAddress: input.ipAddress,
      });
    });
    return {
      mode: "free",
      bookingId: booking.id,
      bookingStatus: booking.status === "confirmed" ? "confirmed" : "held",
      paymentMode: booking.paymentMode === "split" ? "split" : "full",
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      alternatives: [],
      pricing: {
        subtotalMinor: 0,
        feeTotalMinor: 0,
        totalMinor: booking.totalAmountMinor,
        payNowMinor: 0,
        currency: currencyCode(booking.currency) ?? "USD",
        rateUnitMinutes: resource.rateUnitMinutes,
      },
      policy,
    };
  }
  if (
    !resource.stripeChargesEnabled ||
    !resource.stripeAccountId ||
    !isStripeConfigured()
  ) {
    throw new CourtCheckoutError(
      "PAYMENTS_NOT_READY",
      "This operator is not ready to accept participant payments.",
    );
  }
  const organizerParticipant = (
    await database
      .select({
        orderId: courtBookingParticipants.orderId,
      })
      .from(courtBookingParticipants)
      .where(
        and(
          eq(courtBookingParticipants.bookingId, booking.id),
          eq(courtBookingParticipants.role, "organizer"),
        ),
      )
      .limit(1)
  )[0];
  const organizerOrder = organizerParticipant?.orderId
    ? await database.query.orders.findFirst({
        where: eq(orders.id, organizerParticipant.orderId),
      })
    : undefined;
  const subtotalMinor =
    organizerOrder && organizerOrder.totalMinor > 0
      ? Math.min(
          shareAmountMinor,
          Math.round(
            (shareAmountMinor * organizerOrder.subtotalMinor) /
              organizerOrder.totalMinor,
          ),
        )
      : shareAmountMinor;
  const feeTotalMinor = shareAmountMinor - subtotalMinor;
  const processingFee = calculateOperatorProcessingFee({
    amountMinor: subtotalMinor,
    currency: currencyCode(booking.currency) ?? resource.currency,
    method: "online-card",
  });
  const commissionPolicy = await loadOrganizationCommissionPolicy(
    booking.organizationId,
  );
  const organizationCommissionFee = calculateOrganizationCommissionFee({
    amountMinor: subtotalMinor,
    currency: currencyCode(booking.currency) ?? resource.currency,
    rateBps: commissionPolicy.rateBps,
    organizationId: booking.organizationId,
    plan: commissionPolicy.effectivePlan,
    source: commissionPolicy.source,
  });
  if (sharedTerms) {
    // An earlier, unpaid attempt at this share is made unpayable first, so
    // one share can never be paid twice.
    await releaseStaleShareOrder({ participant, now: input.now });
  }
  const paymentSurface = sharedTerms
    ? (input.paymentSurface ?? "hosted")
    : "hosted";
  const orderId = crypto.randomUUID();
  const orderItemId = crypto.randomUUID();
  const checkoutExpiresAt = new Date(input.now.getTime() + 30 * 60_000);
  const policyHash = stableHash(policy.markdown);
  await database.batch([
    database.insert(orders).values({
      id: orderId,
      organizationId: booking.organizationId,
      buyerPersonId: input.actor.personId,
      status: "pending",
      currency: booking.currency,
      subtotalMinor,
      feeTotalMinor,
      taxTotalMinor: 0,
      totalMinor: shareAmountMinor,
      idempotencyKey: input.idempotencyKey,
      checkoutIpAddress: input.ipAddress,
      checkoutUserAgent: input.userAgent,
      checkoutSurface: paymentSurface,
      expiresAt: checkoutExpiresAt,
    }),
    database.insert(orderItems).values({
      id: orderItemId,
      orderId,
      kind: "booking",
      referenceId: booking.id,
      description: `${resource.venueName} · ${resource.courtName} · participant share`,
      quantity: 1,
      unitAmountMinor: subtotalMinor,
      totalAmountMinor: subtotalMinor,
    }),
    database.insert(orderTaxContexts).values({
      orderId,
      organizationId: booking.organizationId,
      venueId: resource.venueId,
      source: "venue",
      addressSnapshot: {
        line1: resource.venueAddressLine1 ?? undefined,
        line2: resource.venueAddressLine2 ?? undefined,
        city: resource.venueLocality ?? undefined,
        region: resource.venueAdministrativeArea ?? undefined,
        postalCode: resource.venuePostalCode ?? undefined,
        country: resource.venueCountryCode,
      },
      itemTaxCodes: [
        {
          orderItemId,
          stripeTaxCode: STRIPE_TAX_CODES.singleUseFacilityAccess,
        },
      ],
      policyVersion: MARKETPLACE_TAX_POLICY_VERSION,
      currency: booking.currency,
    }),
    ...(feeTotalMinor > 0
      ? [
          database.insert(appliedFees).values({
            orderId,
            ruleId: "duna-booking-split-share",
            payer: "consumer",
            amountMinor: feeTotalMinor,
            currency: booking.currency,
            ruleInputs: {
              bookingTotalMinor: booking.totalAmountMinor,
              shareAmountMinor,
            },
          }),
        ]
      : []),
    ...(processingFee.amountMinor > 0
      ? [
          database.insert(appliedFees).values({
            orderId,
            ruleId: processingFee.id,
            payer: processingFee.payer,
            amountMinor: processingFee.amountMinor,
            currency: processingFee.currency,
            ruleInputs: processingFee.ruleInputs,
          }),
        ]
      : []),
    ...(organizationCommissionFee.amountMinor > 0
      ? [
          database.insert(appliedFees).values({
            orderId,
            ruleId: organizationCommissionFee.id,
            payer: organizationCommissionFee.payer,
            amountMinor: organizationCommissionFee.amountMinor,
            currency: organizationCommissionFee.currency,
            ruleInputs: organizationCommissionFee.ruleInputs,
          }),
        ]
      : []),
    database
      .update(courtBookingParticipants)
      .set({
        personId: participant.personId ?? input.actor.personId,
        status: "payment-pending",
        orderId,
        acceptedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(courtBookingParticipants.id, participant.id)),
    database
      .insert(bookingPolicyAcceptances)
      .values({
        acceptanceKey: stableHash({
          bookingId: booking.id,
          subjectPersonId: participant.personId ?? input.actor.personId,
          acceptedByPersonId: input.actor.personId,
          policyHash,
        }),
        bookingId: booking.id,
        subjectPersonId: participant.personId ?? input.actor.personId,
        acceptedByPersonId: input.actor.personId,
        policyTitle: policy.title,
        documentText: policy.markdown,
        documentTextHash: policyHash,
        fullScrollConfirmed: input.policyFullScrollConfirmed,
        ipAddress: input.ipAddress,
        acceptedAt: input.now,
        createdAt: input.now,
      })
      // A second attempt at the same share accepts the same policy again.
      .onConflictDoNothing({ target: bookingPolicyAcceptances.acceptanceKey }),
  ]);
  try {
    const shareApplicationFeeMinor = Math.min(
      shareAmountMinor,
      feeTotalMinor +
        processingFee.amountMinor +
        organizationCommissionFee.amountMinor,
    );
    if (paymentSurface === "native") {
      const automaticTaxEnabled = automaticTaxEnabledInCurrentStripeMode(
        resource.stripeTaxEnabled,
      );
      const customerId = await getOrCreatePlayerStripeCustomer({
        personId: actorPerson.id,
        existingCustomerId: actorPerson.stripeCustomerId ?? undefined,
        email: actorPerson.email ?? undefined,
        displayName: actorPerson.displayName,
      });
      if (actorPerson.stripeCustomerId !== customerId) {
        await database
          .update(people)
          .set({ stripeCustomerId: customerId, updatedAt: input.now })
          .where(eq(people.id, actorPerson.id));
      }
      let tax: NativeTaxCalculation | undefined;
      if (automaticTaxEnabled) {
        await ensureCustomerTaxLocation({
          customerId,
          billingAddress: input.billingAddress,
        });
        tax = await calculateNativePaymentTax({
          customerId,
          currency: currencyCode(booking.currency) ?? resource.currency,
          lines: [
            {
              reference: orderId,
              amountMinor: shareAmountMinor,
              stripeTaxCode: STRIPE_TAX_CODES.singleUseFacilityAccess,
            },
          ],
        });
        await database
          .update(orderTaxContexts)
          .set({
            stripeTaxCalculationId: tax.calculationId,
            taxAmountMinor: tax.taxMinor,
          })
          .where(eq(orderTaxContexts.orderId, orderId));
      }
      const [paymentIntent, customerSessionClientSecret] = await Promise.all([
        createCourtBookingPaymentIntent({
          charge: { tax },
          orderId,
          bookingId: booking.id,
          personId: input.actor.personId,
          customerId,
          customerEmail: actorPerson.email ?? undefined,
          description: `${resource.venueName} · ${resource.courtName} · your share`,
          amountMinor: shareAmountMinor,
          currency: booking.currency,
          applicationFeeMinor: shareApplicationFeeMinor,
          organizationCommissionMinor: organizationCommissionFee.amountMinor,
          organizationCommissionRateBps: commissionPolicy.rateBps,
          connectedAccountId: resource.stripeAccountId,
          idempotencyKey: input.idempotencyKey,
        }),
        createMobilePaymentCustomerSession(customerId),
      ]);
      await database
        .update(orders)
        .set({
          stripePaymentIntentId: paymentIntent.id,
          expiresAt: checkoutExpiresAt,
          updatedAt: input.now,
        })
        .where(eq(orders.id, orderId));
      return {
        mode: "stripe",
        bookingId: booking.id,
        bookingStatus: "confirmed",
        paymentMode: "split",
        paymentSheet: {
          publishableKey: getStripePublishableKey(),
          paymentIntentId: paymentIntent.id,
          paymentIntentClientSecret: paymentIntent.clientSecret,
          customerId,
          customerSessionClientSecret,
        },
        charge: {
          lines: [
            {
              label: `${resource.venueName} · ${resource.courtName} · your share`,
              amountMinor: shareAmountMinor,
            },
          ],
          taxMinor: tax?.taxMinor ?? 0,
          totalMinor: tax?.totalMinor ?? shareAmountMinor,
          currency: currencyCode(booking.currency) ?? "USD",
        },
        expiresAt: checkoutExpiresAt.toISOString(),
        startsAt: booking.startsAt.toISOString(),
        endsAt: booking.endsAt.toISOString(),
        alternatives: [],
        pricing: {
          subtotalMinor,
          feeTotalMinor,
          totalMinor: booking.totalAmountMinor,
          payNowMinor: shareAmountMinor,
          currency: currencyCode(booking.currency) ?? "USD",
          rateUnitMinutes: resource.rateUnitMinutes,
        },
        policy,
      };
    }
    const checkout = await createCourtCheckoutSession({
      orderId,
      bookingId: booking.id,
      personId: input.actor.personId,
      customerEmail: actorPerson.email ?? undefined,
      description: `${resource.venueName} · ${resource.courtName} · your share`,
      amountMinor: shareAmountMinor,
      currency: booking.currency,
      applicationFeeMinor: Math.min(
        shareAmountMinor,
        feeTotalMinor +
          processingFee.amountMinor +
          organizationCommissionFee.amountMinor,
      ),
      organizationCommissionMinor: organizationCommissionFee.amountMinor,
      organizationCommissionRateBps: commissionPolicy.rateBps,
      connectedAccountId: resource.stripeAccountId,
      automaticTaxEnabled: resource.stripeTaxEnabled,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      expiresAt: checkoutExpiresAt,
      idempotencyKey: input.idempotencyKey,
    });
    if (!checkout.url) {
      throw new CourtCheckoutError(
        "CHECKOUT_UNAVAILABLE",
        "The payment processor did not return a checkout URL.",
      );
    }
    await database.batch([
      database
        .update(orders)
        .set({
          stripeCheckoutSessionId: checkout.id,
          expiresAt: new Date(checkout.expiresAt),
          updatedAt: input.now,
        })
        .where(eq(orders.id, orderId)),
      ...(sharedTerms
        ? []
        : [
            database
              .update(courtBookings)
              .set({
                holdExpiresAt: new Date(
                  new Date(checkout.expiresAt).getTime() + 5 * 60_000,
                ),
                updatedAt: input.now,
              })
              .where(eq(courtBookings.id, booking.id)),
          ]),
    ]);
    return {
      mode: "stripe",
      bookingId: booking.id,
      bookingStatus: sharedTerms ? "confirmed" : "held",
      paymentMode: "split",
      checkoutSessionId: checkout.id,
      checkoutUrl: checkout.url,
      expiresAt: checkout.expiresAt,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      alternatives: [],
      pricing: {
        subtotalMinor,
        feeTotalMinor,
        totalMinor: booking.totalAmountMinor,
        payNowMinor: shareAmountMinor,
        currency: currencyCode(booking.currency) ?? "USD",
        rateUnitMinutes: resource.rateUnitMinutes,
      },
      policy,
    };
  } catch (error) {
    await database.batch([
      database
        .update(orders)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(orders.id, orderId)),
      database
        .update(courtBookingParticipants)
        .set({
          status: "invited",
          orderId: null,
          updatedAt: input.now,
        })
        .where(eq(courtBookingParticipants.id, participant.id)),
    ]);
    throw error;
  }
}

export async function loadCourtBookingInvite(inviteToken: string) {
  if (!process.env.DATABASE_URL) {
    throw new CourtCheckoutError(
      "DATABASE_REQUIRED",
      "Booking invitations require the connected Duna database.",
    );
  }
  const database = getDatabase();
  const participant = await database.query.courtBookingParticipants.findFirst({
    where: eq(courtBookingParticipants.inviteToken, inviteToken),
  });
  if (!participant) {
    throw new CourtCheckoutError(
      "PARTICIPANT_NOT_FOUND",
      "This booking invitation was not found.",
    );
  }
  const booking = await database.query.courtBookings.findFirst({
    where: eq(courtBookings.id, participant.bookingId),
  });
  if (!booking) {
    throw new CourtCheckoutError(
      "COURT_NOT_FOUND",
      "The invited court booking was not found.",
    );
  }
  const [venue, court, organizer, linkedPerson] = await Promise.all([
    database.query.venues.findFirst({
      where: eq(venues.id, booking.venueId),
    }),
    database.query.courts.findFirst({
      where: eq(courts.id, booking.courtId),
    }),
    database.query.people.findFirst({
      where: eq(people.id, booking.personId),
    }),
    participant.personId
      ? database.query.people.findFirst({
          where: eq(people.id, participant.personId),
        })
      : Promise.resolve(undefined),
  ]);
  if (!venue || !court || !organizer) {
    throw new CourtCheckoutError(
      "COURT_NOT_FOUND",
      "The invited court booking is incomplete.",
    );
  }
  const sharedTerms = await loadSharedBookingTerms(booking.id);
  return {
    bookingId: booking.id,
    inviteToken,
    venueName: venue.name,
    courtName: court.name,
    organizerName: organizer.displayName,
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    timezone: venue.timezone,
    bookingStatus: booking.status,
    participant: {
      id: participant.id,
      personId: participant.personId ?? undefined,
      displayName:
        linkedPerson?.displayName ??
        participant.invitedName ??
        "Invited player",
      role: participant.role,
      status: participant.status as
        | "organizer"
        | "invited"
        | "accepted"
        | "payment-pending"
        | "paid"
        | "declined"
        | "cancelled",
      shareAmountMinor: participant.shareAmountMinor,
    },
    policy: normalizeCourtCancellationPolicy(booking.policySnapshot),
    currency: currencyCode(booking.currency) ?? "USD",
    available: canAcceptCourtBookingInvite({
      bookingStatus: booking.status,
      paymentMode: booking.paymentMode === "split" ? "split" : "full",
      participantStatus: participant.status,
      shareAmountMinor: participant.shareAmountMinor,
      holdExpiresAt: booking.holdExpiresAt,
      sharedTerms,
      now: new Date(),
    }),
    // Present for a booking under the owner guarantee: the deadline (shown
    // in the venue's time zone) and what happens then.
    sharedPayment: sharedTerms
      ? {
          shareDeadlineAt: sharedTerms.shareDeadlineAt.toISOString(),
          latePayUntil: sharedTerms.latePayUntil.toISOString(),
          afterDeadline: sharedTerms.shareDeadlineAt <= new Date(),
        }
      : undefined,
  };
}

export async function getCourtCheckoutStatus(input: {
  readonly actor: ApiActor;
  readonly checkoutSessionId?: string;
  readonly paymentIntentId?: string;
}): Promise<CourtCheckoutStatus> {
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: input.paymentIntentId
      ? eq(orders.stripePaymentIntentId, input.paymentIntentId)
      : eq(orders.stripeCheckoutSessionId, input.checkoutSessionId!),
  });
  if (!order || order.buyerPersonId !== input.actor.personId) {
    throw new CourtCheckoutError(
      "COURT_NOT_FOUND",
      "Court checkout session was not found.",
    );
  }
  let booking = await database.query.courtBookings.findFirst({
    where: eq(courtBookings.orderId, order.id),
  });
  if (!booking) {
    const participant = await database.query.courtBookingParticipants.findFirst(
      {
        where: eq(courtBookingParticipants.orderId, order.id),
      },
    );
    if (participant) {
      booking = await database.query.courtBookings.findFirst({
        where: eq(courtBookings.id, participant.bookingId),
      });
    }
  }
  if (!booking) {
    throw new CourtCheckoutError(
      "COURT_NOT_FOUND",
      "Court booking was not found.",
    );
  }
  const participantRows = await database
    .select({
      id: courtBookingParticipants.id,
      personId: courtBookingParticipants.personId,
      invitedName: courtBookingParticipants.invitedName,
      displayName: people.displayName,
      role: courtBookingParticipants.role,
      status: courtBookingParticipants.status,
      shareAmountMinor: courtBookingParticipants.shareAmountMinor,
    })
    .from(courtBookingParticipants)
    .leftJoin(people, eq(courtBookingParticipants.personId, people.id))
    .where(eq(courtBookingParticipants.bookingId, booking.id))
    .orderBy(asc(courtBookingParticipants.createdAt));
  const match = await database.query.pickupSessions.findFirst({
    where: eq(pickupSessions.courtBookingId, booking.id),
  });
  const sharePaid = order.status === "paid";
  return {
    bookingId: booking.id,
    bookingStatus: booking.status,
    orderStatus: order.status,
    complete: sharePaid && booking.status === "confirmed",
    sharePaid,
    awaitingParticipants:
      sharePaid && booking.paymentMode === "split" && booking.status === "held",
    fundedAmountMinor: booking.fundedAmountMinor,
    totalAmountMinor: booking.totalAmountMinor,
    paymentMode: booking.paymentMode === "split" ? "split" : "full",
    participants: participantRows.map((participant) => ({
      id: participant.id,
      personId: participant.personId ?? undefined,
      displayName:
        participant.displayName ?? participant.invitedName ?? "Invited player",
      role: participant.role,
      status: participant.status as
        | "organizer"
        | "invited"
        | "accepted"
        | "payment-pending"
        | "paid"
        | "declined"
        | "cancelled",
      shareAmountMinor: participant.shareAmountMinor,
    })),
    match: match
      ? {
          id: match.id,
          slug: `pickup-${match.id}`,
          title: match.title,
        }
      : undefined,
  };
}
