/**
 * Publishing teams (TEAMS-A): the checks, publish now, schedule and
 * unschedule, and the scheduled run.
 *
 * Publishing makes the teams final: team rows become active, placed players
 * become active program participants, team coaches become program coaches,
 * and every placed player (and each attended-but-not-placed person the club
 * chose to tell) gets a result and one neutral notice. The scheduled run
 * claims a due set under a row lock and re-checks its state, so running it
 * twice publishes once; notices are deduplicated and claimed by status, so
 * it notifies once.
 */
import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  people,
  trainingPrograms,
  trainingTeamCoaches,
  trainingTeamPlayers,
  trainingTeamResults,
  trainingTeamSets,
  trainingTeams,
} from "@duna/db";
import { log } from "@duna/observability";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { stableHash } from "../../canonical";
import type {
  trainingTeamsNotPlacedSchema,
  trainingTeamsPublishCheckSchema,
  trainingTeamsPublishNowInputSchema,
  trainingTeamsSchedulePublishInputSchema,
  trainingTeamsVersionInputSchema,
} from "../../contracts/training-teams";
import {
  syncMissingProgramTeams,
  syncProgramTeams,
} from "../club-teams/program-teams";
import {
  activateParticipants,
  addProgramCoaches,
  inviteParticipants,
  programAttendees,
  setOfProgram,
  writeSet,
  type DraftWrite,
  type SetRow,
} from "./draft-service";
import {
  deliverTeamNoticesQuietly,
  queueTeamNotices,
  setsWithQueuedNotices,
} from "./notices";
import {
  badRequest,
  conflict,
  loadPersonFacts,
  programForManager,
  staffPersonRef,
  verifiedGuardiansOf,
  type ProgramRow,
  type Reader,
  type TrainingContext,
  type Transaction,
} from "./shared";

type NotPlaced = z.infer<typeof trainingTeamsNotPlacedSchema>;
type PublishCheck = z.infer<typeof trainingTeamsPublishCheckSchema>;
type Problem = PublishCheck["problems"][number];

/** At most this far ahead. */
const MAX_SCHEDULE_DAYS = 90;

function storedNotPlaced(set: SetRow | undefined): NotPlaced | undefined {
  if (!set?.notPlacedMode) return undefined;
  if (set.notPlacedMode === "do-not-notify") return { mode: "do-not-notify" };
  return {
    mode: "note",
    note: set.notPlacedNote ?? "",
    ...(set.notPlacedNextProgramId
      ? { nextProgramId: set.notPlacedNextProgramId }
      : {}),
  };
}

interface CheckResult {
  readonly problems: Problem[];
  readonly placedIds: string[];
  readonly attendedNotPlacedIds: string[];
  readonly teamCount: number;
}

async function runChecks(
  database: Reader,
  program: ProgramRow,
  set: SetRow | undefined,
  notPlaced: NotPlaced | undefined,
): Promise<CheckResult> {
  const problems: Problem[] = [];
  if (set?.status === "published") {
    problems.push({
      code: "already-published",
      message: "These teams are already published.",
    });
  }
  const teams = set
    ? await database
        .select()
        .from(trainingTeams)
        .where(eq(trainingTeams.setId, set.id))
        .orderBy(asc(trainingTeams.sortOrder))
    : [];
  const teamIds = teams.map((team) => team.id);
  const [heads, players] = teamIds.length
    ? await Promise.all([
        database
          .select({ teamId: trainingTeamCoaches.teamId })
          .from(trainingTeamCoaches)
          .where(
            and(
              inArray(trainingTeamCoaches.teamId, teamIds),
              eq(trainingTeamCoaches.role, "head"),
            ),
          ),
        database
          .select({
            teamId: trainingTeamPlayers.teamId,
            personId: trainingTeamPlayers.personId,
          })
          .from(trainingTeamPlayers)
          .where(eq(trainingTeamPlayers.setId, set!.id)),
      ])
    : [[], []];
  if (teams.length === 0) {
    problems.push({ code: "no-teams", message: "Create at least one team." });
  }
  const headed = new Set(heads.map((row) => row.teamId));
  for (const team of teams) {
    const count = players.filter((row) => row.teamId === team.id).length;
    if (!headed.has(team.id)) {
      problems.push({
        code: "team-without-head-coach",
        teamId: team.id,
        message: `${team.name} needs a head coach.`,
      });
    }
    if (count === 0) {
      problems.push({
        code: "team-without-players",
        teamId: team.id,
        message: `${team.name} needs at least one player.`,
      });
    }
    if (team.playerLimit && count > team.playerLimit) {
      problems.push({
        code: "team-over-limit",
        teamId: team.id,
        message: `${team.name} has more than ${team.playerLimit} players.`,
      });
    }
  }
  const placedIds = players.map((row) => row.personId);
  const placed = new Set(placedIds);
  const attendees = await programAttendees(program.id, database);
  const attendedNotPlacedIds = [...attendees]
    .filter(([personId, value]) => value.awaitsResult && !placed.has(personId))
    .map(([personId]) => personId);
  if (attendedNotPlacedIds.length > 0 && !notPlaced) {
    problems.push({
      code: "not-placed-choice-required",
      message: `${attendedNotPlacedIds.length} who attended are not on a team: write the club's note or choose not to notify them.`,
    });
  }
  return { problems, placedIds, attendedNotPlacedIds, teamCount: teams.length };
}

export async function publishCheck(
  context: TrainingContext,
  programId: string,
): Promise<PublishCheck> {
  const program = await programForManager(context, programId);
  const set = await setOfProgram(program.id);
  const checks = await runChecks(
    getDatabase(),
    program,
    set,
    storedNotPlaced(set),
  );
  const [facts, guardians] = await Promise.all([
    loadPersonFacts(checks.attendedNotPlacedIds),
    guardianCounts(checks.placedIds, checks.attendedNotPlacedIds),
  ]);
  return {
    ready: checks.problems.length === 0,
    problems: checks.problems,
    counts: {
      teams: checks.teamCount,
      placed: checks.placedIds.length,
      attendedNotPlaced: checks.attendedNotPlacedIds.length,
    },
    attendedNotPlaced: checks.attendedNotPlacedIds.map((id) =>
      staffPersonRef(facts.get(id), id),
    ),
    guardians,
  };
}

/**
 * How many verified guardians publishing notifies (the same rule
 * `queueTeamNotices` uses): of the placed juniors, and of every junior told
 * when the not-placed note is sent. Each guardian counts once.
 */
async function guardianCounts(
  placedIds: readonly string[],
  notPlacedIds: readonly string[],
): Promise<{ placed: number; withNotPlaced: number }> {
  const everyone = [...new Set([...placedIds, ...notPlacedIds])];
  if (everyone.length === 0) return { placed: 0, withNotPlaced: 0 };
  const minors = await getDatabase()
    .select({ id: people.id })
    .from(people)
    .where(and(inArray(people.id, everyone), eq(people.isMinor, true)));
  const links = await verifiedGuardiansOf(minors.map((row) => row.id));
  const placed = new Set(placedIds);
  return {
    placed: new Set(
      links
        .filter((link) => placed.has(link.minorId))
        .map((link) => link.guardianId),
    ).size,
    withNotPlaced: new Set(links.map((link) => link.guardianId)).size,
  };
}

function refuse(problems: readonly Problem[]): never {
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: problems.map((problem) => problem.message).join(" "),
  });
}

async function assertNextProgram(
  organizationId: string,
  program: ProgramRow,
  notPlaced: NotPlaced | undefined,
) {
  if (notPlaced?.mode !== "note" || !notPlaced.nextProgramId) return;
  if (notPlaced.nextProgramId === program.id) {
    badRequest("Choose another program as the next step.");
  }
  const [row] = await getDatabase()
    .select({ id: trainingPrograms.id })
    .from(trainingPrograms)
    .where(
      and(
        eq(trainingPrograms.id, notPlaced.nextProgramId),
        eq(trainingPrograms.organizationId, organizationId),
      ),
    );
  if (!row) badRequest("The next-step program was not found.");
}

/** Families need some time between hearing and answering. */
function assertTimeToAnswer(set: SetRow, publishAt: Date) {
  if (set.asksToAccept && set.answerBy && set.answerBy <= publishAt) {
    conflict("The time to answer by comes before the teams are published.");
  }
}

function notPlacedColumns(notPlaced: NotPlaced | undefined) {
  if (!notPlaced) return {};
  return notPlaced.mode === "note"
    ? {
        notPlacedMode: "note",
        notPlacedNote: notPlaced.note,
        notPlacedNextProgramId: notPlaced.nextProgramId ?? null,
      }
    : {
        notPlacedMode: "do-not-notify",
        notPlacedNote: null,
        notPlacedNextProgramId: null,
      };
}

/**
 * Makes the set final inside the caller's transaction (the version is
 * raised by the caller). Returns how many notices were queued.
 */
async function finalize(
  tx: Transaction,
  input: {
    readonly organizationId: string;
    readonly program: ProgramRow;
    readonly set: SetRow;
    readonly checks: CheckResult;
    readonly notPlaced: NotPlaced | undefined;
    readonly publishedBy: string | null;
    readonly now: Date;
  },
): Promise<number> {
  const { set, program, checks, now } = input;
  await tx
    .update(trainingTeamSets)
    .set({
      status: "published",
      publishedAt: now,
      publishedByPersonId: input.publishedBy,
      ...notPlacedColumns(input.notPlaced),
      updatedAt: now,
    })
    .where(eq(trainingTeamSets.id, set.id));
  await tx
    .update(trainingTeams)
    .set({ status: "active", updatedAt: now })
    .where(eq(trainingTeams.setId, set.id));
  const placements = await tx
    .select({
      personId: trainingTeamPlayers.personId,
      teamId: trainingTeamPlayers.teamId,
    })
    .from(trainingTeamPlayers)
    .where(eq(trainingTeamPlayers.setId, set.id));
  const join = set.asksToAccept ? inviteParticipants : activateParticipants;
  await join(
    tx,
    program.id,
    placements.map((row) => row.personId),
    now,
  );
  const teamIds = [...new Set(placements.map((row) => row.teamId))];
  const coaches = teamIds.length
    ? await tx
        .select({ personId: trainingTeamCoaches.personId })
        .from(trainingTeamCoaches)
        .where(inArray(trainingTeamCoaches.teamId, teamIds))
    : [];
  await addProgramCoaches(
    tx,
    program.id,
    coaches.map((row) => row.personId),
    now,
  );
  const tell = input.notPlaced?.mode === "note";
  const resultRows = [
    ...placements.map((row) => ({
      personId: row.personId,
      outcome: "made",
      teamId: row.teamId as string | null,
      visible: true,
      answer: set.asksToAccept ? "pending" : null,
    })),
    ...checks.attendedNotPlacedIds.map((personId) => ({
      personId,
      outcome: "not-placed",
      teamId: null,
      visible: tell,
      answer: null,
    })),
  ];
  if (resultRows.length === 0) return 0;
  await tx
    .insert(trainingTeamResults)
    .values(
      resultRows.map((row) => ({
        setId: set.id,
        organizationId: input.organizationId,
        personId: row.personId,
        outcome: row.outcome,
        teamId: row.teamId,
        visible: row.visible,
        answer: row.answer,
        notifiedAt: row.visible ? now : null,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing();
  const stored = await tx
    .select({
      id: trainingTeamResults.id,
      personId: trainingTeamResults.personId,
      visible: trainingTeamResults.visible,
    })
    .from(trainingTeamResults)
    .where(eq(trainingTeamResults.setId, set.id));
  const visible = stored.filter((row) => row.visible);
  return queueTeamNotices(tx, {
    organizationId: input.organizationId,
    setId: set.id,
    kind: "results",
    playerIds: visible.map((row) => row.personId),
    dedupeKey: () => `results:${set.id}`,
    resultIdOf: new Map(visible.map((row) => [row.personId, row.id])),
    now,
  });
}

export async function publishNow(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsPublishNowInputSchema>,
): Promise<DraftWrite> {
  const program = await programForManager(context, input.programId);
  await assertNextProgram(context.organizationId, program, input.notPlaced);
  return writeSet(
    context,
    input,
    {
      published: "refuse",
      scheduled: "allow",
      action: "training-teams.publish",
      reason: "Teams published",
    },
    async (write) => {
      assertTimeToAnswer(write.set, context.now);
      const notPlaced = input.notPlaced ?? storedNotPlaced(write.set);
      const checks = await runChecks(write.tx, program, write.set, notPlaced);
      if (checks.problems.length > 0) refuse(checks.problems);
      await finalize(write.tx, {
        organizationId: context.organizationId,
        program,
        set: write.set,
        checks,
        notPlaced,
        publishedBy: context.actor.personId,
        now: context.now,
      });
      write.deliver = true;
    },
  );
}

export async function schedulePublish(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsSchedulePublishInputSchema>,
): Promise<DraftWrite> {
  const program = await programForManager(context, input.programId);
  const publishAt = new Date(input.publishAt);
  if (publishAt.getTime() <= context.now.getTime() + 60_000) {
    badRequest("Choose a time at least a minute from now, or publish now.");
  }
  if (
    publishAt.getTime() >
    context.now.getTime() + MAX_SCHEDULE_DAYS * 86_400_000
  ) {
    badRequest(`Schedule at most ${MAX_SCHEDULE_DAYS} days ahead.`);
  }
  await assertNextProgram(context.organizationId, program, input.notPlaced);
  return writeSet(
    context,
    input,
    {
      published: "refuse",
      scheduled: "allow",
      action: "training-teams.publish.schedule",
      reason: "Publishing scheduled",
    },
    async (write) => {
      assertTimeToAnswer(write.set, publishAt);
      const notPlaced = input.notPlaced ?? storedNotPlaced(write.set);
      const checks = await runChecks(write.tx, program, write.set, notPlaced);
      if (checks.problems.length > 0) refuse(checks.problems);
      await write.tx
        .update(trainingTeamSets)
        .set({
          status: "scheduled",
          publishAt,
          scheduledByPersonId: context.actor.personId,
          ...notPlacedColumns(notPlaced),
          updatedAt: context.now,
        })
        .where(eq(trainingTeamSets.id, write.set.id));
    },
  );
}

export function unschedulePublish(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsVersionInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "refuse",
      scheduled: "allow",
      action: "training-teams.publish.unschedule",
      reason: "Scheduled publishing cancelled",
    },
    async (write) => {
      if (write.set.status !== "scheduled") {
        conflict("Publishing is not scheduled.");
      }
      await write.tx
        .update(trainingTeamSets)
        .set({
          status: "draft",
          publishAt: null,
          scheduledByPersonId: null,
          updatedAt: context.now,
        })
        .where(eq(trainingTeamSets.id, write.set.id));
    },
  );
}

// ------------------------------------------------------------ scheduled run

export interface ScheduledPublishSummary {
  readonly published: number;
  /** Due sets whose checks failed at publish time: back to draft. */
  readonly returnedToDraft: number;
  readonly noticePasses: number;
}

/**
 * Publishes every due scheduled set, then sends anything still queued.
 * Idempotent and safe to overlap: each set is claimed under a row lock and
 * its state re-read.
 */
export async function runScheduledTeamPublishes(input: {
  readonly now: Date;
  readonly limit?: number;
}): Promise<ScheduledPublishSummary> {
  const limit = Math.min(50, Math.max(1, input.limit ?? 20));
  const due = await getDatabase()
    .select({ id: trainingTeamSets.id })
    .from(trainingTeamSets)
    .where(
      and(
        eq(trainingTeamSets.status, "scheduled"),
        lte(trainingTeamSets.publishAt, input.now),
      ),
    )
    .orderBy(asc(trainingTeamSets.publishAt))
    .limit(limit);
  let published = 0;
  let returnedToDraft = 0;
  const touched = new Set<string>();
  for (const { id } of due) {
    const outcome = await getTransactionalDatabase().transaction(async (tx) => {
      const [set] = await tx
        .select()
        .from(trainingTeamSets)
        .where(eq(trainingTeamSets.id, id))
        .for("update");
      if (
        !set ||
        set.status !== "scheduled" ||
        !set.publishAt ||
        set.publishAt > input.now
      ) {
        return "skipped" as const;
      }
      const [program] = await tx
        .select()
        .from(trainingPrograms)
        .where(eq(trainingPrograms.id, set.programId));
      if (!program) return "skipped" as const;
      const notPlaced = storedNotPlaced(set);
      const checks = await runChecks(tx, program, set, notPlaced);
      const systemAudit = async (action: string, reason: string) => {
        await tx.insert(auditLog).values({
          organizationId: set.organizationId,
          actorPersonId: set.scheduledByPersonId,
          actorType: "system",
          action,
          entityType: "training_team_set",
          entityId: set.id,
          beforeHash: stableHash({ version: set.version, status: set.status }),
          afterHash: null,
          reason,
          traceId: `training-teams.scheduled:${set.id}`,
          ipAddress: null,
          createdAt: input.now,
        });
      };
      if (checks.problems.length > 0) {
        await tx
          .update(trainingTeamSets)
          .set({
            status: "draft",
            publishAt: null,
            version: sql`${trainingTeamSets.version} + 1`,
            updatedAt: input.now,
          })
          .where(eq(trainingTeamSets.id, set.id));
        await systemAudit(
          "training-teams.publish.scheduled-refused",
          checks.problems.map((problem) => problem.code).join(","),
        );
        return "returned" as const;
      }
      await finalize(tx, {
        organizationId: set.organizationId,
        program,
        set,
        checks,
        notPlaced,
        publishedBy: set.scheduledByPersonId,
        now: input.now,
      });
      await syncProgramTeams(tx, set.id, {
        now: input.now,
        actorPersonId: set.scheduledByPersonId,
      });
      await tx
        .update(trainingTeamSets)
        .set({ version: sql`${trainingTeamSets.version} + 1` })
        .where(eq(trainingTeamSets.id, set.id));
      await systemAudit(
        "training-teams.publish.scheduled",
        "Scheduled publish",
      );
      return "published" as const;
    });
    if (outcome === "published") {
      published += 1;
      touched.add(id);
    } else if (outcome === "returned") {
      returnedToDraft += 1;
      log.warn("training-teams.publish.scheduledRefused", { setId: id });
    }
  }
  await syncMissingProgramTeams(input.now, limit);
  for (const setId of await setsWithQueuedNotices(limit)) touched.add(setId);
  for (const setId of touched) {
    await deliverTeamNoticesQuietly(setId, input.now);
  }
  return { published, returnedToDraft, noticePasses: touched.size };
}
