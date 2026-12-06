/**
 * Duna Live: the reads. Each loads the event once and hands it to the pure
 * model with the audience that decides names, photos and courts.
 */
import {
  divisions,
  getDatabase,
  guardianships,
  livePersonSettings,
  liveTeamFollows,
  matches,
  sessions,
} from "@duna/db";
import { and, eq } from "drizzle-orm";
import type { ApiActor } from "../../context";
import { loadLiveEvent, loadLiveVersion } from "./load";
import {
  buildDesk,
  buildSnapshot,
  eventPhase,
  spectatorsSeeCourts,
  personDay,
  personName,
  personOfPlayerKey,
  resolveEvent,
  searchPlayers,
  teamDay,
  type DeskViewer,
} from "./model";
import { ownedEvent } from "./store";
import { LiveError, type LiveEvent } from "./types";

const PUBLIC_STATUSES = new Set([
  "published",
  "registration-open",
  "live",
  "weather-hold",
  "completed",
]);

function eventRef(event: LiveEvent, audience: "public" | "player") {
  return {
    courtsShown: audience !== "public" || spectatorsSeeCourts(event),
    ...(event.schedulePublishedAt
      ? { schedulePublishedAt: event.schedulePublishedAt }
      : {}),
    id: event.session.id,
    slug: event.session.slug,
    title: event.session.title,
    status: event.session.status,
    timezone: event.session.timezone,
    phase: eventPhase(event),
  };
}

async function publishedEvent(
  where: { readonly sessionId: string } | { readonly slug: string },
): Promise<LiveEvent> {
  const event = await loadLiveEvent(where, "published");
  if (!event || !PUBLIC_STATUSES.has(event.session.status)) {
    throw new LiveError("NOT_FOUND", "This event was not found.");
  }
  return event;
}

/** The caller, or a junior the caller is a verified guardian of. */
export async function selfOrJunior(
  actor: ApiActor,
  personId: string | undefined,
): Promise<string> {
  if (!personId || personId === actor.personId) return actor.personId;
  const [guardianship] = await getDatabase()
    .select({ minorId: guardianships.minorId })
    .from(guardianships)
    .where(
      and(
        eq(guardianships.guardianId, actor.personId),
        eq(guardianships.minorId, personId),
        eq(guardianships.verified, true),
        eq(guardianships.reviewStatus, "verified"),
      ),
    )
    .limit(1);
  if (!guardianship) {
    throw new LiveError(
      "FORBIDDEN",
      "You can open this for yourself or for a junior you are a verified guardian of.",
    );
  }
  return personId;
}

export async function loadPlayerEventDay(input: {
  readonly actor: ApiActor;
  readonly sessionId: string;
  readonly personId?: string;
}) {
  const subjectId = await selfOrJunior(input.actor, input.personId);
  const event = await publishedEvent({ sessionId: input.sessionId });
  const [version, follows] = await Promise.all([
    loadLiveVersion({ sessionId: input.sessionId }),
    getDatabase()
      .select({ teamId: liveTeamFollows.teamId })
      .from(liveTeamFollows)
      .where(
        and(
          eq(liveTeamFollows.personId, input.actor.personId),
          eq(liveTeamFollows.sessionId, input.sessionId),
        ),
      ),
  ]);
  const resolved = resolveEvent(event);
  const day = personDay(event, resolved, subjectId, "player");
  const subject = event.people[subjectId];
  const matchById = new Map(
    day.entries.flatMap((entry) =>
      entry.matches.map((match) => [match.id, match] as const),
    ),
  );
  const call = event.calls.find(
    (candidate) =>
      matchById.get(candidate.matchId)?.state === "called" &&
      candidate.recipients.some(
        (recipient) => recipient.personId === input.actor.personId,
      ),
  );
  const court = call
    ? event.courts.find((candidate) => candidate.id === call.courtId)
    : undefined;
  const opened = call?.recipients.find(
    (recipient) => recipient.personId === input.actor.personId,
  )?.openedAt;
  return {
    event: eventRef(event, "player"),
    version: version ?? "0",
    person: {
      name: subject
        ? personName(subject, "player")
        : subjectId === input.actor.personId
          ? input.actor.displayName
          : "Player",
    },
    ...(day.next ? { next: day.next } : {}),
    entries: day.entries,
    ...(call && court
      ? {
          call: {
            id: call.id,
            matchId: call.matchId,
            court: { id: court.id, name: court.name },
            calledAt: call.calledAt,
            ...(opened ? { openedAt: opened } : {}),
          },
        }
      : {}),
    followedTeamIds: follows.map((follow) => follow.teamId),
  };
}

export async function searchEventPlayers(input: {
  readonly slug: string;
  readonly query: string;
}) {
  const event = await publishedEvent({ slug: input.slug });
  const hits = searchPlayers(event, resolveEvent(event), input.query, "public");
  return {
    results: hits.map((hit) => ({
      kind: hit.kind,
      ...(hit.playerKey ? { playerKey: hit.playerKey } : {}),
      name: hit.name,
      ...(hit.avatarUrl ? { avatarUrl: hit.avatarUrl } : {}),
      team: hit.team,
      division: hit.division,
      status: hit.status,
    })),
  };
}

export async function loadEventPlayerDay(input: {
  readonly slug: string;
  readonly subject:
    | { readonly kind: "player"; readonly playerKey: string }
    | { readonly kind: "team"; readonly teamId: string };
}) {
  const event = await publishedEvent({ slug: input.slug });
  const version = (await loadLiveVersion({ slug: input.slug })) ?? "0";
  const resolved = resolveEvent(event);
  if (input.subject.kind === "team") {
    const day = teamDay(event, resolved, input.subject.teamId, "public");
    if (day.entries.length === 0) {
      throw new LiveError("NOT_FOUND", "This team is not in this event.");
    }
    return {
      event: eventRef(event, "public"),
      version,
      person: { name: day.name ?? "Team" },
      ...(day.next ? { next: day.next } : {}),
      entries: day.entries,
    };
  }
  const found = personOfPlayerKey(event, input.subject.playerKey);
  // A hidden player's page does not exist; their team's does.
  if (!found || found.person.hidden) {
    throw new LiveError(
      "NOT_FOUND",
      "This player was not found in this event.",
    );
  }
  const day = personDay(event, resolved, found.person.id, "public");
  return {
    event: eventRef(event, "public"),
    version,
    person: { name: personName(found.person, "public") },
    ...(day.next ? { next: day.next } : {}),
    entries: day.entries,
  };
}

/** One query when the caller's version is current. */
export async function loadLiveSnapshot(input: {
  readonly slug: string;
  readonly version?: string;
}) {
  const version = await loadLiveVersion({ slug: input.slug });
  if (!version) throw new LiveError("NOT_FOUND", "This event was not found.");
  if (input.version && input.version === version) {
    return { changed: false as const, version };
  }
  const event = await publishedEvent({ slug: input.slug });
  return {
    changed: true as const,
    version,
    ...buildSnapshot(event, resolveEvent(event), "public"),
  };
}

/**
 * The public event a match is part of, so an old match address can send a
 * visitor to the event's page. A match outside an event, or in an event the
 * public cannot see yet, is "not found". One query; no names.
 */
export async function loadMatchEvent(input: { readonly matchId: string }) {
  const [row] = await getDatabase()
    .select({
      slug: sessions.slug,
      status: sessions.status,
      divisionId: divisions.id,
    })
    .from(matches)
    .innerJoin(divisions, eq(matches.divisionId, divisions.id))
    .innerJoin(sessions, eq(divisions.sessionId, sessions.id))
    .where(eq(matches.id, input.matchId))
    .limit(1);
  if (!row?.slug || !PUBLIC_STATUSES.has(row.status)) {
    throw new LiveError(
      "NOT_FOUND",
      "This match is not part of a public event.",
    );
  }
  return { slug: row.slug, divisionId: row.divisionId };
}

const holds = (actor: ApiActor, scope: string) =>
  actor.scopes.includes("*") || actor.scopes.includes(scope);

/** Who sees the whole desk and who sees only their own court. */
export function deskViewer(actor: ApiActor): DeskViewer {
  const manage = holds(actor, "sessions:write");
  return {
    personId: actor.personId,
    scope:
      manage || holds(actor, "members:read") || holds(actor, "payments:read")
        ? "all"
        : "assigned",
    can: {
      assignCourts: manage,
      recordResults: manage && holds(actor, "matches:score"),
      callTeams: manage,
      delay: manage,
      score: holds(actor, "matches:score"),
    },
  };
}

export async function loadEventDesk(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly sessionId: string;
  readonly now: Date;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  const [event, version] = await Promise.all([
    loadLiveEvent({ sessionId: input.sessionId }, "operator"),
    loadLiveVersion({ sessionId: input.sessionId }),
  ]);
  if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
  return buildDesk(
    event,
    resolveEvent(event),
    deskViewer(input.actor),
    version ?? "0",
    input.now.toISOString(),
  );
}

export async function searchOperatorPlayers(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly query: string;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  const event = await loadLiveEvent({ sessionId: input.sessionId }, "operator");
  if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
  const hits = searchPlayers(event, resolveEvent(event), input.query, "staff");
  return {
    results: hits.flatMap((hit) => {
      if (hit.kind !== "player" || !hit.personId) return [];
      const person = event.people[hit.personId];
      const call = hit.matchId
        ? event.calls.find((candidate) => candidate.matchId === hit.matchId)
        : undefined;
      const recipient = call?.recipients.find(
        (entry) => entry.personId === hit.personId,
      );
      return [
        {
          personId: hit.personId,
          name: hit.name,
          junior: hit.junior,
          team: hit.team,
          division: hit.division,
          status: hit.status,
          ...(hit.matchId ? { matchId: hit.matchId } : {}),
          ...(person?.checkedInAt ? { checkedInAt: person.checkedInAt } : {}),
          ...(call && recipient
            ? {
                call: {
                  calledAt: call.calledAt,
                  ...(recipient.openedAt
                    ? { openedAt: recipient.openedAt }
                    : {}),
                },
              }
            : {}),
        },
      ];
    }),
  };
}

// --- Following and the privacy setting ---------------------------------------

const FOLLOW_LIMIT = 30;

export async function listFollows(input: {
  readonly personId: string;
  readonly sessionId: string;
}) {
  const rows = await getDatabase()
    .select({ teamId: liveTeamFollows.teamId })
    .from(liveTeamFollows)
    .where(
      and(
        eq(liveTeamFollows.personId, input.personId),
        eq(liveTeamFollows.sessionId, input.sessionId),
      ),
    );
  return { teamIds: rows.map((row) => row.teamId) };
}

export async function followTeam(input: {
  readonly personId: string;
  readonly sessionId: string;
  readonly teamId: string;
  readonly follow: boolean;
  readonly now: Date;
}) {
  const database = getDatabase();
  if (!input.follow) {
    await database
      .delete(liveTeamFollows)
      .where(
        and(
          eq(liveTeamFollows.personId, input.personId),
          eq(liveTeamFollows.teamId, input.teamId),
        ),
      );
    return listFollows(input);
  }
  const event = await publishedEvent({ sessionId: input.sessionId });
  if (
    !event.divisions.some((division) =>
      division.teams.some((team) => team.id === input.teamId),
    )
  ) {
    throw new LiveError("NOT_FOUND", "This team is not in this event.");
  }
  const current = await listFollows(input);
  if (
    !current.teamIds.includes(input.teamId) &&
    current.teamIds.length >= FOLLOW_LIMIT
  ) {
    throw new LiveError(
      "PRECONDITION_FAILED",
      `You can follow up to ${FOLLOW_LIMIT} teams in one event.`,
    );
  }
  await database
    .insert(liveTeamFollows)
    .values({
      personId: input.personId,
      teamId: input.teamId,
      sessionId: input.sessionId,
      createdAt: input.now,
    })
    .onConflictDoNothing();
  return listFollows(input);
}

export async function loadLiveSettings(input: {
  readonly actor: ApiActor;
  readonly personId?: string;
}) {
  const subjectId = await selfOrJunior(input.actor, input.personId);
  const [row] = await getDatabase()
    .select({ hidden: livePersonSettings.hideFromEventSearch })
    .from(livePersonSettings)
    .where(eq(livePersonSettings.personId, subjectId))
    .limit(1);
  return { hideFromEventSearch: row?.hidden ?? false };
}

export async function setHideFromEventSearch(input: {
  readonly actor: ApiActor;
  readonly personId?: string;
  readonly hidden: boolean;
  readonly now: Date;
}) {
  const subjectId = await selfOrJunior(input.actor, input.personId);
  await getDatabase()
    .insert(livePersonSettings)
    .values({
      personId: subjectId,
      hideFromEventSearch: input.hidden,
      updatedByPersonId: input.actor.personId,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: livePersonSettings.personId,
      set: {
        hideFromEventSearch: input.hidden,
        updatedByPersonId: input.actor.personId,
        updatedAt: input.now,
      },
    });
  return { hideFromEventSearch: input.hidden };
}
