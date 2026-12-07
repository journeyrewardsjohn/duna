/**
 * League results: the operator enters or corrects a score (always final);
 * players report, the other team confirms or disputes, and an undisputed
 * report is accepted after 30 minutes. The rules are `decideLeagueResult` in
 * the league engine, the same as match results (docs/state-machines/
 * competition/result-confirmation-and-corrections.md).
 *
 * A final playoff result moves the winner into the next bracket match.
 */
import {
  decideLeagueResult,
  winnerFromSets,
  type LeagueFixtureStatus,
  type LeagueResultCommand,
  type LeagueSet,
} from "@duna/league-engine";
import {
  getDatabase,
  getTransactionalDatabase,
  leagueFixtures,
  leagueRegistrations,
  leagueSeasons,
  leagueSubs,
} from "@duna/db";
import { and, eq, inArray, or } from "drizzle-orm";
import type { ApiActor } from "../../context";
import { queueLeagueNotices } from "./notify";
import {
  assertWriter,
  audit,
  conflict,
  forbidden,
  notFound,
  preconditionFailed,
  type LeagueContext,
} from "./shared";
import {
  derivePlayoffs,
  loadSeasonGraph,
  type FixtureRow,
  type SeasonGraph,
  type SeasonRow,
} from "./store";

async function loadFixture(fixtureId: string, organizationId?: string) {
  const [row] = await getDatabase()
    .select({ fixture: leagueFixtures, season: leagueSeasons })
    .from(leagueFixtures)
    .innerJoin(leagueSeasons, eq(leagueSeasons.id, leagueFixtures.seasonId))
    .where(
      and(
        eq(leagueFixtures.id, fixtureId),
        ...(organizationId
          ? [eq(leagueFixtures.organizationId, organizationId)]
          : []),
      ),
    )
    .limit(1);
  if (!row) notFound("This match was not found.");
  return row;
}

function assertSeasonTakesResults(season: SeasonRow, fixture: FixtureRow) {
  if (fixture.phase === "regular" && season.status !== "in-season") {
    preconditionFailed(
      season.status === "playoffs"
        ? "The regular season is closed: its results are fixed."
        : "Results open when the season starts.",
    );
  }
  if (fixture.phase === "playoffs" && season.status !== "playoffs") {
    preconditionFailed("The playoffs are not running.");
  }
}

function sideSets(
  fixture: FixtureRow,
  byTeamId: string,
  sets: readonly LeagueSet[],
): readonly LeagueSet[] {
  // Players enter their own score first; store it from team A's side.
  return byTeamId === fixture.teamBId
    ? sets.map((set) => ({ a: set.b, b: set.a }))
    : sets;
}

async function applyDecision(input: {
  readonly fixture: FixtureRow;
  readonly season: SeasonRow;
  readonly command: LeagueResultCommand;
  readonly actor?: ApiActor;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
  /** A correction is decided as if the match had no result yet. */
  readonly decideAs?: LeagueFixtureStatus;
}) {
  const { fixture, command } = input;
  const decision = decideLeagueResult(
    {
      status: input.decideAs ?? (fixture.status as LeagueFixtureStatus),
      teamAId: fixture.teamAId,
      teamBId: fixture.teamBId,
      reportedByTeamId: fixture.reportedByTeamId,
      reportedAt: fixture.reportedAt,
    },
    command,
  );
  if (!decision.ok) preconditionFailed(decision.reason);
  const sets =
    command.kind === "report" || command.kind === "enter"
      ? [...command.sets]
      : [...fixture.sets];
  const patch = {
    status: decision.status,
    updatedAt: input.now,
    ...(command.kind === "report"
      ? {
          sets,
          winnerTeamId: decision.winnerTeamId ?? null,
          reportedByPersonId: input.actor?.personId ?? null,
          reportedByTeamId: command.byTeamId,
          reportedAt: input.now,
        }
      : {}),
    ...(command.kind === "dispute"
      ? {
          disputedByPersonId: input.actor?.personId ?? null,
          disputeReason: command.reason.trim(),
          disputedAt: input.now,
        }
      : {}),
    ...(command.kind === "enter"
      ? {
          sets,
          winnerTeamId: decision.winnerTeamId ?? null,
          forfeitTeamId: command.forfeitTeamId ?? null,
        }
      : {}),
    ...(decision.status === "final"
      ? {
          resultSource: decision.source ?? "operator",
          finalizedByPersonId:
            command.kind === "auto-accept"
              ? null
              : (input.actor?.personId ?? null),
          finalizedAt: input.now,
        }
      : {}),
  };
  await getTransactionalDatabase().transaction(async (transaction) => {
    const updated = await transaction
      .update(leagueFixtures)
      .set(patch)
      .where(
        and(
          eq(leagueFixtures.id, fixture.id),
          eq(leagueFixtures.status, fixture.status),
        ),
      )
      .returning({ id: leagueFixtures.id });
    if (updated.length === 0) {
      conflict("This match changed a moment ago. Reload and try again.");
    }
    await audit(
      transaction,
      {
        organizationId: fixture.organizationId,
        actor: input.actor,
        requestId: input.requestId,
        now: input.now,
        ipAddress: input.ipAddress,
      },
      {
        action: `league.result_${command.kind}`,
        entityType: "league-fixture",
        entityId: fixture.id,
        before: { status: fixture.status, sets: fixture.sets },
        after: { status: decision.status, sets },
        reason:
          command.kind === "dispute"
            ? "League result disputed."
            : `League result: ${command.kind}.`,
      },
    );
  });
  if (fixture.phase === "playoffs" && decision.status === "final") {
    await advancePlayoffs(input.season, input.now);
  }
  return {
    fixtureId: fixture.id,
    status: decision.status,
    winnerTeamId:
      decision.status === "final" || decision.status === "reported"
        ? (decision.winnerTeamId ?? fixture.winnerTeamId ?? null)
        : (fixture.winnerTeamId ?? null),
  };
}

/** Fill the next bracket match once both of its teams are known. */
async function advancePlayoffs(season: SeasonRow, now: Date) {
  const graph = await loadSeasonGraph(getDatabase(), season);
  const derived = derivePlayoffs(graph);
  for (const entry of derived) {
    for (const fixture of graph.fixtures) {
      if (
        fixture.phase !== "playoffs" ||
        fixture.divisionId !== entry.divisionId ||
        !fixture.bracketMatchKey ||
        fixture.status === "final"
      ) {
        continue;
      }
      const sides = entry.sides[fixture.bracketMatchKey];
      if (!sides) continue;
      if (
        sides.teamAId === fixture.teamAId &&
        sides.teamBId === fixture.teamBId
      ) {
        continue;
      }
      await getDatabase()
        .update(leagueFixtures)
        .set({ teamAId: sides.teamAId, teamBId: sides.teamBId, updatedAt: now })
        .where(eq(leagueFixtures.id, fixture.id));
    }
  }
}

async function noticeResult(fixture: FixtureRow, now: Date) {
  const teamIds = [fixture.teamAId, fixture.teamBId].filter(
    (value): value is string => Boolean(value),
  );
  if (teamIds.length === 0) return;
  const rows = await getDatabase()
    .select({ personId: leagueRegistrations.personId })
    .from(leagueRegistrations)
    .where(
      and(
        inArray(leagueRegistrations.teamId, teamIds),
        eq(leagueRegistrations.status, "confirmed"),
      ),
    );
  await queueLeagueNotices({
    organizationId: fixture.organizationId,
    personIds: rows.map((row) => row.personId),
    kind: "league-result",
    subject: "League result is in",
    body: "Your match result is final. See the standings.",
    now,
  });
}

/** HQ: enter or correct a result. Always final. */
export async function enterLeagueResult(
  context: LeagueContext,
  input: {
    readonly fixtureId: string;
    readonly sets: readonly LeagueSet[];
    readonly forfeitTeamId?: string;
  },
) {
  assertWriter(context);
  const { fixture, season } = await loadFixture(
    input.fixtureId,
    context.organizationId,
  );
  assertSeasonTakesResults(season, fixture);
  if (fixture.phase === "playoffs" && fixture.status === "final") {
    const graph = await loadSeasonGraph(getDatabase(), season);
    const later = graph.fixtures.some(
      (other) =>
        other.phase === "playoffs" &&
        other.divisionId === fixture.divisionId &&
        other.round > fixture.round &&
        other.status === "final",
    );
    if (later) {
      preconditionFailed(
        "A later playoff match is already played: this result is fixed.",
      );
    }
  }
  if (!input.forfeitTeamId) {
    const winner = winnerFromSets(input.sets);
    if ("reason" in winner) preconditionFailed(winner.reason);
  }
  const result = await applyDecision({
    fixture,
    ...(fixture.status === "final" || fixture.status === "disputed"
      ? { decideAs: "scheduled" as const }
      : {}),
    season,
    command: {
      kind: "enter",
      sets: input.sets,
      ...(input.forfeitTeamId ? { forfeitTeamId: input.forfeitTeamId } : {}),
    },
    actor: context.actor,
    requestId: context.requestId,
    now: context.now,
    ipAddress: context.ipAddress,
  });
  await noticeResult(fixture, context.now);
  return result;
}

/** The team the player plays for in this fixture (registered or an approved sub). */
async function actorTeam(
  actor: ApiActor,
  fixture: FixtureRow,
): Promise<string> {
  const teamIds = [fixture.teamAId, fixture.teamBId].filter(
    (value): value is string => Boolean(value),
  );
  if (teamIds.length < 2) preconditionFailed("Both teams must be known first.");
  const [member] = await getDatabase()
    .select({ teamId: leagueRegistrations.teamId })
    .from(leagueRegistrations)
    .where(
      and(
        eq(leagueRegistrations.personId, actor.personId),
        eq(leagueRegistrations.status, "confirmed"),
        inArray(leagueRegistrations.teamId, teamIds),
      ),
    )
    .limit(1);
  if (member?.teamId) return member.teamId;
  const [sub] = await getDatabase()
    .select({ teamId: leagueSubs.teamId })
    .from(leagueSubs)
    .where(
      and(
        eq(leagueSubs.personId, actor.personId),
        eq(leagueSubs.weekId, fixture.weekId),
        eq(leagueSubs.status, "approved"),
        or(...teamIds.map((teamId) => eq(leagueSubs.teamId, teamId))),
      ),
    )
    .limit(1);
  if (sub) return sub.teamId;
  forbidden("Only the players in this match can enter its result.");
}

export async function playerLeagueResult(input: {
  readonly actor: ApiActor;
  readonly fixtureId: string;
  readonly command:
    | { readonly kind: "report"; readonly sets: readonly LeagueSet[] }
    | { readonly kind: "confirm" }
    | { readonly kind: "dispute"; readonly reason: string };
  readonly requestId: string;
  readonly now: Date;
}) {
  const { fixture, season } = await loadFixture(input.fixtureId);
  assertSeasonTakesResults(season, fixture);
  let current = fixture;
  // A report past its window is already accepted: answer with that.
  if (fixture.status === "reported" && input.command.kind !== "report") {
    const accepted = decideLeagueResult(
      {
        status: "reported",
        teamAId: fixture.teamAId,
        teamBId: fixture.teamBId,
        reportedByTeamId: fixture.reportedByTeamId,
        reportedAt: fixture.reportedAt,
      },
      { kind: "auto-accept", now: input.now },
    );
    if (accepted.ok) {
      await applyDecision({
        fixture,
        season,
        command: { kind: "auto-accept", now: input.now },
        requestId: `${input.requestId}:auto`,
        now: input.now,
      });
      const reloaded = await loadFixture(input.fixtureId);
      current = reloaded.fixture;
    }
  }
  const byTeamId = await actorTeam(input.actor, current);
  const command: LeagueResultCommand =
    input.command.kind === "report"
      ? {
          kind: "report",
          byTeamId,
          sets: sideSets(current, byTeamId, input.command.sets),
        }
      : input.command.kind === "confirm"
        ? { kind: "confirm", byTeamId }
        : { kind: "dispute", byTeamId, reason: input.command.reason };
  const result = await applyDecision({
    fixture: current,
    season,
    command,
    actor: input.actor,
    requestId: input.requestId,
    now: input.now,
  });
  if (result.status === "final") await noticeResult(current, input.now);
  return result;
}

/** Accept every report whose 30 minutes have passed. True when any changed. */
export async function autoAcceptSeasonResults(
  graph: SeasonGraph,
  now: Date,
): Promise<boolean> {
  let changed = false;
  for (const fixture of graph.fixtures) {
    if (fixture.status !== "reported") continue;
    const decision = decideLeagueResult(
      {
        status: "reported",
        teamAId: fixture.teamAId,
        teamBId: fixture.teamBId,
        reportedByTeamId: fixture.reportedByTeamId,
        reportedAt: fixture.reportedAt,
      },
      { kind: "auto-accept", now },
    );
    if (!decision.ok) continue;
    await applyDecision({
      fixture,
      season: graph.season,
      command: { kind: "auto-accept", now },
      requestId: `league-auto-accept:${fixture.id}`,
      now,
    });
    changed = true;
  }
  return changed;
}
