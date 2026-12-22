/**
 * League seasons: create, edit, and every lifecycle transition
 * (docs/state-machines/competition/league-seasons.md).
 *
 * A transition is decided by `planSeasonTransition` in the league engine
 * from facts read on the primary, then written with the season's version as
 * a guard (two operators pressing at once: one wins, the other is told it
 * changed). Each transition appends a `league_season_events` row and an
 * audit row in the same transaction. Notices and refunds run after commit.
 */
import {
  addDays,
  generateLeagueSchedule,
  planSeasonTransition,
  resolvePlayoffBracket,
  seasonPathTo,
  seedLeaguePlayoffs,
  LeagueScheduleError,
  type LeagueSeasonAction,
  type LeagueSeasonStatus,
} from "@duna/league-engine";
import {
  getDatabase,
  getTransactionalDatabase,
  leagueDivisions,
  leagueFixtures,
  leagueRegistrations,
  leagueSeasonEvents,
  leagueSeasons,
  leagueTeams,
  leagueWeeks,
  orders,
} from "@duna/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { refundOrganizationOrder } from "../../catalog-service";
import type {
  LeagueCreateInput,
  LeagueSeasonDetail,
  LeagueSeasonSettings,
} from "../../contracts/leagues";
import { queueLeagueNotices } from "./notify";
import { ensureSeasonOffer } from "./offer";
import { autoAcceptSeasonResults, enterLeagueResult } from "./results";
import {
  assertWriter,
  audit,
  badRequest,
  conflict,
  forbidden,
  hasScope,
  localToUtc,
  notFound,
  preconditionFailed,
  slugify,
  type LeagueContext,
  type Transaction,
} from "./shared";
import {
  derivePlayoffs,
  detailView,
  divisionStandings,
  loadSeasonGraph,
  loadSeasonRow,
  playingTeams,
  seasonFacts,
  type SeasonGraph,
  type SeasonRow,
} from "./store";

export async function loadSeasonForContext(
  context: Pick<LeagueContext, "organizationId">,
  seasonId: string,
): Promise<SeasonGraph> {
  const database = getDatabase();
  const season = await loadSeasonRow(
    database,
    context.organizationId,
    seasonId,
  );
  if (!season) notFound();
  return loadSeasonGraph(database, season);
}

export async function seasonDetail(
  context: LeagueContext,
  seasonId: string,
): Promise<LeagueSeasonDetail> {
  return detailView(await loadSeasonForContext(context, seasonId), context.now);
}

function validateSettings(settings: Partial<LeagueSeasonSettings>) {
  if (
    settings.rosterMin !== undefined &&
    settings.rosterMax !== undefined &&
    settings.rosterMax < settings.rosterMin
  ) {
    badRequest("The roster limit must be at least the minimum.");
  }
  if (
    settings.teamSize !== undefined &&
    settings.rosterMax !== undefined &&
    settings.rosterMax < settings.teamSize
  ) {
    badRequest("The roster limit must hold a full team.");
  }
  if (settings.courts) {
    const labels = settings.courts.map((court) => court.label.toLowerCase());
    if (new Set(labels).size !== labels.length) {
      badRequest("Give every court a different name.");
    }
  }
  if (settings.timezone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: settings.timezone });
    } catch {
      badRequest("Choose a valid time zone.");
    }
  }
}

async function uniqueSlug(
  organizationId: string,
  name: string,
): Promise<string> {
  const base = slugify(name);
  const taken = await getDatabase()
    .select({ slug: leagueSeasons.slug })
    .from(leagueSeasons)
    .where(
      and(
        eq(leagueSeasons.organizationId, organizationId),
        sql`${leagueSeasons.slug} LIKE ${`${base}%`}`,
      ),
    );
  const used = new Set(taken.map((row) => row.slug));
  if (!used.has(base)) return base;
  for (let index = 2; ; index += 1) {
    if (!used.has(`${base}-${index}`)) return `${base}-${index}`;
  }
}

function settingsColumns(settings: Partial<LeagueSeasonSettings>) {
  return {
    ...(settings.name !== undefined ? { name: settings.name } : {}),
    ...(settings.summary !== undefined
      ? { summary: settings.summary || null }
      : {}),
    ...(settings.format !== undefined ? { format: settings.format } : {}),
    ...(settings.teamSize !== undefined ? { teamSize: settings.teamSize } : {}),
    ...(settings.weeks !== undefined ? { weeks: settings.weeks } : {}),
    ...(settings.startsOn !== undefined ? { startsOn: settings.startsOn } : {}),
    ...(settings.timezone !== undefined ? { timezone: settings.timezone } : {}),
    ...(settings.nights !== undefined ? { nights: settings.nights } : {}),
    ...(settings.venueId !== undefined ? { venueId: settings.venueId } : {}),
    ...(settings.courts !== undefined ? { courts: settings.courts } : {}),
    ...(settings.matchMinutes !== undefined
      ? { matchMinutes: settings.matchMinutes }
      : {}),
    ...(settings.roundsPerWeek !== undefined
      ? { roundsPerWeek: settings.roundsPerWeek }
      : {}),
    ...(settings.matchFormat !== undefined
      ? { matchFormat: settings.matchFormat }
      : {}),
    ...(settings.priceMinor !== undefined
      ? { priceMinor: settings.priceMinor }
      : {}),
    ...(settings.currency !== undefined ? { currency: settings.currency } : {}),
    ...(settings.priceBasis !== undefined
      ? { priceBasis: settings.priceBasis }
      : {}),
    ...(settings.rosterMin !== undefined
      ? { rosterMin: settings.rosterMin }
      : {}),
    ...(settings.rosterMax !== undefined
      ? { rosterMax: settings.rosterMax }
      : {}),
    ...(settings.subsAllowed !== undefined
      ? { subsAllowed: settings.subsAllowed }
      : {}),
    ...(settings.subApprovalRequired !== undefined
      ? { subApprovalRequired: settings.subApprovalRequired }
      : {}),
    ...(settings.tiebreakers !== undefined
      ? { tiebreakers: settings.tiebreakers }
      : {}),
    ...(settings.playoff !== undefined ? { playoff: settings.playoff } : {}),
    ...(settings.registrationClosesAt !== undefined
      ? {
          registrationClosesAt: settings.registrationClosesAt
            ? new Date(settings.registrationClosesAt)
            : null,
        }
      : {}),
  };
}

export async function createSeason(
  context: LeagueContext,
  input: LeagueCreateInput,
): Promise<LeagueSeasonDetail> {
  assertWriter(context);
  validateSettings(input);
  const slug = await uniqueSlug(context.organizationId, input.name);
  const seasonId = crypto.randomUUID();
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction.insert(leagueSeasons).values({
      id: seasonId,
      organizationId: context.organizationId,
      slug,
      status: "draft",
      createdByPersonId: context.actor.personId,
      createdAt: context.now,
      updatedAt: context.now,
      ...settingsColumns(input),
      name: input.name,
      weeks: input.weeks,
      startsOn: input.startsOn,
      timezone: input.timezone,
    });
    await transaction.insert(leagueDivisions).values(
      input.divisions.map((division, index) => ({
        seasonId,
        organizationId: context.organizationId,
        name: division.name,
        maxTeams: division.maxTeams ?? null,
        sortOrder: index,
        createdAt: context.now,
        updatedAt: context.now,
      })),
    );
    await audit(transaction, context, {
      action: "league.season_created",
      entityType: "league-season",
      entityId: seasonId,
      after: { ...input, slug },
      reason: "Created a league season.",
    });
  });
  return seasonDetail(context, seasonId);
}

/** Fields that shape the schedule: fixed once it is published. */
const scheduleFields: readonly (keyof LeagueSeasonSettings)[] = [
  "weeks",
  "startsOn",
  "timezone",
  "nights",
  "courts",
  "matchMinutes",
  "roundsPerWeek",
];
/** Fields that shape who signs up: fixed once anyone has. */
const entryFields: readonly (keyof LeagueSeasonSettings)[] = [
  "format",
  "teamSize",
  "priceMinor",
  "currency",
  "priceBasis",
];

export async function updateSeason(
  context: LeagueContext,
  input: {
    readonly seasonId: string;
    readonly version: number;
    readonly settings: Partial<LeagueSeasonSettings>;
    readonly divisions?: readonly {
      readonly id?: string;
      readonly name: string;
      readonly maxTeams?: number;
    }[];
  },
): Promise<LeagueSeasonDetail> {
  assertWriter(context);
  const graph = await loadSeasonForContext(context, input.seasonId);
  const { season } = graph;
  if (season.version !== input.version) {
    conflict("This season changed since you opened it. Reload and try again.");
  }
  const status = season.status as LeagueSeasonStatus;
  if (status === "completed" || status === "cancelled") {
    preconditionFailed("A finished season cannot be edited.");
  }
  const changed = Object.keys(input.settings) as (keyof LeagueSeasonSettings)[];
  if (season.schedulePublishedAt) {
    const locked = changed.filter((field) => scheduleFields.includes(field));
    if (locked.length > 0 || input.divisions) {
      preconditionFailed(
        "The schedule is published: move a week or a match instead of changing the season's shape.",
      );
    }
  }
  const signedUp = graph.registrations.some((row) =>
    ["pending-payment", "confirmed", "waitlisted"].includes(row.status),
  );
  if (signedUp && changed.some((field) => entryFields.includes(field))) {
    preconditionFailed(
      "People have signed up: the format and price can no longer change.",
    );
  }
  if (input.settings.playoff !== undefined && status === "playoffs") {
    preconditionFailed("The playoffs have started.");
  }
  validateSettings({ ...settingsOfRow(season), ...input.settings });
  await getTransactionalDatabase().transaction(async (transaction) => {
    const updated = await transaction
      .update(leagueSeasons)
      .set({
        ...settingsColumns(input.settings),
        version: season.version + 1,
        updatedAt: context.now,
      })
      .where(
        and(
          eq(leagueSeasons.id, season.id),
          eq(leagueSeasons.version, season.version),
        ),
      )
      .returning({ id: leagueSeasons.id });
    if (updated.length === 0) {
      conflict(
        "This season changed since you opened it. Reload and try again.",
      );
    }
    if (input.divisions) {
      await replaceDivisions(transaction, context, graph, input.divisions);
    }
    await audit(transaction, context, {
      action: "league.season_updated",
      entityType: "league-season",
      entityId: season.id,
      before: settingsOfRow(season),
      after: input,
      reason: "Edited a league season.",
    });
  });
  return seasonDetail(context, season.id);
}

function settingsOfRow(season: SeasonRow): Partial<LeagueSeasonSettings> {
  return {
    rosterMin: season.rosterMin,
    rosterMax: season.rosterMax,
    teamSize: season.teamSize,
    courts: season.courts.map((court) => ({ ...court })),
    timezone: season.timezone,
  };
}

async function replaceDivisions(
  transaction: Transaction,
  context: LeagueContext,
  graph: SeasonGraph,
  divisions: readonly { id?: string; name: string; maxTeams?: number }[],
) {
  const keep = new Set(divisions.flatMap((division) => division.id ?? []));
  for (const division of graph.divisions) {
    if (keep.has(division.id)) continue;
    const used =
      graph.teams.some((team) => team.divisionId === division.id) ||
      graph.registrations.some((row) => row.divisionId === division.id);
    if (used) {
      preconditionFailed(
        `${division.name} has sign-ups and cannot be removed.`,
      );
    }
    await transaction
      .delete(leagueDivisions)
      .where(eq(leagueDivisions.id, division.id));
  }
  for (const [index, division] of divisions.entries()) {
    if (division.id) {
      if (!graph.divisions.some((row) => row.id === division.id)) {
        notFound("That division is not in this season.");
      }
      await transaction
        .update(leagueDivisions)
        .set({
          name: division.name,
          maxTeams: division.maxTeams ?? null,
          sortOrder: index,
          updatedAt: context.now,
        })
        .where(eq(leagueDivisions.id, division.id));
    } else {
      await transaction.insert(leagueDivisions).values({
        seasonId: graph.season.id,
        organizationId: context.organizationId,
        name: division.name,
        maxTeams: division.maxTeams ?? null,
        sortOrder: index,
        createdAt: context.now,
        updatedAt: context.now,
      });
    }
  }
}

// ------------------------------------------------------------ transitions

export interface TransitionResult {
  readonly seasonId: string;
  readonly status: LeagueSeasonStatus;
  readonly currentWeek: number;
  readonly version: number;
  readonly notified: number;
  readonly refunds?: { readonly requested: number; readonly failed: number };
}

const resultActions: readonly LeagueSeasonAction[] = [
  "advance-week",
  "start-playoffs",
  "complete",
];

export async function transitionSeason(
  context: LeagueContext,
  input: {
    readonly seasonId: string;
    readonly action: LeagueSeasonAction;
    readonly reason?: string;
  },
): Promise<TransitionResult> {
  assertWriter(context);
  let graph = await loadSeasonForContext(context, input.seasonId);
  if (resultActions.includes(input.action)) {
    if (await autoAcceptSeasonResults(graph, context.now)) {
      graph = await loadSeasonForContext(context, input.seasonId);
    }
  }
  const plan = planSeasonTransition(seasonFacts(graph), input.action);
  if (!plan.ok) preconditionFailed(plan.reason);
  const { season } = graph;
  const reason = input.reason?.trim();
  const paid = graph.registrations.filter(
    (row) => row.status === "confirmed" && row.orderId && row.amountMinor > 0,
  );
  if (input.action === "cancel") {
    if (!reason || reason.length < 5) {
      badRequest("Say why the season is cancelled: players see it.");
    }
    if (paid.length > 0 && !hasScope(context.actor, "payments:write")) {
      forbidden(
        "Cancelling refunds paid registrations: ask someone who manages money.",
      );
    }
  }
  if (input.action === "open-registration") {
    await ensureSeasonOffer(season, context.now);
  }
  const plannedSchedule =
    input.action === "publish-schedule" ? planSchedule(graph) : undefined;
  const nextVersion = season.version + 1;

  await getTransactionalDatabase().transaction(async (transaction) => {
    const moved = await transaction
      .update(leagueSeasons)
      .set({
        status: plan.to,
        currentWeek: plan.currentWeek,
        version: nextVersion,
        updatedAt: context.now,
        ...(input.action === "publish-schedule"
          ? { schedulePublishedAt: context.now }
          : {}),
        ...(plan.to === "completed" ? { completedAt: context.now } : {}),
        ...(plan.to === "cancelled"
          ? { cancelledAt: context.now, cancelReason: reason ?? null }
          : {}),
      })
      .where(
        and(
          eq(leagueSeasons.id, season.id),
          eq(leagueSeasons.version, season.version),
          eq(leagueSeasons.status, season.status),
        ),
      )
      .returning({ id: leagueSeasons.id });
    if (moved.length === 0) {
      conflict(
        "This season changed since you opened it. Reload and try again.",
      );
    }
    switch (input.action) {
      case "publish-schedule":
        await writeSchedule(transaction, context, graph, plannedSchedule!);
        break;
      case "start-playoffs":
        await writePlayoffs(transaction, context, graph);
        break;
      case "complete":
        await writeChampions(transaction, context, graph);
        break;
      case "cancel":
        await transaction
          .update(leagueFixtures)
          .set({ status: "cancelled", updatedAt: context.now })
          .where(
            and(
              eq(leagueFixtures.seasonId, season.id),
              inArray(leagueFixtures.status, [
                "scheduled",
                "reported",
                "disputed",
              ]),
            ),
          );
        await transaction
          .update(leagueRegistrations)
          .set({ status: "cancelled", updatedAt: context.now })
          .where(
            and(
              eq(leagueRegistrations.seasonId, season.id),
              inArray(leagueRegistrations.status, [
                "pending-payment",
                "waitlisted",
              ]),
            ),
          );
        break;
      default:
        break;
    }
    await transaction.insert(leagueSeasonEvents).values({
      seasonId: season.id,
      organizationId: context.organizationId,
      action: input.action,
      fromStatus: season.status,
      toStatus: plan.to,
      week: plan.currentWeek,
      actorPersonId: context.actor.personId,
      reason: reason ?? null,
      requestId: context.requestId,
      occurredAt: context.now,
    });
    await audit(transaction, context, {
      action: `league.${input.action}`,
      entityType: "league-season",
      entityId: season.id,
      before: { status: season.status, week: season.currentWeek },
      after: { status: plan.to, week: plan.currentWeek },
      reason: reason ?? `League season: ${input.action}.`,
    });
  });

  const refunds =
    input.action === "cancel"
      ? await refundSeason(context, graph, reason ?? "Season cancelled")
      : undefined;
  const notified = await noticeFor(context, graph, input.action, reason);
  return {
    seasonId: season.id,
    status: plan.to,
    currentWeek: plan.currentWeek,
    version: nextVersion,
    notified,
    ...(refunds ? { refunds } : {}),
  };
}

function planSchedule(graph: SeasonGraph) {
  const { season } = graph;
  try {
    return generateLeagueSchedule({
      startsOn: season.startsOn,
      weeks: season.weeks,
      nights: season.nights,
      courts: season.courts.map((court) => court.label),
      matchMinutes: season.matchMinutes,
      roundsPerWeek: season.roundsPerWeek,
      divisions: graph.divisions.map((division) => ({
        id: division.id,
        teamIds: playingTeams(graph, division.id).map((team) => team.id),
      })),
    });
  } catch (error) {
    if (error instanceof LeagueScheduleError) preconditionFailed(error.message);
    throw error;
  }
}

/** The schedule a publish would write, without writing it. */
export async function previewSchedule(
  context: LeagueContext,
  seasonId: string,
) {
  const graph = await loadSeasonForContext(context, seasonId);
  const schedule = planSchedule(graph);
  const names = Object.fromEntries(
    graph.teams.map((team) => [team.id, team.name]),
  );
  return {
    weeks: schedule.weeks.map((week) => ({
      week: week.week,
      date: week.date,
      matches: schedule.matches
        .filter((match) => match.week === week.week)
        .map((match) => ({
          divisionId: match.divisionId,
          teamAName: names[match.teamAId] ?? "Team",
          teamBName: names[match.teamBId] ?? "Team",
          date: match.date,
          time: match.time,
          court: match.court,
        })),
      byes: schedule.byes
        .filter((bye) => bye.week === week.week)
        .map((bye) => ({
          divisionId: bye.divisionId,
          teamName: names[bye.teamId] ?? "Team",
        })),
    })),
  };
}

async function writeSchedule(
  transaction: Transaction,
  context: LeagueContext,
  graph: SeasonGraph,
  schedule: ReturnType<typeof generateLeagueSchedule>,
) {
  const { season } = graph;
  // Unpaid entries that never completed checkout do not play.
  await transaction
    .update(leagueTeams)
    .set({ status: "withdrawn", updatedAt: context.now })
    .where(
      and(
        eq(leagueTeams.seasonId, season.id),
        eq(leagueTeams.status, "pending-payment"),
      ),
    );
  const weekIds = new Map<number, string>();
  if (schedule.weeks.length > 0) {
    const rows = await transaction
      .insert(leagueWeeks)
      .values(
        schedule.weeks.map((week) => ({
          seasonId: season.id,
          organizationId: context.organizationId,
          phase: "regular",
          weekNumber: week.week,
          playOn: week.date,
          createdAt: context.now,
          updatedAt: context.now,
        })),
      )
      .returning({ id: leagueWeeks.id, weekNumber: leagueWeeks.weekNumber });
    for (const row of rows) weekIds.set(row.weekNumber, row.id);
  }
  const courtIds = new Map(
    season.courts.map((court) => [court.label, court.courtId]),
  );
  const fixtures = [
    ...schedule.matches.map((match) => ({
      seasonId: season.id,
      organizationId: context.organizationId,
      divisionId: match.divisionId,
      weekId: weekIds.get(match.week)!,
      phase: "regular",
      round: match.round,
      teamAId: match.teamAId,
      teamBId: match.teamBId,
      courtLabel: match.court,
      courtId: courtIds.get(match.court) ?? null,
      startsAt: localToUtc(match.date, match.time, season.timezone),
      status: "scheduled",
      createdAt: context.now,
      updatedAt: context.now,
    })),
    ...schedule.byes.map((bye) => ({
      seasonId: season.id,
      organizationId: context.organizationId,
      divisionId: bye.divisionId,
      weekId: weekIds.get(bye.week)!,
      phase: "regular",
      round: bye.round,
      teamAId: bye.teamId,
      teamBId: null,
      courtLabel: null,
      courtId: null,
      startsAt: null,
      status: "bye",
      createdAt: context.now,
      updatedAt: context.now,
    })),
  ];
  for (let index = 0; index < fixtures.length; index += 200) {
    await transaction
      .insert(leagueFixtures)
      .values(fixtures.slice(index, index + 200));
  }
}

async function writePlayoffs(
  transaction: Transaction,
  context: LeagueContext,
  graph: SeasonGraph,
) {
  const { season } = graph;
  const playoff = season.playoff!;
  const lastWeek = graph.weeks
    .filter((week) => week.phase === "regular")
    .reduce<string>(
      (latest, week) => (week.playOn > latest ? week.playOn : latest),
      season.startsOn,
    );
  const playOn = addDays(lastWeek, 7);
  const [week] = await transaction
    .insert(leagueWeeks)
    .values({
      seasonId: season.id,
      organizationId: context.organizationId,
      phase: "playoffs",
      weekNumber: 1,
      playOn,
      createdAt: context.now,
      updatedAt: context.now,
    })
    .returning({ id: leagueWeeks.id });
  const night =
    [...season.nights].sort(
      (left, right) =>
        ((left.weekday - new Date(`${playOn}T12:00:00Z`).getUTCDay() + 7) % 7) -
          ((right.weekday - new Date(`${playOn}T12:00:00Z`).getUTCDay() + 7) %
            7) || left.startsAt.localeCompare(right.startsAt),
    )[0] ?? season.nights[0]!;
  const nightDate = addDays(
    playOn,
    (night.weekday - new Date(`${playOn}T12:00:00Z`).getUTCDay() + 7) % 7,
  );
  const [startHour, startMinute] = night.startsAt.split(":").map(Number);
  const startMinutes = startHour! * 60 + startMinute!;
  const courts = season.courts.map((court) => court.label);

  type Pending = {
    divisionId: string;
    key: string;
    round: number;
    label: string | null;
    teamAId: string | null;
    teamBId: string | null;
  };
  const pending: Pending[] = [];
  for (const division of graph.divisions) {
    const standings = divisionStandings(graph, division.id);
    const teams = Math.min(playoff.teams, standings.length);
    if (teams < 2) continue;
    const seeded = standings.slice(0, teams);
    for (const row of seeded) {
      await transaction
        .update(leagueTeams)
        .set({ seed: row.rank, updatedAt: context.now })
        .where(eq(leagueTeams.id, row.teamId));
    }
    const bracket = seedLeaguePlayoffs({
      bracketId: `po-${division.id}`,
      standings: seeded,
      names: {},
      teams,
      thirdPlace: playoff.thirdPlace,
    });
    const resolved = resolvePlayoffBracket(bracket, {});
    for (const match of bracket.matches) {
      const sides = resolved.sides[match.id]!;
      if (sides.bye) continue;
      pending.push({
        divisionId: division.id,
        key: match.id,
        round: match.round,
        label:
          match.label ??
          (match.bracket === "winners" ? `Round ${match.round}` : null),
        teamAId: sides.teamAId,
        teamBId: sides.teamBId,
      });
    }
  }
  // Rounds in order across divisions; a round fills the courts before the
  // next time slot, and the next round starts after it.
  let slot = 0;
  const rounds = [...new Set(pending.map((row) => row.round))].sort(
    (a, b) => a - b,
  );
  const rows: (typeof leagueFixtures.$inferInsert)[] = [];
  for (const round of rounds) {
    const inRound = pending.filter((row) => row.round === round);
    inRound.forEach((row, index) => {
      const at =
        startMinutes +
        (slot + Math.floor(index / courts.length)) * season.matchMinutes;
      const time = `${String(Math.floor(at / 60) % 24).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
      const court = courts[index % courts.length]!;
      rows.push({
        seasonId: season.id,
        organizationId: context.organizationId,
        divisionId: row.divisionId,
        weekId: week!.id,
        phase: "playoffs",
        round: row.round,
        bracketMatchKey: row.key,
        bracketLabel: row.label,
        teamAId: row.teamAId,
        teamBId: row.teamBId,
        courtLabel: court,
        startsAt: localToUtc(nightDate, time, season.timezone),
        status: "scheduled",
        createdAt: context.now,
        updatedAt: context.now,
      });
    });
    slot += Math.ceil(inRound.length / courts.length);
  }
  if (rows.length > 0) await transaction.insert(leagueFixtures).values(rows);
}

async function writeChampions(
  transaction: Transaction,
  context: LeagueContext,
  graph: SeasonGraph,
) {
  const playoffs = derivePlayoffs(graph);
  for (const division of graph.divisions) {
    let champion: string | undefined;
    let runnerUp: string | undefined;
    if (graph.season.playoff) {
      const entry = playoffs.find((row) => row.divisionId === division.id);
      champion = entry?.champion;
      runnerUp = entry?.runnerUp;
    } else {
      const standings = divisionStandings(graph, division.id);
      champion = standings[0]?.teamId;
      runnerUp = standings[1]?.teamId;
    }
    await transaction
      .update(leagueDivisions)
      .set({
        championTeamId: champion ?? null,
        runnerUpTeamId: runnerUp ?? null,
        updatedAt: context.now,
      })
      .where(eq(leagueDivisions.id, division.id));
  }
}

/**
 * Cancelling refunds every paid registration in full through the club's
 * refund path (the same one HQ Money uses); a demo club's refunds are
 * simulated there. A failed refund is counted and left for Money.
 */
async function refundSeason(
  context: LeagueContext,
  graph: SeasonGraph,
  reason: string,
): Promise<{ requested: number; failed: number }> {
  const paid = graph.registrations.filter(
    (row) => row.status === "confirmed" && row.orderId && row.amountMinor > 0,
  );
  const orderIds = [...new Set(paid.map((row) => row.orderId!))];
  let failed = 0;
  for (const orderId of orderIds) {
    const order = await getDatabase().query.orders.findFirst({
      where: eq(orders.id, orderId),
    });
    if (!order || order.status !== "paid") continue;
    try {
      await refundOrganizationOrder({
        actor: { ...context.actor, organizationId: context.organizationId },
        orderId,
        amountMinor: order.totalMinor,
        disposition: "original-payment",
        reason: `League season cancelled: ${reason}`,
        requestId: `league-cancel:${graph.season.id}:${orderId}`,
        ...(context.ipAddress ? { ipAddress: context.ipAddress } : {}),
        now: context.now,
      });
      await getDatabase()
        .update(leagueRegistrations)
        .set({ status: "refunded", updatedAt: context.now })
        .where(
          and(
            eq(leagueRegistrations.orderId, orderId),
            eq(leagueRegistrations.seasonId, graph.season.id),
          ),
        );
    } catch {
      failed += 1;
    }
  }
  await getDatabase()
    .update(leagueRegistrations)
    .set({ status: "cancelled", updatedAt: context.now })
    .where(
      and(
        eq(leagueRegistrations.seasonId, graph.season.id),
        eq(leagueRegistrations.status, "confirmed"),
      ),
    );
  return { requested: orderIds.length, failed };
}

function rosteredPeople(graph: SeasonGraph, teamIds?: ReadonlySet<string>) {
  return graph.registrations
    .filter(
      (row) =>
        ["confirmed", "pending-payment", "waitlisted"].includes(row.status) &&
        (!teamIds || (row.teamId && teamIds.has(row.teamId))),
    )
    .map((row) => row.personId);
}

async function noticeFor(
  context: LeagueContext,
  graph: SeasonGraph,
  action: LeagueSeasonAction,
  reason: string | undefined,
): Promise<number> {
  const { season } = graph;
  const base = {
    organizationId: context.organizationId,
    senderPersonId: context.actor.personId,
    now: context.now,
  };
  switch (action) {
    case "publish-schedule":
      return queueLeagueNotices({
        ...base,
        personIds: rosteredPeople(
          graph,
          new Set(playingTeams(graph).map((team) => team.id)),
        ),
        kind: "league-schedule",
        subject: `${season.name}: the schedule is out`,
        body: `See your matches for all ${season.weeks} weeks.`,
      });
    case "start-playoffs": {
      const fresh = await loadSeasonForContext(context, season.id);
      const seeded = new Set(
        fresh.teams.filter((team) => team.seed !== null).map((team) => team.id),
      );
      return queueLeagueNotices({
        ...base,
        personIds: rosteredPeople(fresh, seeded),
        kind: "league-playoffs",
        subject: `${season.name}: you're in the playoffs`,
        body: "Your playoff match is on the schedule.",
      });
    }
    case "cancel":
      return queueLeagueNotices({
        ...base,
        personIds: rosteredPeople(graph),
        kind: "league-cancelled",
        subject: `${season.name} is cancelled`,
        body: reason
          ? `${reason} Paid registrations are refunded to the original payment.`
          : "Paid registrations are refunded to the original payment.",
      });
    default:
      return 0;
  }
}

// ------------------------------------------------- replay to a chosen stage

/**
 * Move a season to `target` by replaying the real transitions, entering
 * operator results for every open match on the way (scores from `scoreFor`).
 * Used by the demo seeder and a later demo stage control; never writes a
 * status directly. The season must already have its teams.
 */
export async function replaySeasonTo(
  context: LeagueContext,
  input: {
    readonly seasonId: string;
    readonly target: Exclude<LeagueSeasonStatus, "draft">;
    /** For `in-season`: the week to stop in, with that week's results entered. */
    readonly throughWeek?: number;
    /** For `in-season`: also enter the current week's results. */
    readonly playCurrentWeek?: boolean;
    readonly cancelReason?: string;
    readonly scoreFor?: (
      fixtureIndex: number,
    ) => readonly { a: number; b: number }[];
  },
): Promise<TransitionResult | undefined> {
  const score =
    input.scoreFor ??
    ((index: number) =>
      index % 3 === 0
        ? [
            { a: 21, b: 17 },
            { a: 18, b: 21 },
            { a: 15, b: 12 },
          ]
        : index % 3 === 1
          ? [
              { a: 16, b: 21 },
              { a: 19, b: 21 },
            ]
          : [
              { a: 21, b: 19 },
              { a: 21, b: 14 },
            ]);
  let graph = await loadSeasonForContext(context, input.seasonId);
  const startStatus = graph.season.status as LeagueSeasonStatus;
  if (startStatus !== "draft" && startStatus !== "registration-open") {
    preconditionFailed("A replay starts from a draft or an open season.");
  }
  const path = seasonPathTo(input.target, {
    weeks: graph.season.weeks,
    throughWeek: input.throughWeek,
    playoffs: Boolean(graph.season.playoff),
  }).filter(
    (action, index) =>
      !(
        index === 0 &&
        action === "open-registration" &&
        startStatus === "registration-open"
      ),
  );
  let fixtureIndex = 0;
  const playOpen = async (
    phase: "regular" | "playoffs",
    throughWeek: number,
  ) => {
    // Playoff rounds unlock one after another: loop until nothing is open.
    for (let pass = 0; pass < 8; pass += 1) {
      graph = await loadSeasonForContext(context, input.seasonId);
      const weekNumber = new Map(
        graph.weeks.map((week) => [week.id, week.weekNumber]),
      );
      const open = graph.fixtures.filter(
        (fixture) =>
          fixture.phase === phase &&
          fixture.status === "scheduled" &&
          fixture.teamAId &&
          fixture.teamBId &&
          (phase === "playoffs" ||
            (weekNumber.get(fixture.weekId) ?? 0) <= throughWeek),
      );
      if (open.length === 0) return;
      for (const fixture of open) {
        await enterLeagueResult(
          {
            ...context,
            requestId: `${context.requestId}:result:${fixtureIndex}`,
          },
          { fixtureId: fixture.id, sets: score(fixtureIndex) },
        );
        fixtureIndex += 1;
      }
    }
  };
  let last: TransitionResult | undefined;
  for (const [step, action] of path.entries()) {
    if (
      action === "advance-week" ||
      action === "start-playoffs" ||
      action === "complete"
    ) {
      graph = await loadSeasonForContext(context, input.seasonId);
      if (graph.season.status === "in-season") {
        await playOpen("regular", graph.season.currentWeek);
      } else if (graph.season.status === "playoffs") {
        await playOpen("playoffs", 0);
      }
    }
    last = await transitionSeason(
      { ...context, requestId: `${context.requestId}:${step}:${action}` },
      {
        seasonId: input.seasonId,
        action,
        ...(action === "cancel"
          ? { reason: input.cancelReason ?? "Not enough teams signed up." }
          : {}),
      },
    );
  }
  if (input.target === "in-season" && input.playCurrentWeek) {
    graph = await loadSeasonForContext(context, input.seasonId);
    await playOpen("regular", graph.season.currentWeek);
  }
  return last;
}
