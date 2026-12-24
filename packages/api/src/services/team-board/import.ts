/**
 * Teams from a pasted list (docs/product/team-board.md). The preview only
 * looks names up; the import writes every team and its new players in one
 * transaction, or nothing. A name is never proof of who someone is: an exact
 * match inside the club is offered, a public Duna profile outside it has to
 * be chosen by the organizer, and nobody is invited or told.
 */
import { comparableName } from "@duna/core/team-list";
import {
  auditLog,
  divisions,
  getDatabase,
  getTransactionalDatabase,
  organizationMemberships,
  organizationParticipants,
  people,
  registrations,
  teamEntries,
  teamMembers,
  teams,
} from "@duna/db";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type {
  TeamListImportInput,
  TeamListImportResult,
  TeamListMatch,
  TeamListPreview,
} from "../../contracts/team-board";
import {
  boardDivision,
  shownTeamName,
  type TeamBoardTransaction,
} from "./move";
import { rosterLimit } from "./plan";
import { TeamBoardError, type TeamBoardContext } from "./shared";
import {
  ownRegistration,
  rosterPending,
} from "../club-entries/entered-by-club";

const ACTIVE = ["pending", "confirmed", "waitlisted", "checked-in"] as const;

type Reader = Pick<TeamBoardTransaction, "select">;

/** Everyone holding a place in the event: captains and teammates. */
async function enteredPeople(
  database: Reader,
  sessionId: string,
): Promise<ReadonlySet<string>> {
  const rows = await database
    .select({
      // Who plays, not who paid: a club's director holds no place.
      personId: sql<string | null>`case
        when ${rosterPending()} then null
        when ${registrations.enteredByClub} then ${teamEntries.payingPersonId}
        else ${registrations.personId} end`,
      roster: teamEntries.roster,
    })
    .from(registrations)
    .leftJoin(teamEntries, eq(teamEntries.registrationId, registrations.id))
    .where(
      and(
        eq(registrations.sessionId, sessionId),
        inArray(registrations.status, [...ACTIVE]),
      ),
    );
  return new Set(
    rows.flatMap((row) => [
      ...(row.personId ? [row.personId] : []),
      ...(row.roster ?? []).flatMap((slot) =>
        slot.personId ? [slot.personId] : [],
      ),
    ]),
  );
}

export async function divisionTeams(database: Reader, divisionId: string) {
  const rows = await database
    .select({
      id: teamEntries.id,
      seed: teamEntries.seed,
      teamName: teamEntries.teamName,
      roster: teamEntries.roster,
      captainName: people.displayName,
      selectionStatus: teamEntries.selectionStatus,
      registrationStatus: registrations.status,
    })
    .from(teamEntries)
    .innerJoin(registrations, eq(teamEntries.registrationId, registrations.id))
    .innerJoin(people, eq(teamEntries.payingPersonId, people.id))
    .where(
      and(
        eq(registrations.divisionId, divisionId),
        inArray(registrations.status, [...ACTIVE]),
      ),
    );
  return {
    seeds: new Set(rows.flatMap((row) => (row.seed ? [row.seed] : []))),
    names: rows.map((row) => shownTeamName(row)),
    named: rows.map((row) => ({ id: row.id, name: shownTeamName(row) })),
    placed: rows.filter(
      (row) =>
        row.selectionStatus === "confirmed" ||
        (row.selectionStatus === "pending" &&
          ["confirmed", "checked-in"].includes(row.registrationStatus)),
    ).length,
  };
}

const fieldLimit = (division: typeof divisions.$inferSelect) =>
  division.maximumTeams ?? Math.floor(division.capacity / division.teamSize);

const inClub = (organizationId: string) =>
  or(
    sql`EXISTS (SELECT 1 FROM ${organizationParticipants}
      WHERE ${organizationParticipants.personId} = ${people.id}
        AND ${organizationParticipants.organizationId} = ${organizationId}
        AND ${organizationParticipants.status} = 'active')`,
    sql`EXISTS (SELECT 1 FROM ${organizationMemberships}
      WHERE ${organizationMemberships.personId} = ${people.id}
        AND ${organizationMemberships.organizationId} = ${organizationId}
        AND ${organizationMemberships.active})`,
  )!;

/** The rule HQ's player search already follows (`searchEventPlayers`). */
const publicProfile = and(
  eq(people.profileClaimStatus, "claimed"),
  eq(people.profileVisibility, "public"),
  eq(people.isMinor, false),
)!;

export async function previewTeamList(
  context: TeamBoardContext,
  input: { readonly divisionId: string; readonly names: readonly string[] },
): Promise<TeamListPreview> {
  const database = getDatabase();
  const { division, session } = await boardDivision(
    getTransactionalDatabase(),
    context.organizationId,
    input.divisionId,
  );
  const wanted = new Map(
    input.names.map((name) => [comparableName(name), name] as const),
  );
  const fields = {
    personId: people.id,
    displayName: people.displayName,
    handle: people.handle,
    avatarUrl: people.avatarUrl,
  };
  const [club, duna, entered, current] = await Promise.all([
    database
      .select(fields)
      .from(people)
      .where(and(eq(people.status, "active"), inClub(context.organizationId))),
    database
      .select(fields)
      .from(people)
      .where(
        and(
          eq(people.status, "active"),
          publicProfile,
          inArray(sql`lower(${people.displayName})`, [
            ...new Set(input.names.map((name) => name.toLowerCase())),
          ]),
        ),
      )
      .limit(500),
    enteredPeople(database, session.id),
    divisionTeams(database, input.divisionId),
  ]);
  const found = new Map<string, TeamListMatch[]>();
  const seen = new Set<string>();
  for (const [rows, connection] of [
    [club, "club"],
    [duna, "duna"],
  ] as const) {
    for (const row of rows) {
      const key = comparableName(row.displayName);
      if (!wanted.has(key) || seen.has(row.personId)) continue;
      seen.add(row.personId);
      const matches = found.get(key) ?? [];
      matches.push({
        personId: row.personId,
        displayName: row.displayName,
        handle: row.handle,
        avatarUrl: row.avatarUrl ?? undefined,
        connection,
        entered: entered.has(row.personId),
      });
      found.set(key, matches);
    }
  }
  return {
    room: Math.max(0, fieldLimit(division) - current.placed),
    teamNames: current.names,
    matches: [...found].map(([key, matches]) => ({
      name: wanted.get(key)!,
      people: matches.slice(0, 5),
    })),
  };
}

const refuse = (message: string): never => {
  throw new TeamBoardError("PRECONDITION_FAILED", message);
};

function givenAndFamily(name: string) {
  const [given, ...family] = name.split(" ");
  return { givenName: given, familyName: family.join(" ") || undefined };
}

export async function importTeamList(
  context: TeamBoardContext,
  input: Omit<TeamListImportInput, "confirmed" | "idempotencyKey">,
): Promise<TeamListImportResult> {
  const { now, organizationId } = context;
  return getTransactionalDatabase().transaction(async (transaction) => {
    // One import at a time: the room, seeds and names below stay true.
    await transaction
      .select({ id: divisions.id })
      .from(divisions)
      .where(eq(divisions.id, input.divisionId))
      .for("update");
    const { division, session } = await boardDivision(
      transaction,
      organizationId,
      input.divisionId,
    );
    if (session.status === "live") {
      refuse("This event is live, so teams can't be added from a list.");
    }
    const current = await divisionTeams(transaction, input.divisionId);
    const room = Math.max(0, fieldLimit(division) - current.placed);
    if (input.teams.length > room) {
      refuse(
        room === 0
          ? "This division is full. Make the field bigger first."
          : `This division has room for ${room} more ${room === 1 ? "team" : "teams"}, and the list has ${input.teams.length}. Make the field bigger first.`,
      );
    }
    const limit = rosterLimit(division.teamSize);
    const names = new Set(current.names.map(comparableName));
    for (const team of input.teams) {
      if (team.players.length > limit) {
        refuse(`${team.name} has more than ${limit} players.`);
      }
      const key = comparableName(team.name);
      if (names.has(key)) {
        refuse(`There is already a team called ${team.name} here.`);
      }
      names.add(key);
    }

    const players = input.teams.flatMap((team) => team.players);
    const chosen = players.flatMap((player) =>
      player.personId ? [player.personId] : [],
    );
    if (new Set(chosen).size !== chosen.length) {
      refuse("The same person is on two teams. Leave them on one.");
    }
    const newNames = new Map<string, number>();
    for (const player of players) {
      if (player.personId || player.separate) continue;
      const key = comparableName(player.name);
      newNames.set(key, (newNames.get(key) ?? 0) + 1);
      if (newNames.get(key)! > 1) {
        refuse(
          `${player.name} is on two teams. Say if they are two people, or leave one out.`,
        );
      }
    }
    const known = chosen.length
      ? await transaction
          .select({ id: people.id, displayName: people.displayName })
          .from(people)
          .where(
            and(
              inArray(people.id, chosen),
              eq(people.status, "active"),
              or(inClub(organizationId), publicProfile),
            ),
          )
      : [];
    if (known.length !== chosen.length) {
      refuse("One of the chosen players can't be added. Check the list again.");
    }
    const entered = await enteredPeople(transaction, session.id);
    const already = known.find((person) => entered.has(person.id));
    if (already) refuse(`${already.displayName} is already in this event.`);
    // A cancelled registration still holds the (event, person) place.
    const registered = new Set(
      chosen.length
        ? (
            await transaction
              .select({ personId: registrations.personId })
              .from(registrations)
              .where(
                and(
                  eq(registrations.sessionId, session.id),
                  ownRegistration(),
                  inArray(registrations.personId, chosen),
                ),
              )
          ).map((row) => row.personId)
        : [],
    );

    const nameById = new Map(
      known.map((person) => [person.id, person.displayName]),
    );
    const newPeople: (typeof people.$inferInsert & { id: string })[] = [];
    let nextSeed = 1;
    const seeds = new Set(current.seeds);
    const built = input.teams.map((team) => {
      const roster = team.players.map((player) => {
        if (player.personId) {
          return {
            personId: player.personId,
            displayName: nameById.get(player.personId)!,
            position: player.position,
          };
        }
        const personId = crypto.randomUUID();
        newPeople.push({
          id: personId,
          displayName: player.name,
          ...givenAndFamily(player.name),
          handle: `club-${personId.replaceAll("-", "").slice(0, 16)}`,
          profileClaimStatus: "unclaimed",
          profileVisibility: "private",
          isMinor: false,
          ageBand: "unknown",
          createdAt: now,
          updatedAt: now,
        });
        return {
          personId,
          displayName: player.name,
          position: player.position,
        };
      });
      const captain = roster.find((player) => !registered.has(player.personId));
      if (!captain) {
        return refuse(
          `Everyone on ${team.name} was in this event before. Add this team with Add a team.`,
        );
      }
      while (seeds.has(nextSeed)) nextSeed += 1;
      seeds.add(nextSeed);
      return {
        name: team.name,
        captain,
        others: roster.filter((player) => player !== captain),
        roster,
        seed: nextSeed,
        teamId: crypto.randomUUID(),
        entryId: crypto.randomUUID(),
        registrationId: crypto.randomUUID(),
      };
    });

    if (newPeople.length) {
      await transaction.insert(people).values(newPeople);
      await transaction.insert(organizationParticipants).values(
        newPeople.map((person) => ({
          organizationId,
          personId: person.id,
          relationship: "player",
          status: "active",
          addedByPersonId: context.actor.personId,
          joinedAt: now,
        })),
      );
    }
    await transaction.insert(teams).values(
      built.map((team) => ({
        id: team.teamId,
        divisionId: input.divisionId,
        name: team.name,
        seed: team.seed,
        status: "active",
        updatedAt: now,
      })),
    );
    await transaction.insert(teamMembers).values(
      built.flatMap((team) =>
        team.roster.map((player) => ({
          teamId: team.teamId,
          personId: player.personId,
          role: player === team.captain ? "captain" : "player",
        })),
      ),
    );
    await transaction.insert(registrations).values(
      built.map((team) => ({
        id: team.registrationId,
        sessionId: session.id,
        divisionId: input.divisionId,
        personId: team.captain.personId,
        status: "confirmed" as const,
        eligibilityDecision: {
          source: "operator-team-list",
          status: "approved",
          // Nothing is due through Duna: paid to the club, or no charge.
          paymentTreatment: "complimentary",
          payment: input.payment,
          recordedAt: now.toISOString(),
        },
        overriddenByPersonId: context.actor.personId,
        overrideReason: "Added from a team list.",
        updatedAt: now,
      })),
    );
    await transaction.insert(teamEntries).values(
      built.map((team) => ({
        id: team.entryId,
        registrationId: team.registrationId,
        teamId: team.teamId,
        payingPersonId: team.captain.personId,
        partnerPersonId: team.others[0]?.personId,
        expectedTeamSize: division.teamSize,
        paymentMode: "team",
        roster: team.others.map((player) => ({
          personId: player.personId,
          displayName: player.displayName,
          status: "claimed" as const,
          paidAt: now.toISOString(),
        })),
        teamName: team.name,
        positions: Object.fromEntries(
          team.roster.flatMap((player) =>
            player.position ? [[player.personId, player.position]] : [],
          ),
        ),
        status: "confirmed",
        claimToken: `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll(
          "-",
          "",
        ),
        claimExpiresAt: new Date(session.startsAt.getTime() + 24 * 3_600_000),
        rosterLockedAt: now,
        seed: team.seed,
        selectionStatus: "confirmed",
        selectionLocked: true,
        selectionReason: "Added from a team list",
        selectedAt: now,
        updatedAt: now,
      })),
    );
    // New teams change the order: seeds are finalized again before a draw.
    const settings = { ...(division.settings as Record<string, unknown>) };
    delete settings.seedingFinalizedAt;
    delete settings.seedingFinalizedByPersonId;
    await transaction
      .update(divisions)
      .set({ settings, updatedAt: now })
      .where(eq(divisions.id, input.divisionId));
    await transaction.insert(auditLog).values({
      organizationId,
      actorPersonId: context.actor.personId,
      actorType: "person",
      action: "tournament.teams_imported",
      entityType: "division",
      entityId: input.divisionId,
      afterHash: stableHash({
        teams: built.map((team) => ({
          entryId: team.entryId,
          players: team.roster.map((player) => player.personId),
        })),
        payment: input.payment,
      }),
      reason: `Added ${built.length} teams from a list (${input.payment === "free" ? "no charge" : "paid outside Duna"}).`,
      traceId: context.requestId,
      ipAddress: context.ipAddress,
      createdAt: now,
    });
    return {
      divisionId: input.divisionId,
      teams: built.length,
      newPlayers: newPeople.length,
      existingPlayers: chosen.length,
    };
  });
}
