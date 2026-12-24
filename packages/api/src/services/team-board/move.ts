/**
 * Moves a player to another team of the same division, or swaps two players
 * (docs/product/team-board.md). The rules are in `plan.ts`; this file reads
 * the two teams under a lock, refuses what cannot be moved now, and writes
 * the result in the same transaction. Nobody is told and no money moves.
 */
import {
  auditLog,
  brackets,
  divisions,
  eventTypes,
  getTransactionalDatabase,
  matches,
  orders,
  organizationInvitations,
  people,
  programs,
  registrations,
  sessions,
  teamEntries,
  teamMembers,
  teams,
  venues,
} from "@duna/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import { eventCaptainPaymentComplete } from "../../event-entry-payment";
import {
  type BoardTeam,
  type CaptainChange,
  type OwnRegistration,
  planMove,
  RosterMoveRefused,
  type TeamAfter,
} from "./plan";
import { TeamBoardError, type TeamBoardContext } from "./shared";
import { ownRegistration } from "../club-entries/entered-by-club";

export type TeamBoardTransaction = Parameters<
  Parameters<ReturnType<typeof getTransactionalDatabase>["transaction"]>[0]
>[0];

const ACTIVE = ["pending", "confirmed", "waitlisted", "checked-in"] as const;

/** The division, if this club runs it; the event must still be changeable. */
export async function boardDivision(
  transaction: Pick<TeamBoardTransaction, "select">,
  organizationId: string,
  divisionId: string,
) {
  const [row] = await transaction
    .select({
      division: divisions,
      session: sessions,
      organizationId: sql<
        string | null
      >`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
    })
    .from(divisions)
    .innerJoin(sessions, eq(divisions.sessionId, sessions.id))
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(eq(divisions.id, divisionId))
    .limit(1);
  if (!row || row.organizationId !== organizationId) {
    throw new TeamBoardError("NOT_FOUND", "This division was not found.");
  }
  if (
    row.session.status === "cancelled" ||
    row.session.status === "completed"
  ) {
    throw new TeamBoardError(
      "PRECONDITION_FAILED",
      row.session.status === "cancelled"
        ? "This event was cancelled, so its teams can't change."
        : "This event is over, so its teams can't change.",
    );
  }
  return row;
}

async function loadTeams(
  transaction: TeamBoardTransaction,
  divisionId: string,
  entryIds: readonly string[],
) {
  // Always in id order, so two moves between the same teams queue instead of
  // waiting on each other.
  await transaction
    .select({ id: teamEntries.id })
    .from(teamEntries)
    .where(inArray(teamEntries.id, [...entryIds]))
    .orderBy(teamEntries.id)
    .for("update");
  const rows = await transaction
    .select({
      entry: teamEntries,
      registration: registrations,
      orderStatus: orders.status,
      captainName: people.displayName,
    })
    .from(teamEntries)
    .innerJoin(registrations, eq(teamEntries.registrationId, registrations.id))
    .innerJoin(people, eq(teamEntries.payingPersonId, people.id))
    .leftJoin(orders, eq(registrations.orderId, orders.id))
    .where(
      and(
        inArray(teamEntries.id, [...entryIds]),
        eq(registrations.divisionId, divisionId),
      ),
    );
  return new Map(rows.map((row) => [row.entry.id, row]));
}

type LoadedTeam =
  Awaited<ReturnType<typeof loadTeams>> extends Map<string, infer Row>
    ? Row
    : never;

/** "Twin Palms", or the first two players the way HQ names a team. */
export function shownTeamName(input: {
  readonly teamName: string | null | undefined;
  readonly captainName: string;
  readonly roster: BoardTeam["roster"];
}): string {
  if (input.teamName) return input.teamName;
  const second = input.roster[0];
  return [
    input.captainName,
    ...(second
      ? [second.displayName ?? second.inviteTarget ?? "Invite pending"]
      : []),
  ].join(" / ");
}

function boardTeam(row: LoadedTeam): BoardTeam {
  const { entry, registration } = row;
  const name = shownTeamName({
    teamName: entry.teamName,
    captainName: row.captainName,
    roster: entry.roster,
  });
  const active =
    entry.status === "assembling" ||
    entry.status === "ready" ||
    entry.status === "confirmed"
      ? entry.status
      : undefined;
  if (registration.enteredByClub) {
    throw new TeamBoardError(
      "PRECONDITION_FAILED",
      `${name} was entered by its club, so the club changes its roster.`,
    );
  }
  if (
    !active ||
    entry.selectionStatus === "withdrawn" ||
    !(ACTIVE as readonly string[]).includes(registration.status)
  ) {
    throw new TeamBoardError(
      "PRECONDITION_FAILED",
      `${name} is no longer in this division.`,
    );
  }
  const captainPaid = eventCaptainPaymentComplete({
    eligibilityDecision: registration.eligibilityDecision,
    orderStatus: row.orderStatus,
    registrationStatus: registration.status,
  });
  if (registration.status === "pending" && !captainPaid) {
    throw new TeamBoardError(
      "PRECONDITION_FAILED",
      `${name} isn't registered yet: its captain hasn't finished paying.`,
    );
  }
  return {
    entryId: entry.id,
    name,
    paymentMode: entry.paymentMode === "team" ? "team" : "self",
    expectedTeamSize: entry.expectedTeamSize,
    status: active,
    registrationId: registration.id,
    registrationStatus: registration.status as BoardTeam["registrationStatus"],
    registrationOrderId: registration.orderId ?? undefined,
    captainId: entry.payingPersonId,
    captainName: row.captainName,
    captainPaid,
    roster: entry.roster,
    positions: entry.positions,
  };
}

/** Refuses once either team has played: results belong to who played them. */
async function requireNotPlaying(
  transaction: TeamBoardTransaction,
  divisionId: string,
  loaded: readonly LoadedTeam[],
) {
  const teamIds = loaded.flatMap((row) =>
    row.entry.teamId ? [row.entry.teamId] : [],
  );
  if (!teamIds.length) return;
  const rows = await transaction
    .select({
      teamAId: matches.teamAId,
      teamBId: matches.teamBId,
      status: matches.status,
      startedAt: matches.startedAt,
      completedAt: matches.completedAt,
      format: matches.format,
    })
    .from(matches)
    .where(eq(matches.divisionId, divisionId))
    .for("update");
  const begun = rows.filter(
    (match) =>
      match.startedAt ||
      match.completedAt ||
      !["scheduled", "cancelled"].includes(match.status),
  );
  const playing = (teamId: string) =>
    begun.some((match) => {
      const heat = (match.format as { participantTeamIds?: unknown } | null)
        ?.participantTeamIds;
      return (
        match.teamAId === teamId ||
        match.teamBId === teamId ||
        (Array.isArray(heat) && heat.includes(teamId))
      );
    });
  const started = loaded.find(
    (row) => row.entry.teamId && playing(row.entry.teamId),
  );
  if (started) {
    throw new TeamBoardError(
      "PRECONDITION_FAILED",
      `${boardTeam(started).name} has already started a match, so its players can't change here.`,
    );
  }
}

/** Refuses while money or an invitation for these players is in flight. */
async function requireSettled(
  transaction: TeamBoardTransaction,
  before: readonly BoardTeam[],
  after: readonly TeamAfter[],
  involved: ReadonlySet<string>,
) {
  const slots = before.flatMap((team) => [
    {
      personId: team.captainId,
      name: team.captainName,
      orderId: team.registrationOrderId,
      paid: team.captainPaid,
    },
    ...team.roster.map((slot) => ({
      personId: slot.personId,
      name: slot.displayName ?? "This player",
      orderId: slot.orderId,
      paid: Boolean(slot.paidAt),
    })),
  ]);
  const unsettled = slots.filter(
    (slot) =>
      slot.personId &&
      involved.has(slot.personId) &&
      slot.orderId &&
      !slot.paid,
  );
  if (unsettled.length) {
    const inFlight = await transaction
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          inArray(
            orders.id,
            unsettled.map((slot) => slot.orderId!),
          ),
          inArray(orders.status, ["pending", "paid"]),
        ),
      );
    const paying = unsettled.find((slot) =>
      inFlight.some((order) => order.id === slot.orderId),
    );
    if (paying) {
      throw new TeamBoardError(
        "CONFLICT",
        `${paying.name} is paying right now. Try again in a few minutes.`,
      );
    }
  }
  const invited = await transaction
    .select({ name: organizationInvitations.invitedName })
    .from(organizationInvitations)
    .where(
      and(
        inArray(
          organizationInvitations.teamEntryId,
          after.map((team) => team.entryId),
        ),
        inArray(organizationInvitations.provisionalPersonId, [...involved]),
        eq(organizationInvitations.status, "pending"),
      ),
    )
    .limit(1);
  if (invited[0]) {
    throw new TeamBoardError(
      "CONFLICT",
      `${invited[0].name} hasn't accepted their invitation yet. They can change teams once they have.`,
    );
  }
}

async function writeCaptain(
  transaction: TeamBoardTransaction,
  change: CaptainChange,
  teamStatus: BoardTeam["registrationStatus"],
  now: Date,
) {
  const [row] = await transaction
    .select({ decision: registrations.eligibilityDecision })
    .from(registrations)
    .where(eq(registrations.id, change.registrationId))
    .limit(1);
  const { paymentTreatment, ...decision } = row?.decision ?? {};
  const treatment =
    change.payment === undefined
      ? paymentTreatment
      : change.payment === "order"
        ? undefined
        : change.payment;
  await transaction
    .update(registrations)
    .set({
      ...(change.rewritePersonId
        ? { personId: change.rewritePersonId, orderId: change.orderId ?? null }
        : change.orderId
          ? { orderId: change.orderId }
          : {}),
      // A teammate's own registration takes the team's place in the division.
      ...(teamStatus === "pending" ? {} : { status: teamStatus }),
      eligibilityDecision: {
        ...decision,
        ...(treatment === undefined ? {} : { paymentTreatment: treatment }),
      },
      updatedAt: now,
    })
    .where(eq(registrations.id, change.registrationId));
}

async function writeTeam(
  transaction: TeamBoardTransaction,
  row: LoadedTeam,
  before: BoardTeam,
  after: TeamAfter,
  now: Date,
): Promise<string> {
  for (const change of after.captainChanges) {
    await writeCaptain(transaction, change, before.registrationStatus, now);
  }
  const becameReady = after.status !== before.status;
  // The organizer left it short on purpose: giving places again must not
  // take away the one it has.
  const keepPlace =
    !after.fullyPaid &&
    !row.entry.selectionLocked &&
    row.registration.status !== "pending";
  await transaction
    .update(teamEntries)
    .set({
      registrationId: after.registrationId,
      payingPersonId: after.captainId,
      partnerPersonId:
        after.roster.find((slot) => slot.personId)?.personId ?? null,
      roster: after.roster,
      positions: after.positions,
      status: after.status,
      ...(becameReady ? { claimedAt: now, rosterLockedAt: now } : {}),
      ...(keepPlace
        ? {
            selectionLocked: true,
            selectionReason: "Kept its place when the organizer moved players",
          }
        : {}),
      updatedAt: now,
    })
    .where(eq(teamEntries.id, after.entryId));
  const name = shownTeamName({
    teamName: row.entry.teamName,
    captainName: after.captainName,
    roster: after.roster,
  });
  const teamId = row.entry.teamId;
  if (!teamId) return name;
  await transaction
    .update(teams)
    .set({ name, updatedAt: now })
    .where(eq(teams.id, teamId));
  await transaction.delete(teamMembers).where(eq(teamMembers.teamId, teamId));
  await transaction
    .insert(teamMembers)
    .values([
      { teamId, personId: after.captainId, role: "captain" },
      ...after.roster.flatMap((slot) =>
        slot.personId
          ? [{ teamId, personId: slot.personId, role: "player" }]
          : [],
      ),
    ]);
  return name;
}

/** The draw keeps its own copy of each team's name; Duna Live reads it. */
export async function renameInDraw(
  transaction: TeamBoardTransaction,
  divisionId: string,
  names: ReadonlyMap<string, string>,
) {
  if (!names.size) return;
  const [bracket] = await transaction
    .select({ id: brackets.id, structure: brackets.structure })
    .from(brackets)
    .where(eq(brackets.divisionId, divisionId))
    .orderBy(desc(brackets.version))
    .limit(1)
    .for("update");
  const listed = bracket?.structure.teams;
  if (!bracket || !Array.isArray(listed)) return;
  let changed = false;
  const next = (listed as readonly Record<string, unknown>[]).map((team) => {
    const name = typeof team.id === "string" ? names.get(team.id) : undefined;
    if (!name || team.name === name) return team;
    changed = true;
    return { ...team, name };
  });
  if (!changed) return;
  await transaction
    .update(brackets)
    .set({ structure: { ...bracket.structure, teams: next } })
    .where(eq(brackets.id, bracket.id));
}

export interface MoveTeamPlayerInput {
  readonly divisionId: string;
  readonly personId: string;
  readonly fromTeamEntryId: string;
  readonly toTeamEntryId: string;
  readonly swapWithPersonId?: string;
  /** Who captains each team afterwards; an undo sends the captains before. */
  readonly fromCaptainId?: string;
  readonly toCaptainId?: string;
  readonly reason?: string;
}

export interface MoveTeamPlayerResult {
  readonly divisionId: string;
  readonly teams: readonly {
    readonly teamEntryId: string;
    readonly name: string;
    readonly captainId: string;
    readonly captainName: string;
    readonly captainChanged: boolean;
    readonly players: number;
  }[];
}

export async function moveTeamPlayer(
  context: TeamBoardContext,
  input: MoveTeamPlayerInput,
): Promise<MoveTeamPlayerResult> {
  const { now } = context;
  return getTransactionalDatabase().transaction(async (transaction) => {
    const { division, session } = await boardDivision(
      transaction,
      context.organizationId,
      input.divisionId,
    );
    const loaded = await loadTeams(transaction, input.divisionId, [
      input.fromTeamEntryId,
      input.toTeamEntryId,
    ]);
    const fromRow = loaded.get(input.fromTeamEntryId);
    const toRow = loaded.get(input.toTeamEntryId);
    if (!fromRow || !toRow) {
      throw new TeamBoardError("NOT_FOUND", "That team was not found.");
    }
    const from = boardTeam(fromRow);
    const to = boardTeam(toRow);
    await requireNotPlaying(transaction, input.divisionId, [fromRow, toRow]);

    const personIds = [
      ...new Set(
        [from, to].flatMap((team) => [
          team.captainId,
          ...team.roster.flatMap((slot) =>
            slot.personId ? [slot.personId] : [],
          ),
        ]),
      ),
    ];
    const own = await transaction
      .select({
        id: registrations.id,
        personId: registrations.personId,
        divisionId: registrations.divisionId,
        status: registrations.status,
        entryId: teamEntries.id,
      })
      .from(registrations)
      .leftJoin(teamEntries, eq(teamEntries.registrationId, registrations.id))
      .where(
        and(
          eq(registrations.sessionId, session.id),
          ownRegistration(),
          inArray(registrations.personId, personIds),
        ),
      );
    const held = new Map<string, OwnRegistration>(
      own.map((row) => [
        row.personId,
        {
          id: row.id,
          usable:
            row.divisionId === input.divisionId &&
            !row.entryId &&
            ["confirmed", "waitlisted", "checked-in"].includes(row.status),
        },
      ]),
    );

    let after: { readonly from: TeamAfter; readonly to: TeamAfter };
    try {
      after = planMove({
        from,
        to,
        request: input,
        registrations: held,
        free: division.entryFeeMinor === 0,
        now,
      });
    } catch (error) {
      if (error instanceof RosterMoveRefused) {
        throw new TeamBoardError(
          error.refusal === "MOVED_MEANWHILE"
            ? "CONFLICT"
            : "PRECONDITION_FAILED",
          error.message,
        );
      }
      throw error;
    }

    const involved = new Set([
      input.personId,
      ...(input.swapWithPersonId ? [input.swapWithPersonId] : []),
    ]);
    for (const [before, next] of [
      [from, after.from],
      [to, after.to],
    ] as const) {
      if (before.captainId === next.captainId) continue;
      involved.add(before.captainId);
      involved.add(next.captainId);
    }
    await requireSettled(
      transaction,
      [from, to],
      [after.from, after.to],
      involved,
    );

    // Two entries can trade registrations' people; the unique (event, person)
    // and (order) indexes hold after each statement because a person only
    // ever gains a registration they do not already have.
    const names = new Map<string, string>();
    const result: MoveTeamPlayerResult["teams"][number][] = [];
    for (const [row, before, next] of [
      [fromRow, from, after.from],
      [toRow, to, after.to],
    ] as const) {
      const name = await writeTeam(transaction, row, before, next, now);
      if (row.entry.teamId) names.set(row.entry.teamId, name);
      result.push({
        teamEntryId: next.entryId,
        name,
        captainId: next.captainId,
        captainName: next.captainName,
        captainChanged: before.captainId !== next.captainId,
        players: 1 + next.roster.length,
      });
    }
    await renameInDraw(transaction, input.divisionId, names);
    await transaction.insert(auditLog).values({
      organizationId: context.organizationId,
      actorPersonId: context.actor.personId,
      actorType: "person",
      action: input.swapWithPersonId
        ? "tournament.team_players_swapped"
        : "tournament.team_player_moved",
      entityType: "team-entry",
      entityId: input.toTeamEntryId,
      beforeHash: stableHash({ from: from.roster, to: to.roster }),
      afterHash: stableHash({
        personId: input.personId,
        swapWithPersonId: input.swapWithPersonId,
        fromTeamEntryId: input.fromTeamEntryId,
        toTeamEntryId: input.toTeamEntryId,
        captains: result.map((team) => team.captainId),
      }),
      reason: input.reason ?? "Moved on the team board.",
      traceId: context.requestId,
      ipAddress: context.ipAddress,
      createdAt: now,
    });
    return { divisionId: input.divisionId, teams: result };
  });
}
