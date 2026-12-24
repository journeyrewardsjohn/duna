/**
 * The team builder (TEAMS-A): the program's one team set, its teams,
 * coaches and players, and the after-publish changes.
 *
 * Every write carries the version the caller saw. Inside one transaction
 * the set row is locked, the version compared, the change applied and the
 * version raised; an older version is refused as `stale` with the draft as
 * it is now, so two coaches never overwrite each other.
 *
 * States: a draft is edited freely. A scheduled set is frozen (unschedule to
 * edit). A published set keeps its teams; placing adds a player (they get a
 * reveal), moving and coach changes send quiet notices, unplacing needs a
 * staff-only note, and each is written to `training_team_changes` and the
 * audit log.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  trainingProgramCoaches,
  trainingProgramParticipants,
  trainingPrograms,
  trainingTeamChanges,
  trainingTeamCoaches,
  trainingTeamPlayers,
  trainingTeamResults,
  trainingTeamSets,
  trainingTeams,
  trainingTryoutAttendees,
  trainingTryouts,
} from "@duna/db";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { z } from "zod";
import type {
  trainingTeamsChangesSchema,
  trainingTeamsCreateTeamInputSchema,
  trainingTeamsDraftPlayerSchema,
  trainingTeamsDraftSchema,
  trainingTeamsDraftWriteSchema,
  trainingTeamsMovePlayerInputSchema,
  trainingTeamsPlacePlayerInputSchema,
  trainingTeamsRecolourTeamInputSchema,
  trainingTeamsRemoveCoachInputSchema,
  trainingTeamsRenameTeamInputSchema,
  trainingTeamsSetCoachInputSchema,
  trainingTeamsSetInvitationInputSchema,
  trainingTeamsSetStepDownInputSchema,
  trainingTeamsSetTeamLimitInputSchema,
  trainingTeamsTeamInputSchema,
  trainingTeamsUnplacePlayerInputSchema,
} from "../../contracts/training-teams";
import { syncProgramTeams } from "../club-teams/program-teams";
import { deliverTeamNoticesQuietly, queueTeamNotices } from "./notices";
import {
  assertClubPeople,
  assertClubStaff,
  audit,
  badRequest,
  canManageProgram,
  conflict,
  loadPersonFacts,
  notFound,
  programForManager,
  staffPersonRef,
  type ProgramRow,
  type Reader,
  type TrainingContext,
  type Transaction,
} from "./shared";
import { programTitles } from "./tryout-terms";

export type Draft = z.infer<typeof trainingTeamsDraftSchema>;
export type DraftWrite = z.infer<typeof trainingTeamsDraftWriteSchema>;
export type SetRow = typeof trainingTeamSets.$inferSelect;
type TeamRow = typeof trainingTeams.$inferSelect;
type DraftPlayer = z.infer<typeof trainingTeamsDraftPlayerSchema>;
type DeclinedPlayer = Draft["declined"][number];

export const MAX_TEAMS = 24;
const CHANGE_LIST_LIMIT = 200;
const TEAM_CHOICE_LIMIT = 300;

// ------------------------------------------------------------------- reads

export async function setOfProgram(
  programId: string,
): Promise<SetRow | undefined> {
  const [row] = await getDatabase()
    .select()
    .from(trainingTeamSets)
    .where(eq(trainingTeamSets.programId, programId));
  return row;
}

export interface ProgramAttendee {
  readonly attended: boolean;
  /**
   * Attended hoping for this program, so this list owes them an answer. A
   * tryout shared by programs also lists people hoping for another one.
   */
  readonly awaitsResult: boolean;
  readonly averageScore?: number;
  readonly interestProgramId?: string;
}

/**
 * Everyone on a live tryout list of the program, and everyone who tried out
 * elsewhere in the club hoping for this program.
 */
export async function programAttendees(
  programId: string,
  database: Reader = getDatabase(),
): Promise<Map<string, ProgramAttendee>> {
  const interest = sql`coalesce(${trainingTryoutAttendees.interestProgramId}, ${trainingTryouts.programId})`;
  const rows = await database
    .select({
      personId: trainingTryoutAttendees.personId,
      attended: sql<boolean>`bool_or(${trainingTryoutAttendees.attendance} = 'attended')`,
      awaitsResult: sql<boolean>`bool_or(${trainingTryoutAttendees.attendance} = 'attended' and ${interest} = ${programId})`,
      // The latest choice, when a family registered for more than one date.
      interestProgramId: sql<
        string | null
      >`(array_agg(${trainingTryoutAttendees.interestProgramId} order by ${trainingTryoutAttendees.createdAt} desc))[1]`,
      averageHalfPoints: sql<
        string | null
      >`avg(${trainingTryoutAttendees.scoreHalfPoints})`,
    })
    .from(trainingTryoutAttendees)
    .innerJoin(
      trainingTryouts,
      eq(trainingTryouts.id, trainingTryoutAttendees.tryoutId),
    )
    .where(
      and(
        or(
          eq(trainingTryouts.programId, programId),
          eq(trainingTryoutAttendees.interestProgramId, programId),
        ),
        isNull(trainingTryouts.cancelledAt),
      ),
    )
    .groupBy(trainingTryoutAttendees.personId);
  return new Map(
    rows.map((row) => {
      const average =
        row.averageHalfPoints === null
          ? undefined
          : Math.round(Number(row.averageHalfPoints) * 5) / 10;
      return [
        row.personId,
        {
          attended: Boolean(row.attended),
          awaitsResult: Boolean(row.awaitsResult),
          ...(row.interestProgramId
            ? { interestProgramId: row.interestProgramId }
            : {}),
          ...(average !== undefined ? { averageScore: average } : {}),
        },
      ];
    }),
  );
}

function notPlacedOf(set: SetRow): Draft["notPlaced"] {
  if (set.notPlacedMode === "note" && set.notPlacedNote) {
    return {
      mode: "note",
      note: set.notPlacedNote,
      ...(set.notPlacedNextProgramId
        ? { nextProgramId: set.notPlacedNextProgramId }
        : {}),
    };
  }
  if (set.notPlacedMode === "do-not-notify") return { mode: "do-not-notify" };
  return undefined;
}

export async function buildDraft(
  context: TrainingContext,
  program: ProgramRow,
): Promise<Draft> {
  const set = await setOfProgram(program.id);
  const [attendees, canPublish, teamChoices, results] = await Promise.all([
    programAttendees(program.id),
    canManageProgram(context, program.id),
    clubTeams(context.organizationId),
    set
      ? getDatabase()
          .select()
          .from(trainingTeamResults)
          .where(
            and(
              eq(trainingTeamResults.setId, set.id),
              isNull(trainingTeamResults.withdrawnAt),
              isNotNull(trainingTeamResults.answer),
            ),
          )
      : [],
  ]);
  const choices = new Map(teamChoices.map((team) => [team.teamId, team]));
  const answers = new Map(results.map((row) => [row.personId, row]));
  const declined = results.filter((row) => row.answer === "declined");
  const teams = set
    ? await getDatabase()
        .select()
        .from(trainingTeams)
        .where(eq(trainingTeams.setId, set.id))
        .orderBy(asc(trainingTeams.sortOrder), asc(trainingTeams.createdAt))
    : [];
  const teamIds = teams.map((team) => team.id);
  const [coaches, players] = teamIds.length
    ? await Promise.all([
        getDatabase()
          .select()
          .from(trainingTeamCoaches)
          .where(inArray(trainingTeamCoaches.teamId, teamIds))
          .orderBy(asc(trainingTeamCoaches.createdAt)),
        getDatabase()
          .select()
          .from(trainingTeamPlayers)
          .where(eq(trainingTeamPlayers.setId, set!.id))
          .orderBy(asc(trainingTeamPlayers.createdAt)),
      ])
    : [[], []];
  const placed = new Set(players.map((row) => row.personId));
  const unplacedIds = [...attendees.keys()].filter((id) => !placed.has(id));
  const facts = await loadPersonFacts([
    ...coaches.map((row) => row.personId),
    ...players.map((row) => row.personId),
    ...unplacedIds,
    ...declined.map((row) => row.personId),
    set?.publishedByPersonId,
  ]);
  const interests = await programTitles(
    [...attendees.values()].map((row) => row.interestProgramId),
  );
  const playerOf = (personId: string): DraftPlayer => {
    const tryout = attendees.get(personId);
    const interest = tryout?.interestProgramId;
    // A declined place is listed on its own; here it is an open player again.
    const answer = placed.has(personId) ? answers.get(personId) : undefined;
    return {
      person: staffPersonRef(facts.get(personId), personId),
      isMinor: facts.get(personId)?.isMinor ?? false,
      attended: tryout?.attended ?? false,
      ...(tryout?.averageScore !== undefined
        ? { averageScore: tryout.averageScore }
        : {}),
      ...(interest && interests.has(interest)
        ? { interest: { programId: interest, title: interests.get(interest)! } }
        : {}),
      ...(answer
        ? { answer: answer.answer as "pending" | "accepted" | "declined" }
        : {}),
      ...(answer?.answeredAt
        ? { answeredAt: answer.answeredAt.toISOString() }
        : {}),
    };
  };
  const unplaced = unplacedIds
    .map(playerOf)
    .sort(
      (a, b) =>
        Number(b.attended) - Number(a.attended) ||
        a.person.displayName.localeCompare(b.person.displayName),
    );
  const notPlaced = set ? notPlacedOf(set) : undefined;
  return {
    programId: program.id,
    programTitle: program.title,
    timezone: program.timezone,
    ...(set ? { setId: set.id } : {}),
    status: (set?.status ?? "draft") as Draft["status"],
    version: set?.version ?? 0,
    ...(set?.publishAt ? { publishAt: set.publishAt.toISOString() } : {}),
    ...(set?.publishedAt ? { publishedAt: set.publishedAt.toISOString() } : {}),
    ...(set?.publishedByPersonId
      ? {
          publishedBy: staffPersonRef(
            facts.get(set.publishedByPersonId),
            set.publishedByPersonId,
          ),
        }
      : {}),
    ...(notPlaced ? { notPlaced } : {}),
    canPublish,
    teams: teams.map((team) => ({
      id: team.id,
      name: team.name,
      colourKey: team.colourKey as Draft["teams"][number]["colourKey"],
      ...(team.playerLimit ? { playerLimit: team.playerLimit } : {}),
      sortOrder: team.sortOrder,
      status: team.status as "draft" | "active",
      ...(team.stepDownTeamId && choices.has(team.stepDownTeamId)
        ? { stepDownTeam: choices.get(team.stepDownTeamId)! }
        : {}),
      coaches: coaches
        .filter((row) => row.teamId === team.id)
        .sort((a, b) => (a.role === b.role ? 0 : a.role === "head" ? -1 : 1))
        .map((row) => ({
          person: staffPersonRef(facts.get(row.personId), row.personId),
          role: row.role as "head" | "assistant",
        })),
      players: players
        .filter((row) => row.teamId === team.id)
        .map((row) => playerOf(row.personId)),
    })),
    unplaced,
    asksToAccept: set?.asksToAccept ?? false,
    ...(set?.answerBy ? { answerBy: set.answerBy.toISOString() } : {}),
    declined: declined.map((row) => ({
      person: staffPersonRef(facts.get(row.personId), row.personId),
      teamId: row.teamId!,
      reason: row.declineReason as DeclinedPlayer["reason"],
      ...(row.declineNote ? { note: row.declineNote } : {}),
      answeredAt: row.answeredAt!.toISOString(),
      ...(row.steppedToTeamId && choices.has(row.steppedToTeamId)
        ? {
            steppedTo: {
              teamId: row.steppedToTeamId,
              name: choices.get(row.steppedToTeamId)!.name,
            },
          }
        : {}),
    })),
    teamChoices,
  };
}

/** Every team of the club's live programs, for "offer this team instead". */
async function clubTeams(
  organizationId: string,
): Promise<Draft["teamChoices"]> {
  return getDatabase()
    .select({
      teamId: trainingTeams.id,
      name: trainingTeams.name,
      programId: trainingPrograms.id,
      programTitle: trainingPrograms.title,
    })
    .from(trainingTeams)
    .innerJoin(trainingTeamSets, eq(trainingTeamSets.id, trainingTeams.setId))
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .where(
      and(
        eq(trainingTeams.organizationId, organizationId),
        isNull(trainingPrograms.cancelledAt),
        ne(trainingPrograms.status, "archived"),
      ),
    )
    .orderBy(asc(trainingPrograms.title), asc(trainingTeams.sortOrder))
    .limit(TEAM_CHOICE_LIMIT);
}

export async function getDraft(
  context: TrainingContext,
  programId: string,
): Promise<Draft> {
  const program = await programForManager(context, programId);
  return buildDraft(context, program);
}

// ------------------------------------------------------------------ writes

export interface WriteStep {
  readonly tx: Transaction;
  readonly set: SetRow;
  readonly program: ProgramRow;
  /** Ask for a delivery pass after the transaction commits. */
  deliver: boolean;
}

export interface WriteRules {
  /** What a published set does with this write. */
  readonly published: "refuse" | "allow";
  /** A scheduled set is frozen unless the write says otherwise. */
  readonly scheduled?: "refuse" | "allow";
  readonly action: string;
  readonly reason: string;
}

/**
 * Locks the set, compares the version, runs the step and raises the
 * version. Version 0 means "no set yet": the first write creates it.
 */
export async function writeSet(
  context: TrainingContext,
  input: { readonly programId: string; readonly version: number },
  rules: WriteRules,
  step: (write: WriteStep) => Promise<void>,
): Promise<DraftWrite> {
  const program = await programForManager(context, input.programId);
  const outcome = await getTransactionalDatabase().transaction(async (tx) => {
    let [set] = await tx
      .select()
      .from(trainingTeamSets)
      .where(eq(trainingTeamSets.programId, program.id))
      .for("update");
    if (!set) {
      if (input.version !== 0) return { stale: true as const };
      const created = await tx
        .insert(trainingTeamSets)
        .values({
          organizationId: context.organizationId,
          programId: program.id,
          createdAt: context.now,
          updatedAt: context.now,
        })
        .onConflictDoNothing()
        .returning();
      // Someone else created it first: what this caller saw is stale.
      if (created.length === 0) return { stale: true as const };
      set = created[0]!;
    } else if (set.version !== input.version) {
      return { stale: true as const };
    }
    if (set.status === "published" && rules.published === "refuse") {
      conflict("These teams are published; this change is not available.");
    }
    if (set.status === "scheduled" && rules.scheduled !== "allow") {
      conflict("Publishing is scheduled. Unschedule it to change the teams.");
    }
    const write: WriteStep = { tx, set, program, deliver: false };
    await step(write);
    await syncProgramTeams(tx, set.id, {
      now: context.now,
      actorPersonId: context.actor.personId,
    });
    const [after] = await tx
      .update(trainingTeamSets)
      .set({
        version: sql`${trainingTeamSets.version} + 1`,
        updatedAt: context.now,
      })
      .where(eq(trainingTeamSets.id, set.id))
      .returning({
        version: trainingTeamSets.version,
        status: trainingTeamSets.status,
      });
    await audit(tx, context, {
      action: rules.action,
      entityType: "training_team_set",
      entityId: set.id,
      before: { version: set.version, status: set.status },
      after,
      reason: rules.reason,
    });
    return { stale: false as const, setId: set.id, deliver: write.deliver };
  });
  if (!outcome.stale && outcome.deliver) {
    await deliverTeamNoticesQuietly(outcome.setId, context.now);
  }
  return {
    outcome: outcome.stale ? "stale" : "saved",
    draft: await buildDraft(context, program),
  };
}

async function teamInSet(
  tx: Transaction,
  setId: string,
  teamId: string,
): Promise<TeamRow> {
  const [team] = await tx
    .select()
    .from(trainingTeams)
    .where(and(eq(trainingTeams.id, teamId), eq(trainingTeams.setId, setId)));
  if (!team) notFound("This team was not found.");
  return team;
}

async function assertNameFree(
  tx: Transaction,
  setId: string,
  name: string,
  exceptTeamId?: string,
) {
  const [clash] = await tx
    .select({ id: trainingTeams.id })
    .from(trainingTeams)
    .where(
      and(
        eq(trainingTeams.setId, setId),
        sql`lower(${trainingTeams.name}) = lower(${name})`,
        ...(exceptTeamId ? [ne(trainingTeams.id, exceptTeamId)] : []),
      ),
    );
  if (clash) conflict("Another team already has this name.");
}

async function playerCount(tx: Transaction, teamId: string): Promise<number> {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(trainingTeamPlayers)
    .where(eq(trainingTeamPlayers.teamId, teamId));
  return row?.count ?? 0;
}

async function assertRoom(tx: Transaction, team: TeamRow) {
  if (
    team.playerLimit &&
    (await playerCount(tx, team.id)) >= team.playerLimit
  ) {
    conflict(`${team.name} is full (${team.playerLimit} players).`);
  }
}

export async function recordChange(
  write: Pick<WriteStep, "tx" | "set">,
  context: Pick<TrainingContext, "actor" | "organizationId" | "now">,
  values: Omit<
    typeof trainingTeamChanges.$inferInsert,
    "setId" | "organizationId" | "actorPersonId" | "createdAt"
  >,
): Promise<string> {
  const [change] = await write.tx
    .insert(trainingTeamChanges)
    .values({
      ...values,
      setId: write.set.id,
      organizationId: context.organizationId,
      actorPersonId: context.actor.personId,
      createdAt: context.now,
    })
    .returning({ id: trainingTeamChanges.id });
  return change!.id;
}

async function setNoticeCount(
  tx: Transaction,
  changeId: string,
  count: number,
) {
  if (count === 0) return;
  await tx
    .update(trainingTeamChanges)
    .set({ noticeCount: count })
    .where(eq(trainingTeamChanges.id, changeId));
}

/** Placed players become active program participants. */
export async function activateParticipants(
  tx: Transaction,
  programId: string,
  personIds: readonly string[],
  now: Date,
) {
  if (personIds.length === 0) return;
  await tx
    .insert(trainingProgramParticipants)
    .values(
      personIds.map((personId) => ({
        programId,
        personId,
        role: "athlete",
        status: "active",
        joinedAt: now,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: [
        trainingProgramParticipants.programId,
        trainingProgramParticipants.personId,
      ],
      set: { status: "active", updatedAt: now },
    });
}

/**
 * Placed players who still have to accept: invited, unless they already
 * train in the program.
 */
export async function inviteParticipants(
  tx: Transaction,
  programId: string,
  personIds: readonly string[],
  now: Date,
) {
  if (personIds.length === 0) return;
  await tx
    .insert(trainingProgramParticipants)
    .values(
      personIds.map((personId) => ({
        programId,
        personId,
        role: "athlete",
        status: "invited",
        joinedAt: now,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: [
        trainingProgramParticipants.programId,
        trainingProgramParticipants.personId,
      ],
      set: { status: "invited", updatedAt: now },
      setWhere: inArray(trainingProgramParticipants.status, [
        "removed",
        "completed",
      ]),
    });
}

// -------------------------------------------------------------------- teams

export function createTeam(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsCreateTeamInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "refuse",
      action: "training-teams.team.create",
      reason: "Team created",
    },
    async ({ tx, set }) => {
      const [stats] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          last: sql<number>`coalesce(max(${trainingTeams.sortOrder}), -1)::int`,
        })
        .from(trainingTeams)
        .where(eq(trainingTeams.setId, set.id));
      if ((stats?.count ?? 0) >= MAX_TEAMS) {
        conflict(`A program can hold at most ${MAX_TEAMS} teams.`);
      }
      await assertNameFree(tx, set.id, input.name);
      await tx.insert(trainingTeams).values({
        setId: set.id,
        organizationId: context.organizationId,
        name: input.name,
        colourKey: input.colourKey,
        playerLimit: input.playerLimit ?? null,
        sortOrder: (stats?.last ?? -1) + 1,
        createdAt: context.now,
        updatedAt: context.now,
      });
    },
  );
}

export function renameTeam(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsRenameTeamInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.team.rename",
      reason: "Team renamed",
    },
    async (write) => {
      const team = await teamInSet(write.tx, write.set.id, input.teamId);
      if (team.name === input.name) return;
      await assertNameFree(write.tx, write.set.id, input.name, team.id);
      await write.tx
        .update(trainingTeams)
        .set({ name: input.name, updatedAt: context.now })
        .where(eq(trainingTeams.id, team.id));
      if (write.set.status === "published") {
        await recordChange(write, context, {
          kind: "renamed",
          teamId: team.id,
          note: `${team.name} → ${input.name}`,
        });
      }
    },
  );
}

export function recolourTeam(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsRecolourTeamInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.team.recolour",
      reason: "Team colour changed",
    },
    async (write) => {
      const team = await teamInSet(write.tx, write.set.id, input.teamId);
      if (team.colourKey === input.colourKey) return;
      await write.tx
        .update(trainingTeams)
        .set({ colourKey: input.colourKey, updatedAt: context.now })
        .where(eq(trainingTeams.id, team.id));
      if (write.set.status === "published") {
        await recordChange(write, context, {
          kind: "recoloured",
          teamId: team.id,
        });
      }
    },
  );
}

export function setTeamLimit(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsSetTeamLimitInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.team.limit",
      reason: "Team player limit changed",
    },
    async ({ tx, set }) => {
      const team = await teamInSet(tx, set.id, input.teamId);
      if (
        input.playerLimit !== null &&
        (await playerCount(tx, team.id)) > input.playerLimit
      ) {
        conflict(`${team.name} already has more players than that.`);
      }
      await tx
        .update(trainingTeams)
        .set({ playerLimit: input.playerLimit, updatedAt: context.now })
        .where(eq(trainingTeams.id, team.id));
    },
  );
}

/** The team a family is offered when they decline over cost or travel. */
export function setStepDownTeam(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsSetStepDownInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.team.step-down",
      reason: "Lower team to offer changed",
    },
    async ({ tx, set }) => {
      const team = await teamInSet(tx, set.id, input.teamId);
      if (input.stepDownTeamId) {
        const [lower] = await tx
          .select({ id: trainingTeams.id })
          .from(trainingTeams)
          .where(
            and(
              eq(trainingTeams.id, input.stepDownTeamId),
              eq(trainingTeams.organizationId, context.organizationId),
              ne(trainingTeams.id, team.id),
            ),
          );
        if (!lower) badRequest("Choose another team of this club.");
      }
      await tx
        .update(trainingTeams)
        .set({ stepDownTeamId: input.stepDownTeamId, updatedAt: context.now })
        .where(eq(trainingTeams.id, team.id));
    },
  );
}

/**
 * Whether families are asked to accept, and until when. After publishing
 * the question stays as it was asked; a later time lets families who have
 * not answered do it.
 */
export function setInvitation(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsSetInvitationInputSchema>,
): Promise<DraftWrite> {
  const answerBy =
    input.asksToAccept && input.answerBy ? new Date(input.answerBy) : null;
  if (answerBy && answerBy <= context.now) {
    badRequest("Choose a time to answer by that is still to come.");
  }
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.invitation.set",
      reason: "How families answer changed",
    },
    async ({ tx, set }) => {
      if (
        set.status === "published" &&
        set.asksToAccept !== input.asksToAccept
      ) {
        conflict("These teams are published; only the answer-by time changes.");
      }
      await tx
        .update(trainingTeamSets)
        .set({ asksToAccept: input.asksToAccept, answerBy })
        .where(eq(trainingTeamSets.id, set.id));
    },
  );
}

/** Draft only: the team's players go back to the unplaced list. */
export function deleteTeam(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsTeamInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "refuse",
      action: "training-teams.team.delete",
      reason: "Team deleted",
    },
    async ({ tx, set }) => {
      const team = await teamInSet(tx, set.id, input.teamId);
      await tx.delete(trainingTeams).where(eq(trainingTeams.id, team.id));
    },
  );
}

// ------------------------------------------------------------------ coaches

async function quietTeamNotice(
  write: WriteStep,
  context: TrainingContext,
  changeId: string,
  teamId: string,
  kind: "moved" | "coach-changed",
  playerIds?: readonly string[],
) {
  const players =
    playerIds ??
    (
      await write.tx
        .select({ personId: trainingTeamPlayers.personId })
        .from(trainingTeamPlayers)
        .where(eq(trainingTeamPlayers.teamId, teamId))
    ).map((row) => row.personId);
  const count = await queueTeamNotices(write.tx, {
    organizationId: context.organizationId,
    setId: write.set.id,
    kind,
    playerIds: players,
    dedupeKey: () => `${kind}:${changeId}`,
    teamIdOf: () => teamId,
    changeId,
    now: context.now,
  });
  await setNoticeCount(write.tx, changeId, count);
}

/**
 * Sets a coach (club staff only). A new head coach makes the previous head
 * an assistant, so a team never has two.
 */
export function setCoach(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsSetCoachInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.coach.set",
      reason: "Team coach set",
    },
    async (write) => {
      const team = await teamInSet(write.tx, write.set.id, input.teamId);
      await assertClubStaff(context.organizationId, [input.personId], write.tx);
      const current = await write.tx
        .select()
        .from(trainingTeamCoaches)
        .where(eq(trainingTeamCoaches.teamId, team.id));
      const existing = current.find((row) => row.personId === input.personId);
      if (existing?.role === input.role) return;
      if (input.role === "head") {
        await write.tx
          .update(trainingTeamCoaches)
          .set({ role: "assistant" })
          .where(
            and(
              eq(trainingTeamCoaches.teamId, team.id),
              eq(trainingTeamCoaches.role, "head"),
            ),
          );
      }
      if (existing) {
        await write.tx
          .update(trainingTeamCoaches)
          .set({ role: input.role })
          .where(
            and(
              eq(trainingTeamCoaches.teamId, team.id),
              eq(trainingTeamCoaches.personId, input.personId),
            ),
          );
      } else {
        await write.tx.insert(trainingTeamCoaches).values({
          teamId: team.id,
          personId: input.personId,
          role: input.role,
          createdAt: context.now,
        });
      }
      if (write.set.status === "published") {
        await addProgramCoaches(
          write.tx,
          write.program.id,
          [input.personId],
          context.now,
        );
        const changeId = await recordChange(write, context, {
          kind: "coach-set",
          teamId: team.id,
          personId: input.personId,
          coachRole: input.role,
        });
        await quietTeamNotice(
          write,
          context,
          changeId,
          team.id,
          "coach-changed",
        );
      }
    },
  );
}

export function removeCoach(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsRemoveCoachInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.coach.remove",
      reason: "Team coach removed",
    },
    async (write) => {
      const team = await teamInSet(write.tx, write.set.id, input.teamId);
      const [existing] = await write.tx
        .select()
        .from(trainingTeamCoaches)
        .where(
          and(
            eq(trainingTeamCoaches.teamId, team.id),
            eq(trainingTeamCoaches.personId, input.personId),
          ),
        );
      if (!existing) notFound("This coach is not on the team.");
      if (write.set.status === "published" && existing.role === "head") {
        conflict(
          "A published team keeps a head coach: set the new head coach instead.",
        );
      }
      await write.tx
        .delete(trainingTeamCoaches)
        .where(
          and(
            eq(trainingTeamCoaches.teamId, team.id),
            eq(trainingTeamCoaches.personId, input.personId),
          ),
        );
      if (write.set.status === "published") {
        const changeId = await recordChange(write, context, {
          kind: "coach-removed",
          teamId: team.id,
          personId: input.personId,
          coachRole: existing.role,
        });
        await quietTeamNotice(
          write,
          context,
          changeId,
          team.id,
          "coach-changed",
        );
      }
    },
  );
}

/** Team coaches become program coaches (assistant) when they are not already. */
export async function addProgramCoaches(
  tx: Transaction,
  programId: string,
  personIds: readonly string[],
  now: Date,
) {
  const unique = [...new Set(personIds)];
  if (unique.length === 0) return;
  await tx
    .insert(trainingProgramCoaches)
    .values(
      unique.map((personId) => ({
        programId,
        personId,
        role: "assistant",
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing();
}

// ------------------------------------------------------------------ players

async function placementOf(tx: Transaction, setId: string, personId: string) {
  const [row] = await tx
    .select()
    .from(trainingTeamPlayers)
    .where(
      and(
        eq(trainingTeamPlayers.setId, setId),
        eq(trainingTeamPlayers.personId, personId),
      ),
    );
  return row;
}

/**
 * Draft: places a player. Published: adds the player to the team; they get
 * a result, a neutral notice and the reveal.
 */
export function placePlayer(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsPlacePlayerInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.player.place",
      reason: "Player placed on a team",
    },
    async (write) => {
      const { tx, set, program } = write;
      const team = await teamInSet(tx, set.id, input.teamId);
      await assertClubPeople(
        context.organizationId,
        program.id,
        [input.personId],
        tx,
      );
      const current = await placementOf(tx, set.id, input.personId);
      if (current) {
        conflict("This player is already on a team: move them instead.");
      }
      await assertRoom(tx, team);
      await tx.insert(trainingTeamPlayers).values({
        teamId: team.id,
        setId: set.id,
        personId: input.personId,
        addedByPersonId: context.actor.personId,
        createdAt: context.now,
        updatedAt: context.now,
      });
      if (set.status !== "published") return;
      const join = set.asksToAccept ? inviteParticipants : activateParticipants;
      await join(tx, program.id, [input.personId], context.now);
      // Placing someone again asks them afresh.
      const unanswered = {
        answer: set.asksToAccept ? "pending" : null,
        answeredAt: null,
        answeredByPersonId: null,
        declineReason: null,
        declineNote: null,
        steppedToTeamId: null,
      };
      const [result] = await tx
        .insert(trainingTeamResults)
        .values({
          setId: set.id,
          organizationId: context.organizationId,
          personId: input.personId,
          outcome: "made",
          teamId: team.id,
          visible: true,
          ...unanswered,
          notifiedAt: context.now,
          createdAt: context.now,
          updatedAt: context.now,
        })
        .onConflictDoUpdate({
          target: [trainingTeamResults.setId, trainingTeamResults.personId],
          set: {
            outcome: "made",
            teamId: team.id,
            visible: true,
            notifiedAt: context.now,
            openedAt: null,
            withdrawnAt: null,
            ...unanswered,
            updatedAt: context.now,
          },
        })
        .returning({ id: trainingTeamResults.id });
      const changeId = await recordChange(write, context, {
        kind: "added",
        teamId: team.id,
        personId: input.personId,
      });
      const count = await queueTeamNotices(tx, {
        organizationId: context.organizationId,
        setId: set.id,
        kind: "results",
        playerIds: [input.personId],
        dedupeKey: () => `results:${changeId}`,
        resultIdOf: new Map([[input.personId, result!.id]]),
        changeId,
        now: context.now,
      });
      await setNoticeCount(tx, changeId, count);
      write.deliver = true;
    },
  );
}

/** Moves a player; after publishing, a quiet notice and no second reveal. */
export function movePlayer(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsMovePlayerInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.player.move",
      reason: "Player moved between teams",
    },
    async (write) => {
      const { tx, set } = write;
      const current = await placementOf(tx, set.id, input.personId);
      if (!current) notFound("This player is not on a team.");
      if (current.teamId === input.toTeamId) return;
      const team = await teamInSet(tx, set.id, input.toTeamId);
      await assertRoom(tx, team);
      await tx
        .update(trainingTeamPlayers)
        .set({ teamId: team.id, updatedAt: context.now })
        .where(
          and(
            eq(trainingTeamPlayers.setId, set.id),
            eq(trainingTeamPlayers.personId, input.personId),
          ),
        );
      if (set.status !== "published") return;
      await tx
        .update(trainingTeamResults)
        .set({ teamId: team.id, updatedAt: context.now })
        .where(
          and(
            eq(trainingTeamResults.setId, set.id),
            eq(trainingTeamResults.personId, input.personId),
          ),
        );
      const changeId = await recordChange(write, context, {
        kind: "moved",
        teamId: team.id,
        fromTeamId: current.teamId,
        personId: input.personId,
      });
      await quietTeamNotice(write, context, changeId, team.id, "moved", [
        input.personId,
      ]);
    },
  );
}

/**
 * Draft: back to the unplaced list. Published: removes the player with a
 * staff-only note; their result is withdrawn and nobody is notified.
 */
export function unplacePlayer(
  context: TrainingContext,
  input: z.output<typeof trainingTeamsUnplacePlayerInputSchema>,
): Promise<DraftWrite> {
  return writeSet(
    context,
    input,
    {
      published: "allow",
      action: "training-teams.player.unplace",
      reason: "Player taken off a team",
    },
    async (write) => {
      const { tx, set, program } = write;
      const current = await placementOf(tx, set.id, input.personId);
      if (!current) notFound("This player is not on a team.");
      if (set.status === "published" && !input.note) {
        badRequest("Write a private note to remove a player after publishing.");
      }
      await tx
        .delete(trainingTeamPlayers)
        .where(
          and(
            eq(trainingTeamPlayers.setId, set.id),
            eq(trainingTeamPlayers.personId, input.personId),
          ),
        );
      if (set.status !== "published") return;
      await tx
        .update(trainingTeamResults)
        .set({ withdrawnAt: context.now, updatedAt: context.now })
        .where(
          and(
            eq(trainingTeamResults.setId, set.id),
            eq(trainingTeamResults.personId, input.personId),
          ),
        );
      await tx
        .update(trainingProgramParticipants)
        .set({ status: "removed", updatedAt: context.now })
        .where(
          and(
            eq(trainingProgramParticipants.programId, program.id),
            eq(trainingProgramParticipants.personId, input.personId),
          ),
        );
      await recordChange(write, context, {
        kind: "removed",
        fromTeamId: current.teamId,
        personId: input.personId,
        note: input.note!,
      });
    },
  );
}

// ------------------------------------------------------------------ changes

export async function listChanges(
  context: TrainingContext,
  programId: string,
): Promise<z.infer<typeof trainingTeamsChangesSchema>> {
  const program = await programForManager(context, programId);
  const set = await setOfProgram(program.id);
  if (!set) return { items: [] };
  const rows = await getDatabase()
    .select()
    .from(trainingTeamChanges)
    .where(eq(trainingTeamChanges.setId, set.id))
    .orderBy(desc(trainingTeamChanges.createdAt))
    .limit(CHANGE_LIST_LIMIT);
  const facts = await loadPersonFacts(
    rows.flatMap((row) => [row.personId, row.actorPersonId]),
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      kind: row.kind as z.infer<
        typeof trainingTeamsChangesSchema
      >["items"][number]["kind"],
      ...(row.teamId ? { teamId: row.teamId } : {}),
      ...(row.fromTeamId ? { fromTeamId: row.fromTeamId } : {}),
      ...(row.personId
        ? { person: staffPersonRef(facts.get(row.personId), row.personId) }
        : {}),
      ...(row.coachRole
        ? { coachRole: row.coachRole as "head" | "assistant" }
        : {}),
      ...(row.note ? { note: row.note } : {}),
      noticeCount: row.noticeCount,
      ...(row.actorPersonId
        ? {
            actor: staffPersonRef(
              facts.get(row.actorPersonId),
              row.actorPersonId,
            ),
          }
        : {}),
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
