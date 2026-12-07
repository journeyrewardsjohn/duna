/**
 * League weeks: a rainout (the week and every week after it move back a
 * week), moving one match, this week's reminder (sent only when staff press
 * it), and subs for one week.
 */
import {
  addDays,
  isOpenFixture,
  type LeagueFixtureStatus,
} from "@duna/league-engine";
import {
  getDatabase,
  getTransactionalDatabase,
  leagueFixtures,
  leagueRegistrations,
  leagueSubs,
  leagueWeeks,
} from "@duna/db";
import { and, eq, isNull } from "drizzle-orm";
import type { ApiActor } from "../../context";
import { loadSeasonForContext } from "./lifecycle";
import { queueLeagueNotices } from "./notify";
import {
  assertWriter,
  audit,
  conflict,
  forbidden,
  localDateOf,
  localToUtc,
  notFound,
  preconditionFailed,
  type LeagueContext,
} from "./shared";
import { loadSeasonGraph, loadSeasonRow } from "./store";

const running = ["scheduled", "in-season", "playoffs"];

function weekPeople(
  graph: Awaited<ReturnType<typeof loadSeasonForContext>>,
  weekIds: ReadonlySet<string>,
) {
  const teamIds = new Set(
    graph.fixtures
      .filter((fixture) => weekIds.has(fixture.weekId))
      .flatMap((fixture) => [fixture.teamAId, fixture.teamBId])
      .filter((value): value is string => Boolean(value)),
  );
  return graph.registrations
    .filter(
      (row) =>
        row.status === "confirmed" && row.teamId && teamIds.has(row.teamId),
    )
    .map((row) => row.personId);
}

/** Rained out: this week and every later week of its phase move back seven days. */
export async function rainOutWeek(
  context: LeagueContext,
  input: {
    readonly seasonId: string;
    readonly weekId: string;
    readonly note: string;
  },
) {
  assertWriter(context);
  const graph = await loadSeasonForContext(context, input.seasonId);
  if (!running.includes(graph.season.status)) {
    preconditionFailed("Only a scheduled or running season has weeks to move.");
  }
  const week = graph.weeks.find((row) => row.id === input.weekId);
  if (!week) notFound("That week is not in this season.");
  const fixtures = graph.fixtures.filter(
    (fixture) => fixture.weekId === week.id,
  );
  if (
    fixtures.some(
      (fixture) => fixture.status === "final" || fixture.status === "reported",
    )
  ) {
    preconditionFailed(
      "Some of this week's results are in: move the unplayed matches one by one.",
    );
  }
  const moving = graph.weeks
    .filter((row) => row.phase === week.phase && row.playOn >= week.playOn)
    .sort((left, right) => right.playOn.localeCompare(left.playOn));
  await getTransactionalDatabase().transaction(async (transaction) => {
    // Latest week first, so no match lands on a court slot still in use.
    for (const row of moving) {
      await transaction
        .update(leagueWeeks)
        .set({
          playOn: addDays(row.playOn, 7),
          originalPlayOn: row.originalPlayOn ?? row.playOn,
          ...(row.id === week.id ? { note: input.note } : {}),
          updatedAt: context.now,
        })
        .where(eq(leagueWeeks.id, row.id));
      for (const fixture of graph.fixtures) {
        if (fixture.weekId !== row.id || !fixture.startsAt) continue;
        if (!isOpenFixture(fixture.status as LeagueFixtureStatus)) continue;
        await transaction
          .update(leagueFixtures)
          .set({
            startsAt: new Date(fixture.startsAt.getTime() + 7 * 86_400_000),
            updatedAt: context.now,
          })
          .where(eq(leagueFixtures.id, fixture.id));
      }
    }
    await audit(transaction, context, {
      action: "league.week_rained_out",
      entityType: "league-week",
      entityId: week.id,
      before: { playOn: week.playOn },
      after: { playOn: addDays(week.playOn, 7), weeksMoved: moving.length },
      reason: input.note,
    });
  });
  const notified = await queueLeagueNotices({
    organizationId: context.organizationId,
    senderPersonId: context.actor.personId,
    personIds: weekPeople(graph, new Set(moving.map((row) => row.id))),
    kind: "league-reminder",
    subject: `${graph.season.name}: rained out`,
    body: `${input.note} Every match moves back one week.`,
    now: context.now,
  });
  return { weeksMoved: moving.length, notified };
}

/** Move one unplayed match to another week, time or court. */
export async function rescheduleFixture(
  context: LeagueContext,
  input: {
    readonly fixtureId: string;
    readonly weekId: string;
    readonly date: string;
    readonly time: string;
    readonly courtLabel: string;
  },
) {
  assertWriter(context);
  const [fixture] = await getDatabase()
    .select()
    .from(leagueFixtures)
    .where(
      and(
        eq(leagueFixtures.id, input.fixtureId),
        eq(leagueFixtures.organizationId, context.organizationId),
      ),
    )
    .limit(1);
  if (!fixture) notFound("This match was not found.");
  if (fixture.status !== "scheduled") {
    preconditionFailed("Only a match without a result can be moved.");
  }
  const graph = await loadSeasonForContext(context, fixture.seasonId);
  if (!running.includes(graph.season.status)) {
    preconditionFailed("The season is not running.");
  }
  const week = graph.weeks.find((row) => row.id === input.weekId);
  if (!week || week.phase !== fixture.phase)
    notFound("That week is not in this season.");
  if (!graph.season.courts.some((court) => court.label === input.courtLabel)) {
    notFound("That court is not one of this season's courts.");
  }
  const startsAt = localToUtc(input.date, input.time, graph.season.timezone);
  const teams = [fixture.teamAId, fixture.teamBId].filter(
    (value): value is string => Boolean(value),
  );
  const clash = graph.fixtures.find(
    (other) =>
      other.id !== fixture.id &&
      other.status !== "cancelled" &&
      other.startsAt?.getTime() === startsAt.getTime() &&
      (other.courtLabel === input.courtLabel ||
        teams.includes(other.teamAId ?? "") ||
        teams.includes(other.teamBId ?? "")),
  );
  if (clash) {
    conflict(
      clash.courtLabel === input.courtLabel
        ? "That court already has a match then."
        : "One of these teams already plays then.",
    );
  }
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .update(leagueFixtures)
      .set({
        weekId: week.id,
        startsAt,
        courtLabel: input.courtLabel,
        courtId:
          graph.season.courts.find((court) => court.label === input.courtLabel)
            ?.courtId ?? null,
        updatedAt: context.now,
      })
      .where(eq(leagueFixtures.id, fixture.id));
    await audit(transaction, context, {
      action: "league.fixture_rescheduled",
      entityType: "league-fixture",
      entityId: fixture.id,
      before: {
        weekId: fixture.weekId,
        startsAt: fixture.startsAt,
        court: fixture.courtLabel,
      },
      after: { weekId: week.id, startsAt, court: input.courtLabel },
      reason: "Moved a league match.",
    });
  });
  return { fixtureId: fixture.id, startsAt: startsAt.toISOString() };
}

/** This week's reminder: staff press send; it goes once per week. */
export async function sendWeekReminder(
  context: LeagueContext,
  input: { readonly seasonId: string; readonly weekId: string },
) {
  assertWriter(context);
  const graph = await loadSeasonForContext(context, input.seasonId);
  const week = graph.weeks.find((row) => row.id === input.weekId);
  if (!week) notFound("That week is not in this season.");
  if (!running.includes(graph.season.status)) {
    preconditionFailed("The season is not running.");
  }
  const claimed = await getDatabase()
    .update(leagueWeeks)
    .set({ remindedAt: context.now, updatedAt: context.now })
    .where(
      and(
        eq(leagueWeeks.id, week.id),
        eq(leagueWeeks.organizationId, context.organizationId),
        isNull(leagueWeeks.remindedAt),
      ),
    )
    .returning({ id: leagueWeeks.id });
  if (claimed.length === 0) {
    preconditionFailed("This week's reminder was already sent.");
  }
  const notified = await queueLeagueNotices({
    organizationId: context.organizationId,
    senderPersonId: context.actor.personId,
    personIds: weekPeople(graph, new Set([week.id])),
    kind: "league-reminder",
    subject: `${graph.season.name}: you play ${week.phase === "playoffs" ? "in the playoffs" : `week ${week.weekNumber}`}`,
    body: `Matches on ${week.playOn}. Check your court and time.`,
    now: context.now,
  });
  return { notified };
}

/** A player asks for a sub from the season's sub list for one week. */
export async function requestLeagueSub(input: {
  readonly actor: ApiActor;
  readonly seasonId: string;
  readonly weekId: string;
  readonly teamId: string;
  readonly subPersonId: string;
  readonly replacesPersonId?: string;
  readonly requestId: string;
  readonly now: Date;
}) {
  const [member] = await getDatabase()
    .select()
    .from(leagueRegistrations)
    .where(
      and(
        eq(leagueRegistrations.seasonId, input.seasonId),
        eq(leagueRegistrations.personId, input.actor.personId),
        eq(leagueRegistrations.teamId, input.teamId),
        eq(leagueRegistrations.status, "confirmed"),
      ),
    )
    .limit(1);
  if (!member) forbidden("Only a player on this team can ask for a sub.");
  const season = await loadSeasonRow(
    getDatabase(),
    member.organizationId,
    input.seasonId,
  );
  if (!season) notFound();
  if (!season.subsAllowed)
    preconditionFailed("This season does not take subs.");
  if (!running.includes(season.status))
    preconditionFailed("The season is not running.");
  const graph = await loadSeasonGraph(getDatabase(), season);
  const week = graph.weeks.find((row) => row.id === input.weekId);
  if (!week) notFound("That week is not in this season.");
  if (week.playOn < localDateOf(input.now, season.timezone)) {
    preconditionFailed("That week has already been played.");
  }
  const pool = graph.registrations.find(
    (row) =>
      row.personId === input.subPersonId &&
      row.role === "sub" &&
      row.status === "confirmed",
  );
  if (!pool) preconditionFailed("Choose someone from the season's sub list.");
  const status = season.subApprovalRequired ? "requested" : "approved";
  const id = crypto.randomUUID();
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .insert(leagueSubs)
      .values({
        id,
        seasonId: season.id,
        organizationId: season.organizationId,
        weekId: week.id,
        teamId: input.teamId,
        personId: input.subPersonId,
        replacesPersonId: input.replacesPersonId ?? null,
        status,
        requestedByPersonId: input.actor.personId,
        createdAt: input.now,
      })
      .onConflictDoNothing();
    await audit(
      transaction,
      {
        organizationId: season.organizationId,
        actor: input.actor,
        requestId: input.requestId,
        now: input.now,
      },
      {
        action: "league.sub_requested",
        entityType: "league-sub",
        entityId: id,
        after: { weekId: week.id, teamId: input.teamId, status },
        reason: "Asked for a sub.",
      },
    );
  });
  return { subId: id, status };
}

export async function decideLeagueSub(
  context: LeagueContext,
  input: { readonly subId: string; readonly approve: boolean },
) {
  assertWriter(context);
  const updated = await getDatabase()
    .update(leagueSubs)
    .set({
      status: input.approve ? "approved" : "declined",
      decidedByPersonId: context.actor.personId,
      decidedAt: context.now,
    })
    .where(
      and(
        eq(leagueSubs.id, input.subId),
        eq(leagueSubs.organizationId, context.organizationId),
        eq(leagueSubs.status, "requested"),
      ),
    )
    .returning({ id: leagueSubs.id, personId: leagueSubs.personId });
  if (updated.length === 0)
    notFound("This sub request was not found or is decided.");
  await getTransactionalDatabase().transaction((transaction) =>
    audit(transaction, context, {
      action: input.approve ? "league.sub_approved" : "league.sub_declined",
      entityType: "league-sub",
      entityId: input.subId,
      reason: input.approve ? "Approved a sub." : "Declined a sub.",
    }),
  );
  return {
    subId: input.subId,
    status: input.approve ? "approved" : "declined",
  };
}
