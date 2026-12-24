/**
 * The rule that an offering sold on set dates has at least one session ahead
 * that its coaches can run. It applies when the offering goes on sale and
 * when a live offering's schedule or coaches change. A draft is never held to
 * it: a draft starts from template dates the club has not chosen yet.
 *
 * Sessions are rows on the calendar, so the same moments (and any save that
 * changes the schedule, coaches or places) bring those rows in line.
 *
 * Model: docs/state-machines/tla/OfferingSessions.tla.
 */
import {
  catalogFulfillments,
  catalogItems,
  catalogParticipationSettlements,
  catalogSessionOccurrences,
  getDatabase,
  getTransactionalDatabase,
} from "@duna/db";
import { and, eq, gt, inArray } from "drizzle-orm";
import { loadSessionCoaches } from "./session-coaches";
import {
  type BookableSessionOccurrence,
  generateBookableSessionOccurrences,
  lessonBookingRules,
} from "./session-delivery";

export class CatalogSessionFitError extends Error {
  constructor(
    readonly code: "NO_UPCOMING_SESSION" | "NO_SESSION_FITS_COACHES",
    message: string,
  ) {
    super(message);
    this.name = "CatalogSessionFitError";
  }
}

/** The same refusal, for a change to an offering that is on sale. */
export function liveChangeRefused(
  error: CatalogSessionFitError,
): CatalogSessionFitError {
  return new CatalogSessionFitError(
    error.code,
    `This offering is on sale, so the change was not saved. ${error.message}`,
  );
}

type Configuration = Readonly<Record<string, unknown>>;

interface Offering {
  readonly organizationId: string;
  /** The club's time zone. */
  readonly timezone: string;
  readonly configuration: Configuration;
  readonly now: Date;
}

const WINDOW = { horizonDays: 730, limit: 2_000 } as const;

function serviceOf(configuration: Configuration): Configuration {
  const service = configuration.service;
  return service && typeof service === "object" && !Array.isArray(service)
    ? (service as Configuration)
    : {};
}

/** The schedule and coach settings that decide which sessions exist. */
export function sessionInputsOf(configuration: Configuration): string {
  const service = serviceOf(configuration);
  const chosen = configuration.coachAssignmentMode === "selected";
  return JSON.stringify([
    configuration.sessionSchedule ?? null,
    configuration.durationMinutes ?? service.durationMinutes ?? null,
    // "Every coach" is read from the team each time; the saved list is a copy.
    chosen ? (configuration.coachPersonIds ?? null) : null,
    configuration.requiredCoachCount ?? null,
  ]);
}

/** Places in each session. */
export function sessionSeatsOf(configuration: Configuration): number {
  const seats = Number(
    configuration.capacity ?? serviceOf(configuration).capacity ?? 1,
  );
  return Number.isSafeInteger(seats) && seats > 0 ? seats : 1;
}

function nameList(names: readonly string[]): string {
  const rest = names.length - 2;
  const all = rest > 0 ? [...names.slice(0, 2), `${rest} more`] : names;
  return all.length <= 1
    ? (all[0] ?? "")
    : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/**
 * Throws a CatalogSessionFitError, in words a club can act on, when an
 * offering on set dates has no session ahead that fits its coaches, or when
 * players would pick times from guest coaches, who have none.
 */
export async function assertSessionsFitCoaches(input: Offering): Promise<void> {
  const loaded = await loadSessionCoaches({
    ...input,
    itemConfiguration: input.configuration,
  });
  if (!loaded) return;
  const { configuration, coaches } = loaded;
  const needed = configuration.requiredCoachCount;
  if (configuration.sessionSchedule.mode === "flexible") {
    const guests = coaches.filter((coach) => coach.guest);
    if (
      guests.length > 0 &&
      coaches.length - guests.length < needed &&
      lessonBookingRules(input.configuration).style !== "request-to-book"
    ) {
      throw new CatalogSessionFitError(
        "NO_SESSION_FITS_COACHES",
        `${nameList(guests.map((coach) => coach.displayName))} ${
          guests.length === 1 ? "is a guest coach" : "are guest coaches"
        } with no hours in Duna, so players would have no times to pick. Set dates in Schedule and sessions, or choose a coach with hours in People.`,
      );
    }
    return;
  }
  const window = { ...WINDOW, now: input.now, limit: 1 };
  if (
    generateBookableSessionOccurrences({ configuration, coaches, ...window })
      .length > 0
  ) {
    return;
  }
  // The dates ahead, whoever is free.
  const [next] = scheduledSessions(configuration, input.now, 1);
  if (!next) {
    throw new CatalogSessionFitError(
      "NO_UPCOMING_SESSION",
      "This offering has no date ahead. Add dates in Schedule and sessions before it goes on sale.",
    );
  }
  if (coaches.length === 0) {
    throw new CatalogSessionFitError(
      "NO_SESSION_FITS_COACHES",
      "This offering has no coach to run it. Choose who runs it in People. A guest coach needs only a name.",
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
  throw new CatalogSessionFitError(
    "NO_SESSION_FITS_COACHES",
    `No session has ${needed === 1 ? "a coach who is" : `${needed} coaches who are`} free. The next is ${when} with ${nameList(
      coaches.map((coach) => coach.displayName),
    )}. Change the time, choose who runs it in People, or add their hours in Team.`,
  );
}

/** Every session in the schedule, whoever is free. */
function scheduledSessions(
  configuration: Parameters<
    typeof generateBookableSessionOccurrences
  >[0]["configuration"],
  now: Date,
  limit: number = WINDOW.limit,
): readonly BookableSessionOccurrence[] {
  return generateBookableSessionOccurrences({
    configuration: { ...configuration, requiredCoachCount: 0 },
    coaches: [],
    ...WINDOW,
    now,
    limit,
  });
}

type SessionRow = typeof catalogSessionOccurrences.$inferInsert;

interface Plan {
  readonly rows: (SessionRow & { coachPersonIds: string[] })[];
  /** Start to end of every session in the schedule. */
  readonly scheduled: ReadonlyMap<string, string>;
}

async function plannedSessions(
  input: Offering & { readonly catalogItemId: string },
): Promise<Plan | undefined> {
  const loaded = await loadSessionCoaches({
    ...input,
    itemConfiguration: input.configuration,
  });
  if (!loaded || loaded.configuration.sessionSchedule.mode === "flexible") {
    return undefined;
  }
  const { configuration } = loaded;
  const capacity = sessionSeatsOf(input.configuration);
  const rows = generateBookableSessionOccurrences({
    configuration,
    // A calendar entry this week does not take a session off the calendar;
    // it only stops the session being offered while it lasts.
    coaches: loaded.coaches.map((coach) => ({ ...coach, busyRanges: [] })),
    ...WINDOW,
    now: input.now,
  }).map((occurrence) => ({
    id: crypto.randomUUID(),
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
    capacity,
  }));
  return {
    rows,
    scheduled: new Map(
      scheduledSessions(configuration, input.now).map((occurrence) => [
        occurrence.startsAt,
        occurrence.endsAt,
      ]),
    ),
  };
}

/** The sessions a new offering starts with: none when no coach is free. */
export async function sessionRowsFor(
  input: Offering & { readonly catalogItemId: string },
): Promise<SessionRow[]> {
  return (await plannedSessions(input))?.rows ?? [];
}

const TAKES_A_PLACE: ReadonlySet<string> = new Set([
  "held",
  "pending",
  "ready",
  "fulfilled",
]);

/**
 * Brings an offering's upcoming sessions in line with its saved schedule,
 * coaches and places:
 *  - a session its coaches can run that is not on the calendar is added;
 *  - a session nobody ever booked leaves when its time left the schedule, and
 *    otherwise takes the new coaches;
 *  - a session with any booking keeps its time and coaches;
 *  - places change everywhere except below what is already booked.
 *
 * The plan is made from the saved offering and applied only while that is
 * still what is saved, with the offering locked: two saves at once end with
 * the sessions of the last one.
 */
export async function syncSessionsToSchedule(input: {
  readonly organizationId: string;
  readonly timezone: string;
  readonly catalogItemId: string;
  readonly now: Date;
}): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [item] = await getDatabase()
      .select({ configuration: catalogItems.configuration })
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.id, input.catalogItemId),
          eq(catalogItems.organizationId, input.organizationId),
        ),
      );
    if (!item) return;
    const planned = await plannedSessions({
      ...input,
      configuration: item.configuration,
    });
    if (!planned) return;
    if (await applyPlan(input, item.configuration, planned)) return;
  }
  throw new Error(
    "This offering was changed by someone else at the same time. Save again.",
  );
}

/** False, with nothing written, when the offering was saved since. */
async function applyPlan(
  input: { readonly catalogItemId: string; readonly now: Date },
  configuration: Configuration,
  planned: Plan,
): Promise<boolean> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const [item] = await transaction
      .select({ configuration: catalogItems.configuration })
      .from(catalogItems)
      .where(eq(catalogItems.id, input.catalogItemId))
      .for("update");
    if (
      !item ||
      sessionInputsOf(item.configuration) !== sessionInputsOf(configuration) ||
      sessionSeatsOf(item.configuration) !== sessionSeatsOf(configuration)
    ) {
      return false;
    }
    // Locked, so a booking being made now finishes first and is counted.
    const upcoming = await transaction
      .select({
        id: catalogSessionOccurrences.id,
        startsAt: catalogSessionOccurrences.startsAt,
        endsAt: catalogSessionOccurrences.endsAt,
        capacity: catalogSessionOccurrences.capacity,
        coachPersonIds: catalogSessionOccurrences.coachPersonIds,
      })
      .from(catalogSessionOccurrences)
      .where(
        and(
          eq(catalogSessionOccurrences.catalogItemId, input.catalogItemId),
          eq(catalogSessionOccurrences.status, "scheduled"),
          gt(catalogSessionOccurrences.startsAt, input.now),
        ),
      )
      .for("update");
    const ids = upcoming.map((row) => row.id);
    const used = new Set<string>();
    const taken = new Map<string, number>();
    if (ids.length > 0) {
      const booked = await transaction
        .select({
          id: catalogFulfillments.catalogSessionOccurrenceId,
          status: catalogFulfillments.status,
          details: catalogFulfillments.details,
        })
        .from(catalogFulfillments)
        .where(inArray(catalogFulfillments.catalogSessionOccurrenceId, ids));
      const settled = await transaction
        .select({
          id: catalogParticipationSettlements.catalogSessionOccurrenceId,
        })
        .from(catalogParticipationSettlements)
        .where(
          inArray(
            catalogParticipationSettlements.catalogSessionOccurrenceId,
            ids,
          ),
        );
      for (const row of settled) used.add(row.id);
      for (const row of booked) {
        if (!row.id) continue;
        used.add(row.id);
        if (!TAKES_A_PLACE.has(row.status)) continue;
        const places = Number(row.details.quantity ?? 1);
        taken.set(
          row.id,
          (taken.get(row.id) ?? 0) +
            (Number.isSafeInteger(places) && places > 0 ? places : 1),
        );
      }
    }
    const plannedByStart = new Map(
      planned.rows.map((row) => [row.startsAt.toISOString(), row]),
    );
    const capacity = sessionSeatsOf(configuration);
    const gone: string[] = [];
    const resized: string[] = [];
    const recoached = new Map<string, { coaches: string[]; ids: string[] }>();
    for (const row of upcoming) {
      const start = row.startsAt.toISOString();
      const inSchedule =
        planned.scheduled.get(start) === row.endsAt.toISOString();
      if (!inSchedule && !used.has(row.id)) {
        gone.push(row.id);
        continue;
      }
      if (capacity !== row.capacity && capacity >= (taken.get(row.id) ?? 0)) {
        resized.push(row.id);
      }
      const coaches = plannedByStart.get(start)?.coachPersonIds;
      if (
        coaches &&
        !used.has(row.id) &&
        coaches.join() !== row.coachPersonIds.join()
      ) {
        const same = recoached.get(coaches.join());
        if (same) same.ids.push(row.id);
        else recoached.set(coaches.join(), { coaches, ids: [row.id] });
      }
    }
    if (resized.length > 0) {
      await transaction
        .update(catalogSessionOccurrences)
        .set({ capacity, updatedAt: input.now })
        .where(inArray(catalogSessionOccurrences.id, resized));
    }
    for (const { coaches, ids: changed } of recoached.values()) {
      await transaction
        .update(catalogSessionOccurrences)
        .set({ coachPersonIds: coaches, updatedAt: input.now })
        .where(inArray(catalogSessionOccurrences.id, changed));
    }
    if (gone.length > 0) {
      await transaction
        .delete(catalogSessionOccurrences)
        .where(inArray(catalogSessionOccurrences.id, gone));
    }
    if (planned.rows.length > 0) {
      await transaction
        .insert(catalogSessionOccurrences)
        .values(planned.rows)
        // A date the club cancelled, or one already there, stays as it is.
        .onConflictDoNothing({
          target: [
            catalogSessionOccurrences.catalogItemId,
            catalogSessionOccurrences.startsAt,
          ],
        });
    }
    return true;
  });
}
