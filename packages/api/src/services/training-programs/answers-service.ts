/**
 * "I'm in" and "Can't make it" for club practices and other sessions
 * (`training_event_answers`), modelled in
 * docs/state-machines/tla/SessionAnswers.tla.
 *
 * - An athlete answers for themself, or their verified guardian does. Either
 *   can change the answer until the session starts; the last one counts.
 * - An answer is about one start time. It is refused when the session moved
 *   after the page was opened, and stops counting when it moves later: the
 *   family is asked again.
 * - Only people who are on the program now are counted.
 * - Someone whose team result is still sealed is not shown the program's
 *   sessions, so the list never gives the result away.
 * - Reasons and notes reach coaches and managers only (`training:write`).
 */
import {
  courts,
  getDatabase,
  getTransactionalDatabase,
  organizations,
  trainingEventAnswers,
  trainingEvents,
  trainingProgramParticipants,
  trainingPrograms,
  trainingTeamResults,
  trainingTeamSets,
  venues,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, asc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { z } from "zod";
import type { ApiActor } from "../../context";
import type {
  trainingProgramsAnswerInputSchema,
  trainingProgramsAnswerStates,
  trainingProgramsComingSchema,
  trainingProgramsComingSessionSchema,
  trainingProgramsSessionAnswersSchema,
} from "../../contracts/training-programs";
import { actingFor, followedPeople } from "../training-teams/shared";
import {
  conflict,
  hasScope,
  loadPeople,
  notFound,
  type TrainingContext,
} from "./shared";

type AnswerRow = typeof trainingEventAnswers.$inferSelect;
type ComingSession = z.infer<typeof trainingProgramsComingSessionSchema>;
type SessionAnswers = z.infer<typeof trainingProgramsSessionAnswersSchema>;
type AnswerState = (typeof trainingProgramsAnswerStates)[number];

const COMING_LIMIT = 40;
const DAY_MS = 86_400_000;

/** What an answer says about the session as it stands now. Pure. */
export function answerState(
  row: Pick<AnswerRow, "answer" | "answeredForStartsAt"> | undefined,
  startsAt: Date,
): AnswerState {
  if (!row) return "waiting";
  if (row.answeredForStartsAt.getTime() !== startsAt.getTime()) {
    return "ask-again";
  }
  return row.answer === "in" ? "in" : "out";
}

function answerFields(
  row: AnswerRow | undefined,
  startsAt: Date,
  names: ReadonlyMap<string, { readonly displayName: string }>,
  withReason: boolean,
) {
  const state = answerState(row, startsAt);
  const byName =
    row?.answeredByPersonId && row.answeredByPersonId !== row.personId
      ? names.get(row.answeredByPersonId)?.displayName
      : undefined;
  return {
    state,
    ...(state === "out" && withReason
      ? {
          reason: row!.reason as NonNullable<
            ComingSession["people"][number]["reason"]
          >,
          ...(row!.note ? { note: row!.note } : {}),
        }
      : {}),
    ...(row ? { answeredAt: row.answeredAt.toISOString() } : {}),
    ...(byName ? { answeredByName: byName } : {}),
  };
}

/** Who is on which program now, without programs whose result is sealed. */
async function placesOf(
  personIds: readonly string[],
  programId?: string,
): Promise<{ programId: string; personId: string }[]> {
  if (personIds.length === 0) return [];
  const database = getDatabase();
  const [rows, sealed] = await Promise.all([
    database
      .select({
        programId: trainingProgramParticipants.programId,
        personId: trainingProgramParticipants.personId,
      })
      .from(trainingProgramParticipants)
      .innerJoin(
        trainingPrograms,
        eq(trainingPrograms.id, trainingProgramParticipants.programId),
      )
      .where(
        and(
          inArray(trainingProgramParticipants.personId, [...personIds]),
          eq(trainingProgramParticipants.role, "athlete"),
          inArray(trainingProgramParticipants.status, ["active", "invited"]),
          eq(trainingPrograms.status, "active"),
          programId ? eq(trainingPrograms.id, programId) : undefined,
        ),
      )
      .limit(200),
    database
      .select({
        programId: trainingTeamSets.programId,
        personId: trainingTeamResults.personId,
      })
      .from(trainingTeamResults)
      .innerJoin(
        trainingTeamSets,
        eq(trainingTeamSets.id, trainingTeamResults.setId),
      )
      .where(
        and(
          inArray(trainingTeamResults.personId, [...personIds]),
          eq(trainingTeamResults.visible, true),
          isNull(trainingTeamResults.withdrawnAt),
          isNull(trainingTeamResults.openedAt),
        ),
      ),
  ]);
  const hidden = new Set(
    sealed.map((row) => `${row.programId}:${row.personId}`),
  );
  return rows.filter((row) => !hidden.has(`${row.programId}:${row.personId}`));
}

async function readComing(
  actor: ApiActor,
  personIds: readonly string[],
  window: {
    readonly now: Date;
    readonly days: number;
    readonly programId?: string;
    readonly sessionId?: string;
  },
): Promise<ComingSession[]> {
  const places = await placesOf(personIds, window.programId);
  if (places.length === 0) return [];
  const database = getDatabase();
  const rows = await database
    .select({
      event: trainingEvents,
      programTitle: trainingPrograms.title,
      organizationName: organizations.name,
      venueName: venues.name,
      courtName: courts.name,
    })
    .from(trainingEvents)
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingEvents.programId),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, trainingEvents.organizationId),
    )
    .leftJoin(venues, eq(venues.id, trainingEvents.venueId))
    .leftJoin(courts, eq(courts.id, trainingEvents.courtId))
    .where(
      and(
        inArray(trainingEvents.programId, [
          ...new Set(places.map((place) => place.programId)),
        ]),
        gt(trainingEvents.startsAt, window.now),
        lt(
          trainingEvents.startsAt,
          new Date(window.now.getTime() + window.days * DAY_MS),
        ),
        window.sessionId ? eq(trainingEvents.id, window.sessionId) : undefined,
      ),
    )
    .orderBy(asc(trainingEvents.startsAt), asc(trainingEvents.id))
    .limit(COMING_LIMIT);
  if (rows.length === 0) return [];
  const answers = await database
    .select()
    .from(trainingEventAnswers)
    .where(
      and(
        inArray(
          trainingEventAnswers.trainingEventId,
          rows.map((row) => row.event.id),
        ),
        inArray(trainingEventAnswers.personId, [...personIds]),
      ),
    );
  const names = await loadPeople([
    ...personIds,
    ...answers.map((row) => row.answeredByPersonId),
  ]);
  return rows.map(({ event, ...row }) => ({
    id: event.id,
    programId: event.programId!,
    programTitle: row.programTitle,
    organizationName: row.organizationName,
    kind: event.kind,
    title: event.title,
    startsAt: event.startsAt.toISOString(),
    endsAt: event.endsAt.toISOString(),
    timezone: event.timezone,
    ...(row.venueName ? { venueName: row.venueName } : {}),
    ...(row.courtName ? { courtName: row.courtName } : {}),
    ...(event.status === "cancelled"
      ? { cancelledReason: event.cancellationReason || "Cancelled by the club" }
      : {}),
    people: personIds
      .filter((personId) =>
        places.some(
          (place) =>
            place.programId === event.programId && place.personId === personId,
        ),
      )
      .map((personId) => ({
        ...(names.get(personId) ?? { personId, displayName: "Player" }),
        self: personId === actor.personId,
        ...answerFields(
          answers.find(
            (answer) =>
              answer.trainingEventId === event.id &&
              answer.personId === personId,
          ),
          event.startsAt,
          names,
          true,
        ),
      })),
  }));
}

/** The coming sessions of the caller and the juniors they act for. */
export async function comingSessions(
  actor: ApiActor,
  input: { readonly programId?: string; readonly days: number },
  now: Date,
): Promise<z.infer<typeof trainingProgramsComingSchema>> {
  return {
    items: await readComing(actor, await followedPeople(actor), {
      now,
      days: input.days,
      ...(input.programId ? { programId: input.programId } : {}),
    }),
  };
}

/** Answers for the caller, or a junior they are the verified guardian of. */
export async function answerSession(
  actor: ApiActor,
  input: z.output<typeof trainingProgramsAnswerInputSchema>,
  now: Date,
): Promise<ComingSession> {
  const target = await actingFor(actor, input.personId);
  const [session] = await getDatabase()
    .select({ programId: trainingEvents.programId })
    .from(trainingEvents)
    .where(eq(trainingEvents.id, input.sessionId));
  // Someone taken off the program after this check keeps a row that no
  // staff read counts.
  const [place] = session?.programId
    ? await placesOf([target.personId], session.programId)
    : [];
  if (!place) notFound("This practice was not found.");
  await getTransactionalDatabase().transaction(async (tx) => {
    // Locked, so a move or a cancellation is either seen here or waits.
    const [event] = await tx
      .select()
      .from(trainingEvents)
      .where(eq(trainingEvents.id, input.sessionId))
      .for("update");
    if (!event) notFound("This practice was not found.");
    if (event.status === "cancelled") {
      conflict("The club cancelled this one, so there is nothing to answer.");
    }
    if (event.startsAt <= now) {
      conflict("This one has started. Tell the coach directly.");
    }
    if (event.startsAt.getTime() !== Date.parse(input.startsAt)) {
      conflict("The club moved this one to a new time. Check it and answer.");
    }
    const values = {
      answer: input.answer,
      reason: input.answer === "out" ? input.reason! : null,
      note: input.answer === "out" ? input.note || null : null,
      answeredForStartsAt: event.startsAt,
      answeredByPersonId: actor.personId,
      answeredAt: now,
      updatedAt: now,
    };
    await tx
      .insert(trainingEventAnswers)
      .values({
        ...values,
        trainingEventId: event.id,
        personId: target.personId,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: [
          trainingEventAnswers.trainingEventId,
          trainingEventAnswers.personId,
        ],
        set: values,
      });
  });
  // Never the reason or the note: they can be about someone's health.
  log.info("training-programs.session.answered", {
    sessionId: input.sessionId,
    answer: input.answer,
    asGuardian: target.asGuardian,
  });
  const [item] = await readComing(actor, await followedPeople(actor), {
    now,
    days: 366 * 5,
    sessionId: input.sessionId,
  });
  if (!item) notFound("This practice was not found.");
  return item;
}

/** Who is coming to one session: coming, not coming, then not answered. */
export async function sessionAnswers(
  context: TrainingContext,
  sessionId: string,
): Promise<SessionAnswers> {
  const database = getDatabase();
  const [event] = await database
    .select()
    .from(trainingEvents)
    .where(
      and(
        eq(trainingEvents.id, sessionId),
        eq(trainingEvents.organizationId, context.organizationId),
      ),
    );
  if (!event) notFound("This session was not found.");
  const [athletes, answers] = await Promise.all([
    event.programId
      ? database
          .select({ personId: trainingProgramParticipants.personId })
          .from(trainingProgramParticipants)
          .where(
            and(
              eq(trainingProgramParticipants.programId, event.programId),
              eq(trainingProgramParticipants.role, "athlete"),
              inArray(trainingProgramParticipants.status, [
                "active",
                "invited",
              ]),
            ),
          )
          .limit(400)
      : Promise.resolve([]),
    database
      .select()
      .from(trainingEventAnswers)
      .where(eq(trainingEventAnswers.trainingEventId, event.id)),
  ]);
  const names = await loadPeople([
    ...athletes.map((row) => row.personId),
    ...answers.map((row) => row.answeredByPersonId),
  ]);
  const byPerson = new Map(answers.map((row) => [row.personId, row]));
  const withReason = hasScope(context.actor, "training:write");
  const order: Record<AnswerState, number> = {
    in: 0,
    out: 1,
    "ask-again": 2,
    waiting: 3,
  };
  const people = athletes
    .flatMap(({ personId }) => {
      const person = names.get(personId);
      return person
        ? [
            {
              ...person,
              ...answerFields(
                byPerson.get(personId),
                event.startsAt,
                names,
                withReason,
              ),
            },
          ]
        : [];
    })
    .sort(
      (a, b) =>
        order[a.state] - order[b.state] ||
        a.displayName.localeCompare(b.displayName),
    );
  const count = (...states: AnswerState[]) =>
    people.filter((person) => states.includes(person.state)).length;
  return {
    sessionId: event.id,
    counts: {
      in: count("in"),
      out: count("out"),
      waiting: count("waiting", "ask-again"),
    },
    people,
  };
}

/** Counts for a list of sessions, in one query. */
export async function answerCounts(
  sessionIds: readonly string[],
): Promise<Map<string, { in: number; out: number }>> {
  if (sessionIds.length === 0) return new Map();
  const rows = await getDatabase()
    .select({
      sessionId: trainingEventAnswers.trainingEventId,
      in: sql<number>`(count(*) FILTER (WHERE ${trainingEventAnswers.answer} = 'in'))::int`,
      out: sql<number>`(count(*) FILTER (WHERE ${trainingEventAnswers.answer} = 'out'))::int`,
    })
    .from(trainingEventAnswers)
    .innerJoin(
      trainingEvents,
      eq(trainingEvents.id, trainingEventAnswers.trainingEventId),
    )
    .innerJoin(
      trainingProgramParticipants,
      and(
        eq(trainingProgramParticipants.programId, trainingEvents.programId),
        eq(trainingProgramParticipants.personId, trainingEventAnswers.personId),
        eq(trainingProgramParticipants.role, "athlete"),
        inArray(trainingProgramParticipants.status, ["active", "invited"]),
      ),
    )
    .where(
      and(
        inArray(trainingEventAnswers.trainingEventId, [...sessionIds]),
        eq(trainingEventAnswers.answeredForStartsAt, trainingEvents.startsAt),
      ),
    )
    .groupBy(trainingEventAnswers.trainingEventId);
  return new Map(
    rows.map((row) => [row.sessionId, { in: row.in, out: row.out }]),
  );
}
