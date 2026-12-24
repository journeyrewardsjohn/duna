/**
 * A program's published teams are the club's teams too
 * (docs/product/club-teams.md).
 *
 * The program's list decides who is on them: a player placed there joins the
 * club's team, one who leaves the list leaves it, and one still asked to
 * accept waits. Whatever staff add to the club's team by hand (a guest, a
 * number, a position) stays theirs, and somebody staff took off is not put
 * back.
 */
import { teamFacts } from "@duna/core/club-roster";
import { isAdultTeam } from "@duna/core/club-roster-draft";
import {
  clubTeamMembers,
  clubTeams,
  getDatabase,
  getTransactionalDatabase,
  trainingPrograms,
  trainingTeamCoaches,
  trainingTeamPlayers,
  trainingTeamResults,
  trainingTeams,
  trainingTeamSets,
} from "@duna/db";
import { report } from "@duna/observability";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { clubToday, type Transaction } from "./access";

type TeamRow = typeof clubTeams.$inferSelect;
type Role = "player" | "head-coach" | "assistant-coach";

async function teamFor(
  tx: Transaction,
  source: typeof trainingTeams.$inferSelect,
  program: typeof trainingPrograms.$inferSelect,
  by: { readonly now: Date; readonly actorPersonId: string | null },
): Promise<TeamRow> {
  const [linked] = await tx
    .select()
    .from(clubTeams)
    .where(eq(clubTeams.trainingTeamId, source.id))
    .limit(1)
    .for("update");
  if (linked) return linked;
  const named = await tx
    .select()
    .from(clubTeams)
    .where(
      and(
        eq(clubTeams.organizationId, source.organizationId),
        eq(clubTeams.status, "active"),
        sql`lower(${clubTeams.name}) IN (lower(${source.name}), lower(${`${source.name} (${program.title})`.slice(0, 80)}))`,
      ),
    )
    .for("update");
  const free = named.find(
    (team) =>
      team.trainingTeamId === null &&
      team.name.toLowerCase() === source.name.toLowerCase(),
  );
  if (free) {
    const [updated] = await tx
      .update(clubTeams)
      .set({
        trainingTeamId: source.id,
        programId: program.id,
        updatedAt: by.now,
      })
      .where(eq(clubTeams.id, free.id))
      .returning();
    return updated!;
  }
  const taken = new Set(named.map((team) => team.name.toLowerCase()));
  const withProgram = `${source.name} (${program.title})`.slice(0, 80);
  const name = !taken.has(source.name.toLowerCase())
    ? source.name
    : !taken.has(withProgram.toLowerCase())
      ? withProgram
      : `${source.name.slice(0, 70)} ${source.id.slice(0, 6)}`;
  const facts = teamFacts(source.name);
  const [created] = await tx
    .insert(clubTeams)
    .values({
      organizationId: source.organizationId,
      name,
      kind: isAdultTeam(facts) ? "adult" : "junior",
      discipline: "indoor",
      gender: facts.gender ?? null,
      ageLimit: facts.ageLimit ?? null,
      colourKey: source.colourKey,
      programId: program.id,
      trainingTeamId: source.id,
      createdByPersonId: by.actorPersonId,
      createdAt: by.now,
      updatedAt: by.now,
    })
    .returning();
  return created!;
}

export async function syncProgramTeams(
  tx: Transaction,
  setId: string,
  by: { readonly now: Date; readonly actorPersonId: string | null },
): Promise<void> {
  const [row] = await tx
    .select({ set: trainingTeamSets, program: trainingPrograms })
    .from(trainingTeamSets)
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .where(eq(trainingTeamSets.id, setId))
    .limit(1);
  if (row?.set.status !== "published") return;
  const sources = await tx
    .select()
    .from(trainingTeams)
    .where(
      and(eq(trainingTeams.setId, setId), eq(trainingTeams.status, "active")),
    );
  if (sources.length === 0) return;
  const sourceIds = sources.map((source) => source.id);
  const day = await clubToday(row.set.organizationId, by.now, tx);
  const [players, coaches] = [
    await tx
      .select({
        teamId: trainingTeamPlayers.teamId,
        personId: trainingTeamPlayers.personId,
        answer: trainingTeamResults.answer,
      })
      .from(trainingTeamPlayers)
      .leftJoin(
        trainingTeamResults,
        and(
          eq(trainingTeamResults.setId, trainingTeamPlayers.setId),
          eq(trainingTeamResults.personId, trainingTeamPlayers.personId),
        ),
      )
      .where(eq(trainingTeamPlayers.setId, setId)),
    await tx
      .select()
      .from(trainingTeamCoaches)
      .where(inArray(trainingTeamCoaches.teamId, sourceIds)),
  ];
  const wanted = [
    ...players
      .filter(
        (player) => player.answer === null || player.answer === "accepted",
      )
      .map((player) => ({ ...player, role: "player" as Role })),
    ...coaches.map((coach) => ({
      teamId: coach.teamId,
      personId: coach.personId,
      role: (coach.role === "head" ? "head-coach" : "assistant-coach") as Role,
    })),
  ];
  for (const source of sources) {
    const team = await teamFor(tx, source, row.program, by);
    if (team.status !== "active") continue;
    const spells = await tx
      .select()
      .from(clubTeamMembers)
      .where(eq(clubTeamMembers.teamId, team.id))
      .for("update");
    const on = spells.filter((spell) => !spell.endedOn || spell.endedOn > day);
    const own = wanted.filter((person) => person.teamId === source.id);
    for (const spell of on) {
      if (
        spell.source !== "program" ||
        own.some(
          (person) =>
            person.personId === spell.personId && person.role === spell.role,
        )
      ) {
        continue;
      }
      await tx
        .update(clubTeamMembers)
        .set({
          endedOn: day < spell.startedOn ? spell.startedOn : day,
          endReason: "moved-team",
          updatedAt: by.now,
        })
        .where(eq(clubTeamMembers.id, spell.id));
    }
    const joining = own.filter(
      (person) =>
        !spells.some(
          (spell) =>
            spell.personId === person.personId &&
            spell.role === person.role &&
            (!spell.endedOn ||
              spell.endedOn > day ||
              // Staff ended it: their word stands.
              spell.endReason !== "moved-team"),
        ),
    );
    if (joining.length > 0) {
      await tx.insert(clubTeamMembers).values(
        joining.map((person) => ({
          organizationId: team.organizationId,
          teamId: team.id,
          personId: person.personId,
          role: person.role,
          startedOn: day,
          source: "program" as const,
          addedByPersonId: by.actorPersonId,
          createdAt: by.now,
          updatedAt: by.now,
        })),
      );
    }
  }
}

/** Teams published before club teams existed, a few on every run. */
export async function syncMissingProgramTeams(
  now: Date,
  limit: number,
): Promise<void> {
  const sets = await getDatabase()
    .selectDistinct({ id: trainingTeamSets.id })
    .from(trainingTeamSets)
    .innerJoin(trainingTeams, eq(trainingTeams.setId, trainingTeamSets.id))
    .leftJoin(clubTeams, eq(clubTeams.trainingTeamId, trainingTeams.id))
    .where(
      and(
        eq(trainingTeamSets.status, "published"),
        eq(trainingTeams.status, "active"),
        isNull(clubTeams.id),
      ),
    )
    .limit(limit);
  for (const { id } of sets) {
    try {
      await getTransactionalDatabase().transaction(async (tx) => {
        // The list's own lock: nobody changes it while it is copied.
        await tx
          .select({ id: trainingTeamSets.id })
          .from(trainingTeamSets)
          .where(eq(trainingTeamSets.id, id))
          .for("update");
        await syncProgramTeams(tx, id, { now, actorPersonId: null });
      });
    } catch (error) {
      report(error, {
        event: "club-teams.program-sync-failed",
        fields: { setId: id },
      });
    }
  }
}
