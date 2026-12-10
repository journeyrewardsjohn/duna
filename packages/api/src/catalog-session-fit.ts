/**
 * The rule that an offering sold on set dates has at least one session ahead
 * that its coaches can run. It applies when the offering goes on sale and
 * when a live offering's schedule or coaches change. A draft is never held
 * to it: a draft starts from template dates the owner has not chosen yet.
 *
 * Sessions are rows on the calendar, so the same two moments (and any save
 * that changes the schedule) bring those rows in line with the schedule.
 */
import { and, eq, gt, inArray } from "drizzle-orm";
import {
  catalogFulfillments,
  catalogParticipationSettlements,
  catalogSessionOccurrences,
  getDatabase,
} from "@duna/db";
import { loadSessionCoaches } from "./session-coaches";
import { generateBookableSessionOccurrences } from "./session-delivery";

export class CatalogSessionFitError extends Error {
  constructor(
    readonly code: "NO_UPCOMING_SESSION" | "NO_SESSION_FITS_COACHES",
    message: string,
  ) {
    super(message);
    this.name = "CatalogSessionFitError";
  }
}

/** The schedule and coach settings that decide which sessions exist. */
export function sessionInputsOf(
  configuration: Readonly<Record<string, unknown>>,
): string {
  const service =
    configuration.service &&
    typeof configuration.service === "object" &&
    !Array.isArray(configuration.service)
      ? (configuration.service as Readonly<Record<string, unknown>>)
      : {};
  return JSON.stringify([
    configuration.sessionSchedule ?? null,
    configuration.durationMinutes ?? service.durationMinutes ?? null,
    configuration.coachAssignmentMode ?? null,
    configuration.coachPersonIds ?? null,
    configuration.requiredCoachCount ?? null,
  ]);
}

function nameList(names: readonly string[]): string {
  const shown = names.slice(0, 2);
  const rest = names.length - shown.length;
  const all = rest > 0 ? [...shown, `${rest} more`] : shown;
  return all.length <= 1
    ? (all[0] ?? "")
    : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/**
 * Throws a CatalogSessionFitError, in words an owner can act on, when an
 * offering on set dates has no session ahead that fits its coaches. An
 * offering booked from availability passes.
 */
export async function assertSessionsFitCoaches(input: {
  readonly organizationId: string;
  readonly timezone: string;
  readonly configuration: Readonly<Record<string, unknown>>;
  readonly now: Date;
}): Promise<void> {
  const loaded = await loadSessionCoaches({
    organizationId: input.organizationId,
    itemConfiguration: input.configuration,
    timezone: input.timezone,
    now: input.now,
  });
  if (!loaded || loaded.configuration.sessionSchedule.mode === "flexible") {
    return;
  }
  const { configuration, coaches } = loaded;
  const fits = generateBookableSessionOccurrences({
    configuration,
    coaches,
    now: input.now,
    horizonDays: 730,
    limit: 1,
  });
  if (fits.length > 0) return;
  // The dates ahead, whoever is free.
  const [next] = generateBookableSessionOccurrences({
    configuration: { ...configuration, requiredCoachCount: 0 },
    coaches: [],
    now: input.now,
    horizonDays: 730,
    limit: 1,
  });
  if (!next) {
    throw new CatalogSessionFitError(
      "NO_UPCOMING_SESSION",
      "Every date in this offering's schedule has passed. Add dates in Schedule and sessions before it goes on sale.",
    );
  }
  if (coaches.length === 0) {
    throw new CatalogSessionFitError(
      "NO_SESSION_FITS_COACHES",
      "This offering has no coach to run it. Choose who runs it in People.",
    );
  }
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: next.timezone,
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(next.startsAt));
  const needed = configuration.requiredCoachCount;
  throw new CatalogSessionFitError(
    "NO_SESSION_FITS_COACHES",
    `${needed === 1 ? "No coach is" : `${needed} coaches are not`} free for any session in this offering's schedule. The next is ${when} (${configuration.durationMinutes} minutes) and can use ${nameList(
      coaches.map((coach) => coach.displayName),
    )}. Change the time in Schedule and sessions, choose who runs it in People, or add those hours in Team › Availability.`,
  );
}

/**
 * Brings an offering's upcoming sessions in line with its schedule: adds the
 * sessions its coaches can run that are not on the calendar yet, and removes
 * upcoming sessions nobody has booked whose time has left the schedule (or
 * whose length changed). A session with a booking is never touched.
 */
export async function syncSessionsToSchedule(input: {
  readonly organizationId: string;
  readonly timezone: string;
  readonly catalogItemId: string;
  readonly configuration: Readonly<Record<string, unknown>>;
  readonly now: Date;
}): Promise<void> {
  const loaded = await loadSessionCoaches({
    organizationId: input.organizationId,
    itemConfiguration: input.configuration,
    timezone: input.timezone,
    now: input.now,
  });
  if (!loaded || loaded.configuration.sessionSchedule.mode === "flexible") {
    return;
  }
  const { configuration, coaches } = loaded;
  const window = { now: input.now, horizonDays: 730, limit: 2_000 };
  const fits = generateBookableSessionOccurrences({
    configuration,
    coaches,
    ...window,
  });
  // Every time in the schedule, whoever is free: a session a coach cannot
  // run this week stays on the calendar and simply is not offered.
  const scheduledEnds = new Map(
    generateBookableSessionOccurrences({
      configuration: { ...configuration, requiredCoachCount: 0 },
      coaches: [],
      ...window,
    }).map((occurrence) => [occurrence.startsAt, occurrence.endsAt]),
  );
  const database = getDatabase();
  const upcoming = await database
    .select({
      id: catalogSessionOccurrences.id,
      startsAt: catalogSessionOccurrences.startsAt,
      endsAt: catalogSessionOccurrences.endsAt,
    })
    .from(catalogSessionOccurrences)
    .where(
      and(
        eq(catalogSessionOccurrences.catalogItemId, input.catalogItemId),
        eq(catalogSessionOccurrences.status, "scheduled"),
        gt(catalogSessionOccurrences.startsAt, input.now),
      ),
    );
  const left = upcoming
    .filter(
      (row) =>
        scheduledEnds.get(row.startsAt.toISOString()) !==
        row.endsAt.toISOString(),
    )
    .map((row) => row.id);
  if (left.length > 0) {
    const [booked, settled] = await Promise.all([
      database
        .select({ id: catalogFulfillments.catalogSessionOccurrenceId })
        .from(catalogFulfillments)
        .where(inArray(catalogFulfillments.catalogSessionOccurrenceId, left)),
      database
        .select({
          id: catalogParticipationSettlements.catalogSessionOccurrenceId,
        })
        .from(catalogParticipationSettlements)
        .where(
          inArray(
            catalogParticipationSettlements.catalogSessionOccurrenceId,
            left,
          ),
        ),
    ]);
    const kept = new Set([...booked, ...settled].map((row) => row.id));
    const removable = left.filter((id) => !kept.has(id));
    if (removable.length > 0) {
      await database
        .delete(catalogSessionOccurrences)
        .where(inArray(catalogSessionOccurrences.id, removable));
    }
  }
  if (fits.length === 0) return;
  const capacity = Number(
    input.configuration.capacity ??
      (input.configuration.service as { capacity?: unknown } | undefined)
        ?.capacity ??
      1,
  );
  await database
    .insert(catalogSessionOccurrences)
    .values(
      fits.map((occurrence) => ({
        organizationId: input.organizationId,
        catalogItemId: input.catalogItemId,
        startsAt: new Date(occurrence.startsAt),
        endsAt: new Date(occurrence.endsAt),
        timezone: occurrence.timezone,
        localDate: occurrence.localDate,
        localTime: occurrence.localTime,
        coachPersonIds: occurrence.availableCoaches
          .slice(0, occurrence.requiredCoachCount)
          .map((coach) => coach.personId),
        capacity: Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 1,
      })),
    )
    .onConflictDoNothing({
      target: [
        catalogSessionOccurrences.catalogItemId,
        catalogSessionOccurrences.startsAt,
      ],
    });
}
