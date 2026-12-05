/**
 * Duna Live (LIVE-FINISH): two things the club decides about what people
 * outside the desk can read.
 *
 * - `setSpectatorCourts`: whether signed-out visitors see court numbers at
 *   this event. Players, guardians and staff always do.
 * - `publishSchedulePreview` / `publishSchedule`: show the final draws with
 *   their courts and times to players and the public before the event goes
 *   live, and tell each entered player once. Going live stays its own step
 *   (it opens scoring and the day's notices). The preview's hash covers what
 *   would be shown, so a draw or a time that moved since the review is
 *   refused and reviewed again.
 *
 * No money is read or returned here.
 */
import {
  brackets,
  divisions,
  getDatabase,
  getTransactionalDatabase,
  liveEventState,
  matches,
  registrations,
} from "@duna/db";
import { and, desc, eq, inArray } from "drizzle-orm";
import { stableHash } from "../../canonical";
import { deliverQuietly, queueLiveNotices, type NoticeSummary } from "./notify";
import {
  audit,
  bumpRevision,
  ownedEvent,
  type LiveWriteContext,
} from "./store";
import { LIVE_POLICY, LiveError } from "./types";

const NO_NOTICES: NoticeSummary = { sent: 0, notConfigured: 0, skipped: 0 };

/** Whether signed-out visitors see court numbers at this event. */
export async function setSpectatorCourts(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly visible: boolean;
  },
): Promise<{ spectatorsSeeCourts: boolean }> {
  await ownedEvent(input.organizationId, input.sessionId);
  await getTransactionalDatabase().transaction(async (transaction) => {
    const [current] = await transaction
      .select({ value: liveEventState.spectatorsSeeCourts })
      .from(liveEventState)
      .where(eq(liveEventState.sessionId, input.sessionId))
      .for("update");
    const before = current?.value ?? LIVE_POLICY.spectatorsSeeCourts;
    // Repeating the choice writes nothing more.
    if (before === input.visible && typeof current?.value === "boolean") return;
    await transaction
      .insert(liveEventState)
      .values({
        sessionId: input.sessionId,
        spectatorsSeeCourts: input.visible,
        revision: 1,
        updatedByPersonId: input.actorPersonId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: liveEventState.sessionId,
        set: {
          spectatorsSeeCourts: input.visible,
          updatedByPersonId: input.actorPersonId,
          updatedAt: input.now,
        },
      });
    if (before === input.visible) return;
    await audit(transaction, input, {
      action: "event.spectator_courts_changed",
      entityType: "session",
      entityId: input.sessionId,
      before: { visible: before },
      after: { visible: input.visible },
      reason: input.visible
        ? "Signed-out visitors see court numbers at this event."
        : "Only players, guardians and staff see court numbers at this event.",
    });
    await bumpRevision(transaction, input.sessionId, input.now);
  });
  return { spectatorsSeeCourts: input.visible };
}

const TOLD = ["pending", "confirmed", "waitlisted", "checked-in"] as const;

interface ScheduleReview {
  readonly phase: "upcoming" | "live" | "finished" | "confirmed";
  readonly publishedAt?: string;
  readonly divisions: readonly {
    readonly id: string;
    readonly name: string;
    readonly matches: number;
    readonly scheduled: number;
    readonly withCourt: number;
  }[];
  readonly blockers: readonly string[];
  readonly personIds: readonly string[];
  readonly hash: string;
}

async function reviewSchedule(
  organizationId: string,
  sessionId: string,
): Promise<ScheduleReview> {
  const session = await ownedEvent(organizationId, sessionId);
  const database = getDatabase();
  const [divisionRows, stateRows, registrationRows] = await Promise.all([
    database.select().from(divisions).where(eq(divisions.sessionId, sessionId)),
    database
      .select()
      .from(liveEventState)
      .where(eq(liveEventState.sessionId, sessionId)),
    database
      .select({ personId: registrations.personId })
      .from(registrations)
      .where(
        and(
          eq(registrations.sessionId, sessionId),
          inArray(registrations.status, [...TOLD]),
        ),
      ),
  ]);
  const divisionIds = divisionRows.map((row) => row.id);
  const bracketRows = divisionIds.length
    ? await database
        .select()
        .from(brackets)
        .where(inArray(brackets.divisionId, divisionIds))
        .orderBy(desc(brackets.version))
    : [];
  const latest = new Map<string, typeof brackets.$inferSelect>();
  for (const bracket of bracketRows) {
    if (!latest.has(bracket.divisionId))
      latest.set(bracket.divisionId, bracket);
  }
  const bracketIds = [...latest.values()].map((bracket) => bracket.id);
  const matchRows = (
    bracketIds.length
      ? await database
          .select({
            id: matches.id,
            bracketId: matches.bracketId,
            courtId: matches.courtId,
            scheduledAt: matches.scheduledAt,
            format: matches.format,
          })
          .from(matches)
          .where(inArray(matches.bracketId, bracketIds))
      : []
  ).filter((row) => !(row.format as Record<string, unknown>).voided);

  const state = stateRows[0];
  const phase: ScheduleReview["phase"] = state?.resultsConfirmedAt
    ? "confirmed"
    : state?.finishedAt || session.status === "completed"
      ? "finished"
      : session.status === "live" || session.status === "weather-hold"
        ? "live"
        : "upcoming";
  const blockers: string[] = [];
  if (session.status === "draft") {
    blockers.push("Publish the event before publishing its schedule.");
  } else if (session.status === "cancelled") {
    blockers.push("A cancelled event has no schedule to publish.");
  }
  if (divisionRows.length === 0) blockers.push("Add at least one division.");
  const summary = divisionRows
    .slice()
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((division) => {
      const bracket = latest.get(division.id);
      const own = bracket
        ? matchRows.filter((match) => match.bracketId === bracket.id)
        : [];
      const scheduled = own.filter((match) => match.scheduledAt).length;
      const withCourt = own.filter((match) => match.courtId).length;
      const lifecycle = (
        bracket?.structure as { lifecycle?: { drawFinalizedAt?: string } }
      )?.lifecycle;
      if (!bracket) {
        blockers.push(`${division.name}: generate the competition draw.`);
      } else if (!lifecycle?.drawFinalizedAt && !bracket.liveAt) {
        blockers.push(`${division.name}: finalize the draw or pools.`);
      } else if (own.length === 0) {
        blockers.push(`${division.name}: generate at least one match.`);
      } else if (scheduled < own.length) {
        blockers.push(
          `${division.name}: schedule all ${own.length} matches (${scheduled} ready).`,
        );
      }
      return {
        id: division.id,
        name: division.name,
        matches: own.length,
        scheduled,
        withCourt,
        bracketId: bracket?.id,
      };
    });
  const personIds = [...new Set(registrationRows.map((row) => row.personId))];
  return {
    phase,
    ...(state?.schedulePublishedAt
      ? { publishedAt: state.schedulePublishedAt.toISOString() }
      : {}),
    divisions: summary.map((division) => ({
      id: division.id,
      name: division.name,
      matches: division.matches,
      scheduled: division.scheduled,
      withCourt: division.withCourt,
    })),
    blockers,
    personIds,
    hash: stableHash({
      sessionId,
      status: session.status,
      divisions: summary,
      times: matchRows
        .map(
          (row) =>
            `${row.id}:${row.courtId ?? ""}:${row.scheduledAt?.toISOString() ?? ""}`,
        )
        .sort(),
    }),
  };
}

export async function publishSchedulePreview(input: {
  readonly organizationId: string;
  readonly sessionId: string;
}) {
  const review = await reviewSchedule(input.organizationId, input.sessionId);
  return {
    phase: review.phase,
    ...(review.publishedAt ? { publishedAt: review.publishedAt } : {}),
    divisions: [...review.divisions],
    blockers: [...review.blockers],
    peopleTold: review.personIds.length,
    canPublish:
      review.blockers.length === 0 &&
      review.phase === "upcoming" &&
      !review.publishedAt,
    previewHash: review.hash,
  };
}

/**
 * Shows the schedule to players and the public, and tells each entered
 * player once. Repeating it writes nothing and tells nobody again.
 */
export async function publishSchedule(
  input: LiveWriteContext & {
    readonly sessionId: string;
    readonly previewHash: string;
  },
): Promise<{
  publishedAt: string;
  alreadyPublished: boolean;
  notices: NoticeSummary;
}> {
  const review = await reviewSchedule(input.organizationId, input.sessionId);
  if (review.publishedAt) {
    return {
      publishedAt: review.publishedAt,
      alreadyPublished: true,
      notices: NO_NOTICES,
    };
  }
  if (review.phase !== "upcoming") {
    throw new LiveError(
      "PRECONDITION_FAILED",
      "This event is already live, so its schedule is already public.",
    );
  }
  if (review.blockers.length > 0) {
    throw new LiveError("PRECONDITION_FAILED", review.blockers.join(" "));
  }
  if (review.hash !== input.previewHash) {
    throw new LiveError(
      "CONFLICT",
      "The schedule changed since you reviewed it. Review it again.",
    );
  }
  const written = await getTransactionalDatabase().transaction(
    async (transaction) => {
      const [current] = await transaction
        .select({ at: liveEventState.schedulePublishedAt })
        .from(liveEventState)
        .where(eq(liveEventState.sessionId, input.sessionId))
        .for("update");
      if (current?.at) return { at: current.at, fresh: false };
      await transaction
        .insert(liveEventState)
        .values({
          sessionId: input.sessionId,
          schedulePublishedAt: input.now,
          schedulePublishedByPersonId: input.actorPersonId,
          revision: 1,
          updatedByPersonId: input.actorPersonId,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoUpdate({
          target: liveEventState.sessionId,
          set: {
            schedulePublishedAt: input.now,
            schedulePublishedByPersonId: input.actorPersonId,
            updatedByPersonId: input.actorPersonId,
            updatedAt: input.now,
          },
        });
      await audit(transaction, input, {
        action: "event.schedule_published",
        entityType: "session",
        entityId: input.sessionId,
        after: {
          divisions: review.divisions.map((division) => ({
            id: division.id,
            matches: division.matches,
          })),
          peopleTold: review.personIds.length,
        },
        reason:
          "A person published the schedule: players and the public can read courts and match times before the event goes live.",
      });
      await bumpRevision(transaction, input.sessionId, input.now);
      return { at: input.now, fresh: true };
    },
  );
  if (!written.fresh) {
    return {
      publishedAt: written.at.toISOString(),
      alreadyPublished: true,
      notices: NO_NOTICES,
    };
  }
  const key = `schedule-published:${input.sessionId}`;
  await queueLiveNotices({
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    trigger: "schedule-published",
    dedupeKey: key,
    playerIds: review.personIds,
    now: input.now,
  });
  const delivered = await deliverQuietly(input.sessionId, input.now);
  return {
    publishedAt: written.at.toISOString(),
    alreadyPublished: false,
    notices: delivered.byKey.get(key) ?? NO_NOTICES,
  };
}
