/**
 * Who may make a video public once it is linked to a match or an event.
 *
 * Linking puts a video in front of everyone who opens that match or event, so
 * the server decides it from stored facts, never from what the uploader's app
 * sent:
 *
 * - the club running the event (an active staff member of it),
 * - a player on a team in the match (or entered in the event),
 * - a verified guardian of one of those players,
 * - anyone else only while they hold Premium, so every public "fan" video has
 *   a paying account of record behind it. This is what covers junior matches:
 *   a stranger without Premium can never show a video against one.
 *
 * A second camera that joined the match with a code from one of the first
 * three takes that person's standing (the streams service recorded who
 * invited it). A camera the club or its owner took off the match is not
 * shown publicly against it by anyone.
 *
 * A person who is not an adult never publishes (the uploader-age rule that
 * already existed). Unlinked videos are not this module's business.
 *
 * Every read here is on the primary: these are permission checks.
 */
import {
  divisions,
  eventTypes,
  getDatabase,
  guardianships,
  liveMatchStreams,
  matches,
  organizationMemberships,
  programs,
  registrations,
  sessions,
  teamMembers,
  teams,
  venues,
} from "@duna/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDunaPlusEntitlement } from "./membership";

export type VideoLinkRelation =
  | "unlinked"
  | "club"
  | "participant"
  | "guardian"
  /** A second camera invited by the club, a player or a guardian. */
  | "invited"
  /** Its camera was taken off the match. */
  | "removed"
  | "unrelated";

export interface VideoLink {
  /** Any stable key for the caller (a video id, or a placeholder). */
  readonly key: string;
  readonly ownerPersonId: string;
  readonly matchId?: string | null;
  readonly eventId?: string | null;
  /** The video itself, when it exists: a camera on the match is looked up. */
  readonly videoId?: string | null;
}

/** The rule itself, with nothing to look up. */
export function linkedVideoMayBePublic(input: {
  readonly relation: VideoLinkRelation;
  readonly uploaderIsAdult: boolean;
  readonly uploaderHasPremium: boolean;
}): boolean {
  if (input.relation === "unlinked") return true;
  if (input.relation === "removed") return false;
  if (!input.uploaderIsAdult) return false;
  return input.relation !== "unrelated" || input.uploaderHasPremium;
}

function distinct(values: readonly (string | null | undefined)[]): string[] {
  return [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ];
}

/** How each uploader stands to the match or event their video is linked to. */
export async function videoLinkRelations(
  links: readonly VideoLink[],
): Promise<ReadonlyMap<string, VideoLinkRelation>> {
  const relations = new Map<string, VideoLinkRelation>();
  const linked = links.filter((link) => link.matchId || link.eventId);
  for (const link of links) relations.set(link.key, "unlinked");
  if (linked.length === 0) return relations;

  const database = getDatabase();
  const owners = distinct(linked.map((link) => link.ownerPersonId));
  const matchIds = distinct(linked.map((link) => link.matchId));

  const cameraVideoIds = distinct(
    linked.filter((link) => link.matchId).map((link) => link.videoId),
  );
  const [matchRows, wardRows, cameraRows] = await Promise.all([
    matchIds.length
      ? database
          .select({
            id: matches.id,
            teamAId: matches.teamAId,
            teamBId: matches.teamBId,
            eventId: divisions.sessionId,
          })
          .from(matches)
          .leftJoin(divisions, eq(matches.divisionId, divisions.id))
          .where(inArray(matches.id, matchIds))
      : Promise.resolve([]),
    database
      .select({
        guardianId: guardianships.guardianId,
        minorId: guardianships.minorId,
      })
      .from(guardianships)
      .where(
        and(
          inArray(guardianships.guardianId, owners),
          eq(guardianships.verified, true),
          eq(guardianships.reviewStatus, "verified"),
        ),
      ),
    cameraVideoIds.length
      ? database
          .select({
            videoId: liveMatchStreams.captureRef,
            matchId: liveMatchStreams.matchId,
            status: liveMatchStreams.status,
            invitedRelation: liveMatchStreams.invitedRelation,
          })
          .from(liveMatchStreams)
          .where(
            and(
              eq(liveMatchStreams.sourceKind, "duna_capture"),
              inArray(liveMatchStreams.captureRef, cameraVideoIds),
            ),
          )
      : Promise.resolve([]),
  ]);
  const cameraByVideoAndMatch = new Map(
    cameraRows.map((row) => [`${row.videoId}:${row.matchId}`, row] as const),
  );
  const matchById = new Map(matchRows.map((row) => [row.id, row] as const));
  const wardsByGuardian = new Map<string, Set<string>>();
  for (const row of wardRows) {
    const wards = wardsByGuardian.get(row.guardianId) ?? new Set<string>();
    wards.add(row.minorId);
    wardsByGuardian.set(row.guardianId, wards);
  }

  const eventOf = (link: VideoLink) =>
    (link.matchId ? matchById.get(link.matchId)?.eventId : undefined) ??
    link.eventId ??
    undefined;
  const eventIds = distinct(linked.map(eventOf));
  // A video linked to an event but to no match is judged against everyone
  // entered in that event.
  const eventOnlyIds = distinct(
    linked.filter((link) => !link.matchId).map((link) => link.eventId),
  );
  const matchTeamIds = distinct(
    matchRows.flatMap((row) => [row.teamAId, row.teamBId]),
  );
  const peopleOfInterest = distinct([
    ...owners,
    ...wardRows.map((row) => row.minorId),
  ]);

  const [matchMemberRows, eventTeamRows, registrationRows, eventClubRows] =
    await Promise.all([
      matchTeamIds.length
        ? database
            .select({
              teamId: teamMembers.teamId,
              personId: teamMembers.personId,
            })
            .from(teamMembers)
            .where(inArray(teamMembers.teamId, matchTeamIds))
        : Promise.resolve([]),
      eventOnlyIds.length
        ? database
            .select({
              eventId: divisions.sessionId,
              personId: teamMembers.personId,
            })
            .from(teamMembers)
            .innerJoin(teams, eq(teamMembers.teamId, teams.id))
            .innerJoin(divisions, eq(teams.divisionId, divisions.id))
            .where(
              and(
                inArray(divisions.sessionId, eventOnlyIds),
                inArray(teamMembers.personId, peopleOfInterest),
              ),
            )
        : Promise.resolve([]),
      eventOnlyIds.length
        ? database
            .select({
              eventId: registrations.sessionId,
              personId: registrations.personId,
            })
            .from(registrations)
            .where(
              and(
                inArray(registrations.sessionId, eventOnlyIds),
                inArray(registrations.personId, peopleOfInterest),
                sql`${registrations.status} NOT IN ('cancelled', 'refunded')`,
              ),
            )
        : Promise.resolve([]),
      eventIds.length
        ? database
            .select({
              eventId: sessions.id,
              organizationId: sql<
                string | null
              >`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
            })
            .from(sessions)
            .leftJoin(programs, eq(sessions.programId, programs.id))
            .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
            .leftJoin(venues, eq(sessions.venueId, venues.id))
            .where(inArray(sessions.id, eventIds))
        : Promise.resolve([]),
    ]);

  const clubByEvent = new Map(
    eventClubRows.map((row) => [row.eventId, row.organizationId] as const),
  );
  const clubIds = distinct(eventClubRows.map((row) => row.organizationId));
  const staffRows = clubIds.length
    ? await database
        .select({
          organizationId: organizationMemberships.organizationId,
          personId: organizationMemberships.personId,
        })
        .from(organizationMemberships)
        .where(
          and(
            inArray(organizationMemberships.organizationId, clubIds),
            inArray(organizationMemberships.personId, owners),
            eq(organizationMemberships.active, true),
          ),
        )
    : [];
  const staff = new Set(
    staffRows.map((row) => `${row.organizationId}:${row.personId}`),
  );

  const playersByTeam = new Map<string, Set<string>>();
  for (const row of matchMemberRows) {
    const players = playersByTeam.get(row.teamId) ?? new Set<string>();
    players.add(row.personId);
    playersByTeam.set(row.teamId, players);
  }
  const entrantsByEvent = new Map<string, Set<string>>();
  for (const row of [...eventTeamRows, ...registrationRows]) {
    const entrants = entrantsByEvent.get(row.eventId) ?? new Set<string>();
    entrants.add(row.personId);
    entrantsByEvent.set(row.eventId, entrants);
  }

  for (const link of linked) {
    const camera =
      link.videoId && link.matchId
        ? cameraByVideoAndMatch.get(`${link.videoId}:${link.matchId}`)
        : undefined;
    if (camera?.status === "removed") {
      relations.set(link.key, "removed");
      continue;
    }
    const eventId = eventOf(link);
    const clubId = eventId ? clubByEvent.get(eventId) : undefined;
    if (clubId && staff.has(`${clubId}:${link.ownerPersonId}`)) {
      relations.set(link.key, "club");
      continue;
    }
    const match = link.matchId ? matchById.get(link.matchId) : undefined;
    const players = new Set<string>(
      link.matchId
        ? [match?.teamAId, match?.teamBId].flatMap((teamId) =>
            teamId ? [...(playersByTeam.get(teamId) ?? [])] : [],
          )
        : [...(entrantsByEvent.get(link.eventId ?? "") ?? [])],
    );
    if (players.has(link.ownerPersonId)) {
      relations.set(link.key, "participant");
      continue;
    }
    const wards = wardsByGuardian.get(link.ownerPersonId);
    if (wards && [...wards].some((minorId) => players.has(minorId))) {
      relations.set(link.key, "guardian");
      continue;
    }
    relations.set(link.key, camera?.invitedRelation ? "invited" : "unrelated");
  }
  return relations;
}

/**
 * The keys of the links whose video must not be shown publicly, whatever its
 * stored visibility says. Used by every public reader, so rows written before
 * this rule existed are covered without changing them.
 */
export async function videoLinksBarredFromPublic(
  links: readonly VideoLink[],
  now: Date,
): Promise<ReadonlySet<string>> {
  const relations = await videoLinkRelations(links);
  const removed = links.filter((link) => relations.get(link.key) === "removed");
  const unrelated = links.filter(
    (link) => relations.get(link.key) === "unrelated",
  );
  const premiumByOwner = new Map(
    await Promise.all(
      distinct(unrelated.map((link) => link.ownerPersonId)).map(
        async (ownerPersonId) =>
          [
            ownerPersonId,
            (await getDunaPlusEntitlement(ownerPersonId, now)).active,
          ] as const,
      ),
    ),
  );
  return new Set(
    [
      ...removed,
      ...unrelated.filter((link) => !premiumByOwner.get(link.ownerPersonId)),
    ].map((link) => link.key),
  );
}

/** Asked when a person starts, or changes the privacy of, a linked video. */
export async function uploaderMayPublishLinkedVideo(input: {
  readonly personId: string;
  readonly isAdult: boolean;
  readonly matchId?: string | null;
  readonly eventId?: string | null;
  readonly videoId?: string | null;
  /** Pass it when already loaded; otherwise it is read only if needed. */
  readonly hasPremium?: boolean;
  readonly now: Date;
}): Promise<boolean> {
  if (!input.matchId && !input.eventId) return true;
  if (!input.isAdult) return false;
  const relation =
    (
      await videoLinkRelations([
        {
          key: "link",
          ownerPersonId: input.personId,
          matchId: input.matchId,
          eventId: input.eventId,
          videoId: input.videoId,
        },
      ])
    ).get("link") ?? "unrelated";
  return linkedVideoMayBePublic({
    relation,
    uploaderIsAdult: true,
    uploaderHasPremium:
      relation === "unrelated"
        ? (input.hasPremium ??
          (await getDunaPlusEntitlement(input.personId, input.now)).active)
        : false,
  });
}
