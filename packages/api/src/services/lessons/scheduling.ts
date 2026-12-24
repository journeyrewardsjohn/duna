/**
 * Scheduling a lesson that was bought without a time (PAY-FOLLOW).
 *
 * A club sells some services "from your coaches' availability": the player
 * pays first and picks the time after. This is that pick. The open times
 * are computed here, from the same coach availability the fixed sessions
 * use (schedules, blackouts, time off, calendar busy blocks) minus every
 * session a coach is already assigned to. Booking a time creates the
 * session, assigns the coach and attaches the paid purchase to it. No money
 * and no credits move: the lesson is already paid.
 */
import {
  auditLog,
  catalogFulfillments,
  catalogItems,
  catalogSessionOccurrences,
  getDatabase,
  getTransactionalDatabase,
  orders,
  organizations,
  people,
} from "@duna/db";
import { and, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import {
  fulfillPaidCatalogOrder,
  isHeldForMembership,
} from "../../catalog-checkout";
import { loadSessionCoaches } from "../../session-coaches";
import type { ApiActor } from "../../context";
import type {
  LessonBooking,
  LessonToSchedule,
  UnscheduledLesson,
} from "../../contracts/lessons";
import {
  generateBookableSessionOccurrences,
  lessonBookingRules,
  parseSessionDeliveryConfiguration,
} from "../../session-delivery";

/** How far ahead times are offered, and the grid they are offered on. */
const HORIZON_DAYS = 21;
const FIRST_START = 6 * 60;
const LAST_START = 21 * 60;
const STEP_MINUTES = 30;

export class LessonSchedulingError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "NOT_SCHEDULABLE" | "TIME_TAKEN",
    message: string,
  ) {
    super(message);
    this.name = "LessonSchedulingError";
  }
}

type Database = ReturnType<typeof getDatabase>;

function localDateIn(timezone: string, instant: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function wallTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Whether the club lets players book an open time straight away. */
function bookedByThePlayer(
  configuration: Readonly<Record<string, unknown>>,
): boolean {
  return lessonBookingRules(configuration).style !== "request-to-book";
}

interface OpenTime {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly localDate: string;
  readonly localTime: string;
  readonly timezone: string;
  readonly coaches: readonly {
    readonly personId: string;
    readonly displayName: string;
  }[];
}

interface LessonOffer {
  readonly organizationId: string;
  readonly catalogItemId: string;
  readonly durationMinutes: number;
  readonly timezone: string;
  readonly requiredCoachCount: number;
  readonly chooseCoach: boolean;
  /** Minutes a coach keeps clear either side of another session. */
  readonly bufferMinutes: number;
  /** Times by the coaches' own availability, before other sessions. */
  readonly candidates: readonly OpenTime[];
}

/**
 * A flexible offer and every half hour of the next three weeks at which
 * enough of its coaches are free by their own availability. Undefined when
 * the offer is not sold this way.
 */
async function loadLessonOffer(input: {
  readonly organizationId: string;
  readonly catalogItemId: string;
  readonly itemConfiguration: Readonly<Record<string, unknown>>;
  /** The club's time zone, for a lesson saved without set dates. */
  readonly timezone: string;
  readonly now: Date;
}): Promise<LessonOffer | undefined> {
  const loaded = await loadSessionCoaches(input);
  if (
    !loaded ||
    loaded.configuration.sessionSchedule.mode !== "flexible" ||
    !bookedByThePlayer(input.itemConfiguration)
  ) {
    return undefined;
  }
  const { configuration } = loaded;
  // A guest coach has no hours to book from: only set dates can name them.
  const coaches = loaded.coaches.filter((coach) => !coach.guest);
  const rules = lessonBookingRules(input.itemConfiguration);
  // The club's notice: nothing sooner than this can be booked.
  const earliest = input.now.getTime() + rules.leadHours * 3_600_000;
  const timezone = configuration.sessionSchedule.timezone;
  const today = localDateIn(timezone, input.now);
  const oneOff: { date: string; startsAt: string }[] = [];
  for (let day = 0; day <= HORIZON_DAYS; day += 1) {
    const date = addDays(today, day);
    for (
      let minutes = FIRST_START;
      minutes <= LAST_START;
      minutes += STEP_MINUTES
    ) {
      oneOff.push({ date, startsAt: wallTime(minutes) });
    }
  }
  const candidates = generateBookableSessionOccurrences({
    configuration: {
      ...configuration,
      sessionSchedule: {
        ...configuration.sessionSchedule,
        mode: "one-off",
        weekly: [],
        oneOff,
      },
    },
    coaches,
    now: input.now,
    horizonDays: HORIZON_DAYS + 1,
    limit: 2_000,
  });
  return {
    organizationId: input.organizationId,
    catalogItemId: input.catalogItemId,
    durationMinutes: configuration.durationMinutes,
    timezone,
    requiredCoachCount: configuration.requiredCoachCount,
    chooseCoach: configuration.customerCoachSelection,
    bufferMinutes: rules.bufferMinutes,
    candidates: candidates
      .filter((candidate) => Date.parse(candidate.startsAt) >= earliest)
      .map((candidate) => ({
        startsAt: candidate.startsAt,
        endsAt: candidate.endsAt,
        localDate: candidate.localDate,
        localTime: candidate.localTime,
        timezone,
        coaches: candidate.availableCoaches,
      })),
  };
}

/**
 * The offer's open times: its candidates minus every session a coach is
 * already assigned to, and minus every time this offer already has a
 * session at (one session per offer and start). Reads through `database`,
 * so the booking can ask again inside its own transaction.
 */
async function openLessonTimes(
  offer: LessonOffer,
  now: Date,
  database: Database = getDatabase(),
): Promise<readonly OpenTime[]> {
  const horizon = new Date(now.getTime() + (HORIZON_DAYS + 2) * 86_400_000);
  const committed = await database
    .select({
      catalogItemId: catalogSessionOccurrences.catalogItemId,
      startsAt: catalogSessionOccurrences.startsAt,
      endsAt: catalogSessionOccurrences.endsAt,
      coachPersonIds: catalogSessionOccurrences.coachPersonIds,
      status: catalogSessionOccurrences.status,
    })
    .from(catalogSessionOccurrences)
    .where(
      and(
        eq(catalogSessionOccurrences.organizationId, offer.organizationId),
        gt(catalogSessionOccurrences.endsAt, now),
        lt(catalogSessionOccurrences.startsAt, horizon),
      ),
    );
  const buffer = offer.bufferMinutes * 60_000;
  const times: OpenTime[] = [];
  for (const candidate of offer.candidates) {
    const startsAt = Date.parse(candidate.startsAt);
    const endsAt = Date.parse(candidate.endsAt);
    if (
      committed.some(
        (session) =>
          session.catalogItemId === offer.catalogItemId &&
          session.startsAt.getTime() === startsAt,
      )
    ) {
      continue;
    }
    const busy = new Set(
      committed
        .filter(
          (session) =>
            session.status === "scheduled" &&
            session.startsAt.getTime() < endsAt + buffer &&
            session.endsAt.getTime() > startsAt - buffer,
        )
        .flatMap((session) => session.coachPersonIds),
    );
    const free = candidate.coaches.filter((coach) => !busy.has(coach.personId));
    if (free.length < offer.requiredCoachCount) continue;
    times.push({ ...candidate, coaches: free });
  }
  return times;
}

async function loadPaidLesson(input: {
  readonly actor: ApiActor;
  readonly orderId: string;
}) {
  const database = getDatabase();
  const row = await database
    .select({
      order: orders,
      fulfillment: catalogFulfillments,
      item: catalogItems,
      organization: organizations,
    })
    .from(orders)
    .innerJoin(catalogFulfillments, eq(catalogFulfillments.orderId, orders.id))
    .innerJoin(
      catalogItems,
      eq(catalogItems.id, catalogFulfillments.catalogItemId),
    )
    .innerJoin(organizations, eq(organizations.id, catalogItems.organizationId))
    .where(eq(orders.id, input.orderId))
    .limit(1)
    .then((rows) => rows[0]);
  // The buyer, or the person the lesson is for.
  if (
    !row ||
    (row.order.buyerPersonId !== input.actor.personId &&
      row.fulfillment.personId !== input.actor.personId)
  ) {
    throw new LessonSchedulingError("NOT_FOUND", "This lesson was not found.");
  }
  if (row.item.type !== "service") {
    throw new LessonSchedulingError(
      "NOT_SCHEDULABLE",
      "This purchase is not a lesson.",
    );
  }
  return row;
}

async function bookingOf(occurrenceId: string): Promise<LessonBooking> {
  const database = getDatabase();
  const occurrence = await database.query.catalogSessionOccurrences.findFirst({
    where: eq(catalogSessionOccurrences.id, occurrenceId),
  });
  if (!occurrence) {
    throw new LessonSchedulingError("NOT_FOUND", "This lesson was not found.");
  }
  const coaches = occurrence.coachPersonIds.length
    ? await database
        .select({ id: people.id, displayName: people.displayName })
        .from(people)
        .where(inArray(people.id, occurrence.coachPersonIds))
    : [];
  return {
    occurrenceId: occurrence.id,
    startsAt: occurrence.startsAt.toISOString(),
    endsAt: occurrence.endsAt.toISOString(),
    localDate: occurrence.localDate,
    localTime: occurrence.localTime.slice(0, 5),
    timezone: occurrence.timezone,
    // In the order the coaches were assigned.
    coachNames: occurrence.coachPersonIds.flatMap((id) => {
      const coach = coaches.find((candidate) => candidate.id === id);
      return coach ? [coach.displayName] : [];
    }),
  };
}

/** A paid lesson with the times it can be booked at. */
export async function loadLessonToSchedule(input: {
  readonly actor: ApiActor;
  readonly orderId: string;
  readonly now: Date;
}): Promise<LessonToSchedule> {
  const { order, fulfillment, item, organization } =
    await loadPaidLesson(input);
  const base = {
    orderId: order.id,
    catalogItemId: item.id,
    title: item.title,
    organizationId: organization.id,
    organizationSlug: organization.slug,
    organizationName: organization.name,
  };
  if (fulfillment.catalogSessionOccurrenceId) {
    const booking = await bookingOf(fulfillment.catalogSessionOccurrenceId);
    return {
      ...base,
      durationMinutes: Math.max(
        1,
        Math.round(
          (Date.parse(booking.endsAt) - Date.parse(booking.startsAt)) / 60_000,
        ),
      ),
      timezone: booking.timezone,
      mode: "scheduled",
      chooseCoach: false,
      coaches: [],
      times: [],
      booking,
    };
  }
  if (
    order.status !== "paid" ||
    fulfillment.status !== "ready" ||
    isHeldForMembership(fulfillment.details)
  ) {
    throw new LessonSchedulingError(
      "NOT_SCHEDULABLE",
      "This lesson is not paid yet.",
    );
  }
  const offer = await loadLessonOffer({
    organizationId: organization.id,
    catalogItemId: item.id,
    itemConfiguration: item.configuration,
    timezone: organization.timezone,
    now: input.now,
  });
  if (!offer) {
    return {
      ...base,
      durationMinutes:
        parseSessionDeliveryConfiguration(item.configuration)
          ?.durationMinutes ?? 60,
      timezone: organization.timezone,
      mode: "club-arranges",
      chooseCoach: false,
      coaches: [],
      times: [],
    };
  }
  const open = {
    ...offer,
    times: await openLessonTimes(offer, input.now),
  };
  const coaches = new Map<string, string>();
  if (open.chooseCoach) {
    for (const time of open.times) {
      for (const coach of time.coaches) {
        coaches.set(coach.personId, coach.displayName);
      }
    }
  }
  return {
    ...base,
    durationMinutes: open.durationMinutes,
    timezone: open.timezone,
    mode: "pick",
    chooseCoach: open.chooseCoach,
    coaches: [...coaches.entries()]
      .map(([personId, displayName]) => ({ personId, displayName }))
      .toSorted((left, right) =>
        left.displayName.localeCompare(right.displayName),
      ),
    times: open.times.map((time) => ({
      startsAt: time.startsAt,
      endsAt: time.endsAt,
      localDate: time.localDate,
      localTime: time.localTime,
      coachPersonIds: open.chooseCoach
        ? time.coaches.map((coach) => coach.personId)
        : [],
    })),
  };
}

/**
 * Books a paid lesson at an open time. The time is checked again under a
 * lock, so two people choosing the same coach and time end with one booking
 * and one "that time was just taken". Asking again for the time already
 * booked returns that booking.
 */
export async function scheduleLesson(input: {
  readonly actor: ApiActor;
  readonly orderId: string;
  readonly startsAt: string;
  readonly coachPersonId?: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<LessonBooking> {
  const { order, fulfillment, item, organization } =
    await loadPaidLesson(input);
  if (fulfillment.catalogSessionOccurrenceId) {
    const booking = await bookingOf(fulfillment.catalogSessionOccurrenceId);
    if (Date.parse(booking.startsAt) === Date.parse(input.startsAt)) {
      return booking;
    }
    throw new LessonSchedulingError(
      "NOT_SCHEDULABLE",
      "This lesson already has a time.",
    );
  }
  if (
    order.status !== "paid" ||
    fulfillment.status !== "ready" ||
    isHeldForMembership(fulfillment.details)
  ) {
    throw new LessonSchedulingError(
      "NOT_SCHEDULABLE",
      "This lesson is not paid yet.",
    );
  }
  const offer = await loadLessonOffer({
    organizationId: organization.id,
    catalogItemId: item.id,
    itemConfiguration: item.configuration,
    timezone: organization.timezone,
    now: input.now,
  });
  if (!offer) {
    throw new LessonSchedulingError(
      "NOT_SCHEDULABLE",
      `${organization.name} confirms lesson times with you directly.`,
    );
  }
  const quantity = Math.max(1, Number(fulfillment.details.quantity ?? 1) || 1);
  const occurrenceId = crypto.randomUUID();
  const outcome = await getTransactionalDatabase().transaction(
    async (transaction) => {
      // One scheduling at a time per club: the check and the insert below
      // cannot interleave with another player's.
      await transaction.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`lesson-schedule:${organization.id}`}))`,
      );
      const open = {
        ...offer,
        times: await openLessonTimes(
          offer,
          input.now,
          transaction as unknown as Database,
        ),
      };
      const time = open.times.find(
        (candidate) =>
          Date.parse(candidate.startsAt) === Date.parse(input.startsAt),
      );
      if (!time) return "taken" as const;
      const preferred = input.coachPersonId
        ? time.coaches.find((coach) => coach.personId === input.coachPersonId)
        : undefined;
      if (input.coachPersonId && (!preferred || !open.chooseCoach)) {
        return "taken" as const;
      }
      const assigned = [
        ...(preferred ? [preferred] : []),
        ...time.coaches.filter((coach) => coach !== preferred),
      ].slice(0, open.requiredCoachCount);
      const attached = await transaction
        .update(catalogFulfillments)
        .set({ catalogSessionOccurrenceId: null, updatedAt: input.now })
        .where(
          and(
            eq(catalogFulfillments.id, fulfillment.id),
            isNull(catalogFulfillments.catalogSessionOccurrenceId),
          ),
        )
        .returning({ id: catalogFulfillments.id });
      if (attached.length === 0) return "already" as const;
      await transaction.insert(catalogSessionOccurrences).values({
        id: occurrenceId,
        organizationId: organization.id,
        catalogItemId: item.id,
        startsAt: new Date(time.startsAt),
        endsAt: new Date(time.endsAt),
        timezone: time.timezone,
        localDate: time.localDate,
        localTime: time.localTime,
        coachPersonIds: assigned.map((coach) => coach.personId),
        capacity: quantity,
        createdAt: input.now,
        updatedAt: input.now,
      });
      await transaction
        .update(catalogFulfillments)
        .set({ catalogSessionOccurrenceId: occurrenceId, updatedAt: input.now })
        .where(eq(catalogFulfillments.id, fulfillment.id));
      await transaction.insert(auditLog).values({
        organizationId: organization.id,
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "catalog.lesson_scheduled",
        entityType: "catalog-session-occurrence",
        entityId: occurrenceId,
        reason: "A paid lesson was booked at an open coach time.",
        traceId: input.requestId,
        createdAt: input.now,
      });
      return "booked" as const;
    },
  );
  if (outcome === "taken") {
    throw new LessonSchedulingError(
      "TIME_TAKEN",
      "That time was just taken. Choose another.",
    );
  }
  if (outcome === "already") {
    const current = await getDatabase().query.catalogFulfillments.findFirst({
      where: eq(catalogFulfillments.id, fulfillment.id),
    });
    if (!current?.catalogSessionOccurrenceId) {
      throw new LessonSchedulingError(
        "TIME_TAKEN",
        "That time was just taken. Choose another.",
      );
    }
    return bookingOf(current.catalogSessionOccurrenceId);
  }
  // The same projection a session bought with its time runs: an online
  // lesson gets its room and reminders.
  await fulfillPaidCatalogOrder(order.id, input.now);
  return bookingOf(occurrenceId);
}

/** Paid lessons the person has not chosen a time for yet. */
export async function loadUnscheduledLessons(input: {
  readonly actor: ApiActor;
  readonly organizationId?: string;
}): Promise<readonly UnscheduledLesson[]> {
  const database = getDatabase();
  const rows = await database
    .select({
      orderId: orders.id,
      catalogItemId: catalogItems.id,
      title: catalogItems.title,
      configuration: catalogItems.configuration,
      details: catalogFulfillments.details,
      organizationId: organizations.id,
      organizationSlug: organizations.slug,
      organizationName: organizations.name,
      timezone: organizations.timezone,
    })
    .from(catalogFulfillments)
    .innerJoin(orders, eq(orders.id, catalogFulfillments.orderId))
    .innerJoin(
      catalogItems,
      eq(catalogItems.id, catalogFulfillments.catalogItemId),
    )
    .innerJoin(organizations, eq(organizations.id, catalogItems.organizationId))
    .where(
      and(
        eq(catalogFulfillments.personId, input.actor.personId),
        eq(catalogFulfillments.status, "ready"),
        isNull(catalogFulfillments.catalogSessionOccurrenceId),
        eq(orders.status, "paid"),
        eq(catalogItems.type, "service"),
        input.organizationId
          ? eq(organizations.id, input.organizationId)
          : undefined,
      ),
    )
    .limit(50);
  return rows
    .filter((row) => {
      const schedule = parseSessionDeliveryConfiguration(row.configuration, {
        timezone: row.timezone,
      })?.sessionSchedule;
      return (
        schedule?.mode === "flexible" &&
        bookedByThePlayer(row.configuration) &&
        !isHeldForMembership(row.details)
      );
    })
    .map((row) => ({
      orderId: row.orderId,
      catalogItemId: row.catalogItemId,
      title: row.title,
      organizationId: row.organizationId,
      organizationSlug: row.organizationSlug,
      organizationName: row.organizationName,
    }));
}
