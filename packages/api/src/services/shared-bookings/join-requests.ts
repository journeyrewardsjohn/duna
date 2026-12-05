/**
 * Requests to join a match from outside its Sand Rating range
 * (docs/product/shared-bookings.md, section B).
 *
 * - A person outside the range asks, with one optional short note.
 * - The owner alone decides, or any two confirmed players other than the
 *   requester who agree. The first decision reached wins (the request row
 *   is moved by one conditional update).
 * - One request per person per match, for ever: a declined person cannot
 *   ask again. A request nobody decided expires at the start or when the
 *   match fills.
 * - Everyone who may decide is told (in the app, by push, and as an item in
 *   the match's thread in Messages); the requester is told the outcome.
 * - A junior asks through their own account or a verified guardian
 *   (`assertSubjectAuthority`) and is shown by first name and last initial.
 */
import {
  auditLog,
  getDatabase,
  matchJoinRequestVotes,
  matchJoinRequests,
  people,
  pickupParticipants,
  pickupSessions,
  ratings,
} from "@duna/db";
import {
  JOIN_REQUEST_NOTE_MAX,
  JOIN_REQUEST_PLAYER_VOTES_NEEDED,
  joinRequestOutcome,
  juniorDisplayName,
  mayVoteOnJoinRequest,
  outsideRatingRange,
  type JoinRequestVote,
} from "@duna/core";
import { log } from "@duna/observability";
import { and, asc, eq, inArray, lte, or } from "drizzle-orm";
import { assertSubjectAuthority } from "../../commerce";
import type { ApiActor } from "../../context";
import { SharedBookingError } from "./errors";
import { queueSharedNotices } from "./notices";

type Pickup = typeof pickupSessions.$inferSelect;
type JoinRequest = typeof matchJoinRequests.$inferSelect;

async function matchState(pickup: Pickup, now: Date) {
  const rows = await getDatabase()
    .select({
      personId: pickupParticipants.personId,
      status: pickupParticipants.status,
      holdExpiresAt: pickupParticipants.holdExpiresAt,
    })
    .from(pickupParticipants)
    .where(eq(pickupParticipants.pickupSessionId, pickup.id));
  const confirmed = rows
    .filter((row) => row.status === "confirmed" || row.status === "checked-in")
    .map((row) => row.personId);
  const occupied =
    confirmed.length +
    rows.filter(
      (row) =>
        row.status === "pending" &&
        Boolean(row.holdExpiresAt && row.holdExpiresAt > now),
    ).length;
  return {
    confirmed: [...new Set([pickup.hostPersonId, ...confirmed])],
    full: occupied >= pickup.capacity,
    participantIds: new Set(rows.map((row) => row.personId)),
  };
}

const rangeLabel = (pickup: Pick<Pickup, "ratingMinimum" | "ratingMaximum">) =>
  pickup.ratingMinimum !== null && pickup.ratingMaximum !== null
    ? `${pickup.ratingMinimum.toFixed(1)} to ${pickup.ratingMaximum.toFixed(1)}`
    : "";

export async function requestToJoinMatch(input: {
  readonly actor: ApiActor;
  readonly pickupSessionId: string;
  readonly subjectPersonId?: string;
  readonly note?: string;
  readonly traceId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{ readonly id: string; readonly status: JoinRequest["status"] }> {
  const database = getDatabase();
  const subjectPersonId = input.subjectPersonId ?? input.actor.personId;
  const { person } = await assertSubjectAuthority({
    actor: input.actor,
    subjectPersonId,
  });
  const pickup = await database.query.pickupSessions.findFirst({
    where: eq(pickupSessions.id, input.pickupSessionId),
  });
  if (!pickup) {
    throw new SharedBookingError("NOT_FOUND", "Match was not found.");
  }
  if (pickup.status !== "active" || pickup.startsAt <= input.now) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "This match is no longer taking requests.",
    );
  }
  const state = await matchState(pickup, input.now);
  if (
    pickup.hostPersonId === subjectPersonId ||
    state.confirmed.includes(subjectPersonId)
  ) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "You are already in this match.",
    );
  }
  const rating = await database.query.ratings.findFirst({
    where: and(
      eq(ratings.personId, subjectPersonId),
      eq(ratings.discipline, "beach-2s"),
    ),
  });
  const display = rating?.display ?? 1;
  if (
    !outsideRatingRange({
      rating: display,
      minimum: pickup.ratingMinimum,
      maximum: pickup.ratingMaximum,
    })
  ) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "Your Sand Rating is inside this match's range, so you can join it directly.",
    );
  }
  const note = input.note?.trim().slice(0, JOIN_REQUEST_NOTE_MAX) || null;
  const existing = await database.query.matchJoinRequests.findFirst({
    where: and(
      eq(matchJoinRequests.pickupSessionId, pickup.id),
      eq(matchJoinRequests.personId, subjectPersonId),
    ),
  });
  if (existing) {
    if (existing.status === "requested" || existing.status === "approved") {
      return { id: existing.id, status: existing.status };
    }
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      existing.status === "declined"
        ? "This match has already answered your request, so you cannot ask again. There are other games near your level."
        : "Your earlier request for this match has ended. There are other games near your level.",
    );
  }
  if (state.full) {
    throw new SharedBookingError("NOT_AVAILABLE", "This match is full.");
  }
  const [created] = await database
    .insert(matchJoinRequests)
    .values({
      pickupSessionId: pickup.id,
      personId: subjectPersonId,
      requestedByPersonId: input.actor.personId,
      status: "requested",
      note,
      ratingAtRequest: display,
      ratingMinimum: pickup.ratingMinimum,
      ratingMaximum: pickup.ratingMaximum,
      expiresAt: pickup.startsAt,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoNothing()
    .returning();
  if (!created) {
    const raced = await database.query.matchJoinRequests.findFirst({
      where: and(
        eq(matchJoinRequests.pickupSessionId, pickup.id),
        eq(matchJoinRequests.personId, subjectPersonId),
      ),
    });
    return { id: raced!.id, status: raced!.status };
  }
  const requesterName = person.isMinor
    ? juniorDisplayName(person.displayName)
    : person.displayName;
  await database.insert(auditLog).values({
    organizationId: pickup.organizationId,
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "match.join_requested",
    entityType: "match-join-request",
    entityId: created.id,
    reason: "A player outside the match's Sand Rating range asked to join.",
    traceId: input.traceId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  await queueSharedNotices(
    state.confirmed.map((personId) => ({
      organizationId: pickup.organizationId,
      pickupSessionId: pickup.id,
      recipientPersonId: personId,
      joinRequestId: created.id,
      kind: "join-requested" as const,
      dedupeKey: `join-requested:${created.id}:${personId}`,
      data: {
        requesterName,
        rating: display.toFixed(1),
        range: rangeLabel(pickup),
        matchTitle: pickup.title,
        note,
      },
      scheduledFor: input.now,
    })),
    input.now,
  );
  return { id: created.id, status: "requested" };
}

/**
 * One person's vote. Returns the request as it stands: decided when this
 * vote (or an earlier one) reached a decision, with the tally otherwise.
 */
export async function voteOnJoinRequest(input: {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly vote: JoinRequestVote;
  readonly traceId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const request = await database.query.matchJoinRequests.findFirst({
    where: eq(matchJoinRequests.id, input.requestId),
  });
  const pickup = request
    ? await database.query.pickupSessions.findFirst({
        where: eq(pickupSessions.id, request.pickupSessionId),
      })
    : undefined;
  if (!request || !pickup) {
    throw new SharedBookingError("NOT_FOUND", "Request was not found.");
  }
  const state = await matchState(pickup, input.now);
  if (
    !mayVoteOnJoinRequest({
      voterPersonId: input.actor.personId,
      ownerPersonId: pickup.hostPersonId,
      requesterPersonId: request.personId,
      confirmedPersonIds: state.confirmed,
    }) ||
    request.requestedByPersonId === input.actor.personId
  ) {
    // The same answer for a stranger and a missing request.
    throw new SharedBookingError("NOT_FOUND", "Request was not found.");
  }
  if (request.status !== "requested") {
    return joinRequestView({
      request,
      pickup,
      viewerPersonId: input.actor.personId,
      now: input.now,
    });
  }
  if (
    pickup.status !== "active" ||
    pickup.startsAt <= input.now ||
    state.full
  ) {
    await expireJoinRequests({
      now: input.now,
      pickupSessionId: pickup.id,
      force: state.full,
    });
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      state.full
        ? "The match filled before this request was decided."
        : "The match has started, so this request has ended.",
    );
  }
  await database
    .insert(matchJoinRequestVotes)
    .values({
      requestId: request.id,
      voterPersonId: input.actor.personId,
      vote: input.vote,
      createdAt: input.now,
    })
    // A person's first vote stands.
    .onConflictDoNothing();
  const votes = await database
    .select()
    .from(matchJoinRequestVotes)
    .where(eq(matchJoinRequestVotes.requestId, request.id))
    .orderBy(
      asc(matchJoinRequestVotes.createdAt),
      asc(matchJoinRequestVotes.id),
    );
  const decision = joinRequestOutcome({
    ownerPersonId: pickup.hostPersonId,
    requesterPersonId: request.personId,
    confirmedPersonIds: state.confirmed,
    votes: votes.map((row) => ({
      personId: row.voterPersonId,
      vote: row.vote as JoinRequestVote,
    })),
  });
  if (decision.outcome !== "pending") {
    const [decided] = await database
      .update(matchJoinRequests)
      .set({
        status: decision.outcome,
        decidedBy: decision.decidedBy,
        decidedAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(matchJoinRequests.id, request.id),
          eq(matchJoinRequests.status, "requested"),
        ),
      )
      .returning();
    if (decided) {
      await database.insert(auditLog).values({
        organizationId: pickup.organizationId,
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: `match.join_${decision.outcome}`,
        entityType: "match-join-request",
        entityId: request.id,
        reason:
          decision.decidedBy === "owner"
            ? `The match's owner ${decision.outcome} a request to join from outside the Sand Rating range.`
            : `Two confirmed players ${decision.outcome} a request to join from outside the Sand Rating range.`,
        traceId: input.traceId,
        ipAddress: input.ipAddress,
        createdAt: input.now,
      });
      await queueSharedNotices(
        [...new Set([request.personId, request.requestedByPersonId])].map(
          (personId) => ({
            organizationId: pickup.organizationId,
            pickupSessionId: pickup.id,
            recipientPersonId: personId,
            joinRequestId: request.id,
            kind:
              decision.outcome === "approved"
                ? ("join-approved" as const)
                : ("join-declined" as const),
            dedupeKey: `join-decided:${request.id}:${personId}`,
            data: {
              matchTitle: pickup.title,
              shareMinor: pickup.costMinor,
              currency: pickup.currency,
            },
            scheduledFor: input.now,
          }),
        ),
        input.now,
      );
      log.info("shared-bookings.join_request.decided", {
        requestId: request.id,
        outcome: decision.outcome,
        by: decision.decidedBy,
      });
    }
  }
  const current = (await database.query.matchJoinRequests.findFirst({
    where: eq(matchJoinRequests.id, request.id),
  }))!;
  return joinRequestView({
    request: current,
    pickup,
    viewerPersonId: input.actor.personId,
    now: input.now,
  });
}

/** Ends undecided requests of matches that started (or of one that filled). */
export async function expireJoinRequests(input: {
  readonly now: Date;
  readonly pickupSessionId?: string;
  readonly force?: boolean;
}): Promise<number> {
  const database = getDatabase();
  const expired = await database
    .update(matchJoinRequests)
    .set({
      status: "expired",
      decidedBy: "system",
      decidedAt: input.now,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(matchJoinRequests.status, "requested"),
        input.pickupSessionId && input.force
          ? eq(matchJoinRequests.pickupSessionId, input.pickupSessionId)
          : input.pickupSessionId
            ? and(
                eq(matchJoinRequests.pickupSessionId, input.pickupSessionId),
                lte(matchJoinRequests.expiresAt, input.now),
              )
            : lte(matchJoinRequests.expiresAt, input.now),
      ),
    )
    .returning();
  if (expired.length === 0) return 0;
  const titles = await database
    .select({ id: pickupSessions.id, title: pickupSessions.title })
    .from(pickupSessions)
    .where(
      inArray(pickupSessions.id, [
        ...new Set(expired.map((row) => row.pickupSessionId)),
      ]),
    );
  const titleOf = new Map(titles.map((row) => [row.id, row.title]));
  await queueSharedNotices(
    expired.map((request) => ({
      pickupSessionId: request.pickupSessionId,
      recipientPersonId: request.requestedByPersonId,
      joinRequestId: request.id,
      kind: "join-expired" as const,
      dedupeKey: `join-decided:${request.id}:${request.requestedByPersonId}`,
      data: { matchTitle: titleOf.get(request.pickupSessionId) ?? null },
      scheduledFor: input.now,
    })),
    input.now,
  );
  return expired.length;
}

/** Whether an approved request lets this person past the rating range. */
export async function hasApprovedJoinRequest(input: {
  readonly pickupSessionId: string;
  readonly personId: string;
}): Promise<boolean> {
  const request = await getDatabase().query.matchJoinRequests.findFirst({
    where: and(
      eq(matchJoinRequests.pickupSessionId, input.pickupSessionId),
      eq(matchJoinRequests.personId, input.personId),
      eq(matchJoinRequests.status, "approved"),
    ),
  });
  return Boolean(request);
}

async function joinRequestView(input: {
  readonly request: JoinRequest;
  readonly pickup: Pickup;
  readonly viewerPersonId: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const { request, pickup } = input;
  const [requester] = await database
    .select({
      displayName: people.displayName,
      isMinor: people.isMinor,
      avatarUrl: people.avatarUrl,
    })
    .from(people)
    .where(eq(people.id, request.personId));
  const [votes, state] = await Promise.all([
    database
      .select()
      .from(matchJoinRequestVotes)
      .where(eq(matchJoinRequestVotes.requestId, request.id))
      .orderBy(asc(matchJoinRequestVotes.createdAt)),
    matchState(pickup, input.now),
  ]);
  const tally = joinRequestOutcome({
    ownerPersonId: pickup.hostPersonId,
    requesterPersonId: request.personId,
    confirmedPersonIds: state.confirmed,
    votes: votes.map((row) => ({
      personId: row.voterPersonId,
      vote: row.vote as JoinRequestVote,
    })),
  });
  const mine = votes.find((row) => row.voterPersonId === input.viewerPersonId);
  const isRequester =
    request.personId === input.viewerPersonId ||
    request.requestedByPersonId === input.viewerPersonId;
  const mayDecide =
    request.status === "requested" &&
    !isRequester &&
    !mine &&
    mayVoteOnJoinRequest({
      voterPersonId: input.viewerPersonId,
      ownerPersonId: pickup.hostPersonId,
      requesterPersonId: request.personId,
      confirmedPersonIds: state.confirmed,
    });
  const name = requester?.isMinor
    ? juniorDisplayName(requester.displayName)
    : (requester?.displayName ?? "Player");
  return {
    id: request.id,
    pickupSessionId: pickup.id,
    matchTitle: pickup.title,
    matchSlug: `pickup-${pickup.id}`,
    startsAt: pickup.startsAt.toISOString(),
    status: request.status as
      "requested" | "approved" | "declined" | "expired" | "cancelled",
    decidedBy: (request.decidedBy ?? undefined) as
      "owner" | "players" | "system" | undefined,
    requester: {
      personId: request.personId,
      displayName: name,
      // A junior's photo is not shown to the match.
      avatarUrl: requester?.isMinor
        ? undefined
        : (requester?.avatarUrl ?? undefined),
      junior: Boolean(requester?.isMinor),
    },
    note: request.note ?? undefined,
    rating: request.ratingAtRequest,
    ratingRange:
      request.ratingMinimum !== null && request.ratingMaximum !== null
        ? ([request.ratingMinimum, request.ratingMaximum] as const)
        : undefined,
    approvals: tally.approvals,
    declines: tally.declines,
    votesNeeded: JOIN_REQUEST_PLAYER_VOTES_NEEDED,
    /** "1 of 2 approvals" */
    tally: `${tally.approvals} of ${JOIN_REQUEST_PLAYER_VOTES_NEEDED} approvals`,
    myVote: mine?.vote as JoinRequestVote | undefined,
    mayDecide,
    viewerIsOwner: pickup.hostPersonId === input.viewerPersonId,
    viewerIsRequester: isRequester,
    createdAt: request.createdAt.toISOString(),
  };
}

export type JoinRequestView = Awaited<ReturnType<typeof joinRequestView>>;

/**
 * The requests a person can see: those of matches they own or are confirmed
 * in (to decide), and their own. With `pickupSessionId`, one match's only.
 */
export async function listJoinRequests(input: {
  readonly personId: string;
  readonly pickupSessionId?: string;
  readonly now: Date;
}): Promise<readonly JoinRequestView[]> {
  const database = getDatabase();
  const mine = await database
    .select({ id: pickupParticipants.pickupSessionId })
    .from(pickupParticipants)
    .where(
      and(
        eq(pickupParticipants.personId, input.personId),
        inArray(pickupParticipants.status, ["confirmed", "checked-in"]),
      ),
    );
  const hosted = await database
    .select({ id: pickupSessions.id })
    .from(pickupSessions)
    .where(eq(pickupSessions.hostPersonId, input.personId));
  const matchIds = [...new Set([...mine, ...hosted].map((row) => row.id))];
  const scope = or(
    eq(matchJoinRequests.personId, input.personId),
    eq(matchJoinRequests.requestedByPersonId, input.personId),
    ...(matchIds.length > 0
      ? [inArray(matchJoinRequests.pickupSessionId, matchIds)]
      : []),
  );
  const requests = await database
    .select()
    .from(matchJoinRequests)
    .where(
      input.pickupSessionId
        ? and(
            eq(matchJoinRequests.pickupSessionId, input.pickupSessionId),
            scope,
          )
        : scope,
    )
    .orderBy(asc(matchJoinRequests.createdAt))
    .limit(60);
  if (requests.length === 0) return [];
  const pickups = await database
    .select()
    .from(pickupSessions)
    .where(
      inArray(pickupSessions.id, [
        ...new Set(requests.map((row) => row.pickupSessionId)),
      ]),
    );
  const pickupOf = new Map(pickups.map((row) => [row.id, row]));
  const views: JoinRequestView[] = [];
  for (const request of requests) {
    const pickup = pickupOf.get(request.pickupSessionId);
    if (!pickup) continue;
    views.push(
      await joinRequestView({
        request,
        pickup,
        viewerPersonId: input.personId,
        now: input.now,
      }),
    );
  }
  return views;
}
