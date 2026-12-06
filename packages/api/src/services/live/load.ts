/**
 * Duna Live: loads one event into the plain `LiveEvent` the pure model reads,
 * and the one-query version used for cheap polling.
 */
import {
  brackets,
  courts,
  divisions,
  eventTypes,
  getDatabase,
  liveCourtCallRecipients,
  liveCourtCalls,
  liveEventState,
  liveMatchResults,
  liveMatchState,
  liveMatchStreams,
  livePersonSettings,
  liveScheduleChanges,
  liveScorekeepers,
  matches,
  people,
  programs,
  rallyEvents,
  registrations,
  sessions,
  teamMembers,
  venues,
} from "@duna/db";
import {
  foldScore,
  standardBeachFormat,
  type BracketMatch,
  type CompetitionSource,
  type ScoreEvent,
} from "@duna/league-engine";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { loadStreamHostRules } from "../stream-hosts";
import {
  STREAM_POLICY,
  streamPlay,
  streamShows,
  type StreamSetting,
} from "./stream-rules";
import {
  LIVE_POLICY,
  type LiveCourtCall,
  type LiveDivision,
  type LiveEvent,
  type LiveMatch,
  type LiveMatchActivityKind,
  type LiveOfficialResult,
  type LivePerson,
  type LiveScoreAccess,
  type LiveScorekeeper,
  type LiveScorekeeperCapacity,
  type LiveScorekeeperSurface,
  type LiveTeam,
} from "./types";

const BRACKET_KINDS = new Set([
  "winners",
  "losers",
  "final",
  "pool",
  "consolation",
]);

function source(value: unknown): CompetitionSource {
  const raw = (value ?? {}) as Record<string, unknown>;
  if (raw.kind === "seed" && typeof raw.seed === "number")
    return { kind: "seed", seed: raw.seed };
  if (
    (raw.kind === "winner" || raw.kind === "loser") &&
    typeof raw.matchId === "string"
  )
    return { kind: raw.kind, matchId: raw.matchId };
  if (
    raw.kind === "pool-rank" &&
    typeof raw.pool === "string" &&
    typeof raw.rank === "number"
  )
    return { kind: "pool-rank", pool: raw.pool, rank: raw.rank };
  return { kind: "bye" };
}

function iso(value: Date | null | undefined): string | undefined {
  return value ? value.toISOString() : undefined;
}

/** `teamsAdvancing` per pool, when the division plays a bracket after pools. */
export function advancePerPoolOf(settings: Record<string, unknown>): number {
  if (settings.tournamentFormat === "kob-qob") return 0;
  const pool = settings.poolPlay as Record<string, unknown> | undefined;
  if (!pool || pool.enabled === false) return 0;
  const value = Number(pool.teamsAdvancing);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

/**
 * A junior division by its own settings: an age cap, or a junior flag.
 * (A division with a junior entered in it is junior too: see the loader.)
 */
export function juniorBySettings(settings: Record<string, unknown>): boolean {
  return (
    settings.junior === true ||
    settings.juniors === true ||
    (typeof settings.ageMaximum === "number" &&
      Number.isFinite(settings.ageMaximum))
  );
}

const organizationOfSession = sql<
  string | null
>`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`;

export type LiveReader = ReturnType<typeof getDatabase>;

export async function findLiveSession(
  where: { readonly sessionId: string } | { readonly slug: string },
  database: LiveReader = getDatabase(),
) {
  const [row] = await database
    .select({ session: sessions, organizationId: organizationOfSession })
    .from(sessions)
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(
      "sessionId" in where
        ? eq(sessions.id, where.sessionId)
        : eq(sessions.slug, where.slug),
    )
    .limit(1);
  return row;
}

/**
 * The event with the latest draw of every division. `published` reads only
 * draws that went live (what players and the public see); `operator` reads
 * the latest draw whether or not it is live.
 */
export async function loadLiveEvent(
  where: { readonly sessionId: string } | { readonly slug: string },
  visibility: "published" | "operator" = "published",
  database: LiveReader = getDatabase(),
): Promise<LiveEvent | undefined> {
  const found = await findLiveSession(where, database);
  if (!found) return undefined;
  const { session } = found;
  const [
    divisionRows,
    stateRows,
    courtRows,
    changeRows,
    callRows,
    matchStateRows,
    scorekeeperRows,
    streamRows,
  ] = await Promise.all([
    database
      .select()
      .from(divisions)
      .where(eq(divisions.sessionId, session.id))
      .orderBy(asc(divisions.createdAt), asc(divisions.name)),
    database
      .select()
      .from(liveEventState)
      .where(eq(liveEventState.sessionId, session.id)),
    session.venueId
      ? database
          .select({ id: courts.id, name: courts.name })
          .from(courts)
          .where(eq(courts.venueId, session.venueId))
      : Promise.resolve([]),
    database
      .select()
      .from(liveScheduleChanges)
      .where(eq(liveScheduleChanges.sessionId, session.id))
      .orderBy(desc(liveScheduleChanges.createdAt))
      .limit(400),
    database
      .select()
      .from(liveCourtCalls)
      .where(eq(liveCourtCalls.sessionId, session.id))
      .orderBy(desc(liveCourtCalls.createdAt)),
    database
      .select()
      .from(liveMatchState)
      .where(eq(liveMatchState.sessionId, session.id)),
    database
      .select()
      .from(liveScorekeepers)
      .where(
        and(
          eq(liveScorekeepers.sessionId, session.id),
          isNull(liveScorekeepers.endedAt),
        ),
      ),
    database
      .select()
      .from(liveMatchStreams)
      .where(
        and(
          eq(liveMatchStreams.sessionId, session.id),
          ne(liveMatchStreams.status, "removed"),
        ),
      ),
  ]);
  // STREAMS: how many streams each match is showing now (the event's
  // setting, reports and today's allow-list decide), for "Watch".
  const streamSetting =
    (stateRows[0]?.communityStreams as StreamSetting | undefined) ??
    STREAM_POLICY.defaultSetting;
  const streamCountOf = new Map<string, number>();
  if (streamRows.length > 0 && streamSetting !== "off") {
    const rules = await loadStreamHostRules();
    for (const row of streamRows) {
      if (!streamShows(row, streamSetting) || !streamPlay(row, rules)) continue;
      streamCountOf.set(row.matchId, (streamCountOf.get(row.matchId) ?? 0) + 1);
    }
  }
  const matchStateOf = new Map(matchStateRows.map((row) => [row.matchId, row]));
  const scorekeeperOf = new Map(
    scorekeeperRows.map((row) => [
      row.matchId,
      {
        personId: row.personId,
        capacity: row.capacity as LiveScorekeeperCapacity,
        surface: row.surface as LiveScorekeeperSurface,
        deviceId: row.deviceId,
        claimedAt: row.claimedAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
      } satisfies LiveScorekeeper,
    ]),
  );
  const divisionIds = divisionRows.map((row) => row.id);
  const bracketRows = divisionIds.length
    ? await database
        .select()
        .from(brackets)
        .where(inArray(brackets.divisionId, divisionIds))
        .orderBy(desc(brackets.version))
    : [];
  const bracketOf = new Map<string, typeof brackets.$inferSelect>();
  for (const bracket of bracketRows) {
    // Players and the public read a draw once it is live, or once the club
    // published the schedule (every draw is final by then).
    if (
      visibility === "published" &&
      !bracket.liveAt &&
      !stateRows[0]?.schedulePublishedAt
    )
      continue;
    if (!bracketOf.has(bracket.divisionId))
      bracketOf.set(bracket.divisionId, bracket);
  }
  const bracketIds = [...bracketOf.values()].map((bracket) => bracket.id);
  const matchRows = (
    bracketIds.length
      ? await database
          .select()
          .from(matches)
          .where(inArray(matches.bracketId, bracketIds))
          .orderBy(asc(matches.createdAt))
      : []
  ).filter(
    // A result set aside for a replay: the replay's own row takes its place.
    (row) => !(row.format as Record<string, unknown>).voided,
  );
  const matchIds = matchRows.map((row) => row.id);
  const officialRows = matchIds.length
    ? await database
        .select()
        .from(liveMatchResults)
        .where(inArray(liveMatchResults.matchId, matchIds))
        .orderBy(desc(liveMatchResults.revision))
    : [];
  const officialOf = new Map<string, LiveOfficialResult>();
  const latestSeen = new Set<string>();
  for (const row of officialRows) {
    if (latestSeen.has(row.matchId)) continue;
    latestSeen.add(row.matchId);
    // The highest revision stands; a `void` one means no result stands.
    if (row.kind === "void" || !row.winnerTeamId) continue;
    officialOf.set(row.matchId, {
      revision: row.revision,
      kind: row.kind as LiveOfficialResult["kind"],
      winnerTeamId: row.winnerTeamId,
      ...(row.forfeitTeamId ? { forfeitTeamId: row.forfeitTeamId } : {}),
      sets: row.sets,
      recordedAt: row.createdAt.toISOString(),
    });
  }
  // Scores are folded only for matches without a recorded result: the ones
  // in play, or scored before this package's results existed.
  const foldIds = matchRows
    .filter((row) => row.status !== "scheduled" && !officialOf.has(row.id))
    .map((row) => row.id);
  const structureTeamIds = new Set<string>();
  const structures = new Map<
    string,
    {
      teams: { id: string; seed: number; name: string }[];
      pools: Record<string, string[]>;
    }
  >();
  for (const bracket of bracketOf.values()) {
    const raw = bracket.structure as Record<string, unknown>;
    const teams = Array.isArray(raw.teams)
      ? raw.teams.flatMap((candidate) => {
          const team = candidate as Record<string, unknown>;
          return typeof team?.id === "string" &&
            typeof team.seed === "number" &&
            typeof team.name === "string"
            ? [{ id: team.id, seed: team.seed, name: team.name }]
            : [];
        })
      : [];
    const pools: Record<string, string[]> = {};
    if (
      raw.pools &&
      typeof raw.pools === "object" &&
      !Array.isArray(raw.pools)
    ) {
      for (const [key, value] of Object.entries(raw.pools)) {
        if (Array.isArray(value) && value.every((id) => typeof id === "string"))
          pools[key] = value as string[];
      }
    }
    for (const team of teams) structureTeamIds.add(team.id);
    structures.set(bracket.id, { teams, pools });
  }
  const teamIds = [...structureTeamIds];
  const callIds = callRows.map((row) => row.id);
  const [rallyRows, memberRows, recipientRows] = await Promise.all([
    foldIds.length
      ? database
          .select({
            matchId: rallyEvents.matchId,
            eventType: rallyEvents.eventType,
            payload: rallyEvents.payload,
          })
          .from(rallyEvents)
          .where(inArray(rallyEvents.matchId, foldIds))
          .orderBy(asc(rallyEvents.sequence))
      : Promise.resolve([]),
    teamIds.length
      ? database
          .select({
            teamId: teamMembers.teamId,
            personId: teamMembers.personId,
          })
          .from(teamMembers)
          .where(inArray(teamMembers.teamId, teamIds))
      : Promise.resolve([]),
    callIds.length
      ? database
          .select()
          .from(liveCourtCallRecipients)
          .where(inArray(liveCourtCallRecipients.callId, callIds))
      : Promise.resolve([]),
  ]);
  const personIds = [
    ...new Set([
      ...memberRows.map((row) => row.personId),
      // A scorekeeper may be anyone signed in: named by the same rules.
      ...scorekeeperRows.map((row) => row.personId),
    ]),
  ];
  const [personRows, settingRows, registrationRows] = personIds.length
    ? await Promise.all([
        database
          .select({
            id: people.id,
            givenName: people.givenName,
            familyName: people.familyName,
            displayName: people.displayName,
            avatarUrl: people.avatarUrl,
            isMinor: people.isMinor,
          })
          .from(people)
          .where(inArray(people.id, personIds)),
        database
          .select()
          .from(livePersonSettings)
          .where(inArray(livePersonSettings.personId, personIds)),
        database
          .select({
            personId: registrations.personId,
            checkedInAt: registrations.checkedInAt,
          })
          .from(registrations)
          .where(
            and(
              eq(registrations.sessionId, session.id),
              inArray(registrations.personId, personIds),
            ),
          ),
      ])
    : [[], [], []];
  const hidden = new Set(
    settingRows
      .filter((row) => row.hideFromEventSearch)
      .map((row) => row.personId),
  );
  const checkedIn = new Map(
    registrationRows.flatMap((row) =>
      row.checkedInAt
        ? [[row.personId, row.checkedInAt.toISOString()] as const]
        : [],
    ),
  );
  const peopleById: Record<string, LivePerson> = {};
  for (const row of personRows) {
    peopleById[row.id] = {
      id: row.id,
      ...(row.givenName ? { givenName: row.givenName } : {}),
      ...(row.familyName ? { familyName: row.familyName } : {}),
      displayName: row.displayName,
      ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
      isMinor: row.isMinor,
      hidden: hidden.has(row.id),
      ...(checkedIn.has(row.id) ? { checkedInAt: checkedIn.get(row.id)! } : {}),
    };
  }
  const membersOf = new Map<string, string[]>();
  for (const row of memberRows) {
    const list = membersOf.get(row.teamId) ?? [];
    list.push(row.personId);
    membersOf.set(row.teamId, list);
  }
  const scoreEvents = new Map<string, ScoreEvent[]>();
  const heatPoints = new Map<string, Map<string, number>>();
  for (const row of rallyRows) {
    if (row.eventType === "kob-heat-adjusted") {
      const heat = row.payload as Record<string, unknown>;
      if (typeof heat.teamId === "string" && typeof heat.delta === "number") {
        const points = heatPoints.get(row.matchId) ?? new Map<string, number>();
        points.set(
          heat.teamId,
          Math.max(0, (points.get(heat.teamId) ?? 0) + heat.delta),
        );
        heatPoints.set(row.matchId, points);
      }
      continue;
    }
    const payload = row.payload as Partial<ScoreEvent>;
    if (
      typeof payload?.id === "string" &&
      typeof payload.type === "string" &&
      typeof payload.occurredAt === "string"
    ) {
      const list = scoreEvents.get(row.matchId) ?? [];
      list.push(payload as ScoreEvent);
      scoreEvents.set(row.matchId, list);
    }
  }
  const liveDivisions: LiveDivision[] = [];
  for (const division of divisionRows) {
    const bracket = bracketOf.get(division.id);
    if (!bracket) continue;
    const structure = structures.get(bracket.id)!;
    const seedOf = new Map(structure.teams.map((team) => [team.id, team.seed]));
    const teams: LiveTeam[] = structure.teams.map((team) => ({
      ...team,
      memberIds: membersOf.get(team.id) ?? [],
    }));
    const liveMatches: LiveMatch[] = matchRows
      .filter((row) => row.bracketId === bracket.id)
      .flatMap((row) => {
        const format = row.format as Record<string, unknown>;
        if (
          typeof format.bracket !== "string" ||
          !BRACKET_KINDS.has(format.bracket)
        )
          return [];
        const events = scoreEvents.get(row.id);
        let scoredSets: [number, number][] | undefined;
        let points: LiveMatch["points"];
        if (events?.length) {
          try {
            const folded = foldScore(events, {
              ...standardBeachFormat,
              ...format,
            });
            scoredSets = folded.sets.map((set) => [set.a, set.b]);
            if (row.status === "live" || row.status === "warmup") {
              points = {
                setIndex: folded.setIndex,
                serving: folded.serving,
                setsWon: [folded.setsWon.A, folded.setsWon.B],
                entries: events.length,
              };
            }
          } catch {
            scoredSets = undefined;
          }
        }
        const extra = matchStateOf.get(row.id);
        const scorekeeper = scorekeeperOf.get(row.id);
        const isHeat = format.kobHeat === true;
        const participants = Array.isArray(format.participantTeamIds)
          ? format.participantTeamIds.filter(
              (teamId): teamId is string => typeof teamId === "string",
            )
          : [];
        const initial =
          format.initialHeatScores &&
          typeof format.initialHeatScores === "object"
            ? (format.initialHeatScores as Record<string, number>)
            : {};
        const ranking =
          isHeat && row.status === "complete"
            ? [...participants].sort(
                (left, right) =>
                  (initial[right] ?? 0) +
                    (heatPoints.get(row.id)?.get(right) ?? 0) -
                    ((initial[left] ?? 0) +
                      (heatPoints.get(row.id)?.get(left) ?? 0)) ||
                  (seedOf.get(left) ?? 9999) - (seedOf.get(right) ?? 9999),
              )
            : undefined;
        const official = officialOf.get(row.id);
        return [
          {
            id: row.id,
            logicalId:
              typeof format.logicalId === "string" ? format.logicalId : row.id,
            bracket: format.bracket as BracketMatch["bracket"],
            round: typeof format.round === "number" ? format.round : 1,
            position: typeof format.position === "number" ? format.position : 1,
            sideA: source(format.sideA),
            sideB: source(format.sideB),
            ...(format.ifNecessary === true ? { ifNecessary: true } : {}),
            ...(typeof format.label === "string"
              ? { label: format.label }
              : {}),
            status: row.status,
            ...(row.teamAId ? { teamAId: row.teamAId } : {}),
            ...(row.teamBId ? { teamBId: row.teamBId } : {}),
            ...(row.winnerTeamId ? { winnerTeamId: row.winnerTeamId } : {}),
            ...(row.ratingAppliedAt ? { ratingApplied: true } : {}),
            ...(row.courtId ? { courtId: row.courtId } : {}),
            ...(iso(row.scheduledAt)
              ? { scheduledAt: iso(row.scheduledAt)! }
              : {}),
            ...(iso(row.startedAt) ? { startedAt: iso(row.startedAt)! } : {}),
            ...(iso(row.completedAt)
              ? { completedAt: iso(row.completedAt)! }
              : {}),
            ...(row.assignedScorekeeperPersonId
              ? { assignedScorekeeperPersonId: row.assignedScorekeeperPersonId }
              : {}),
            ...(scoredSets ? { scoredSets } : {}),
            ...(points ? { points } : {}),
            ...(scorekeeper ? { scorekeeper } : {}),
            ...(extra?.scoringLockedToStaff
              ? { scoringLockedToStaff: true }
              : {}),
            ...(extra?.officiatingTeamId
              ? { officiatingTeamId: extra.officiatingTeamId }
              : {}),
            ...(extra?.activityKind && extra.activityAt
              ? {
                  activity: {
                    kind: extra.activityKind as LiveMatchActivityKind,
                    ...(extra.activityCapacity
                      ? {
                          capacity:
                            extra.activityCapacity as LiveScorekeeperCapacity,
                        }
                      : {}),
                    at: extra.activityAt.toISOString(),
                  },
                }
              : {}),
            ...(extra?.correctedAt
              ? { correctedAt: extra.correctedAt.toISOString() }
              : {}),
            ...(extra?.correctedAfterPlay ? { correctedAfterPlay: true } : {}),
            ...(streamCountOf.get(row.id)
              ? { streamCount: streamCountOf.get(row.id) }
              : {}),
            ...(extra?.replayOfMatchId
              ? { replayOfMatchId: extra.replayOfMatchId }
              : {}),
            ...(official ? { official } : {}),
            ...(isHeat
              ? {
                  heat: {
                    participantTeamIds: participants,
                    advanceCount:
                      typeof format.advanceCount === "number"
                        ? Math.max(1, Math.trunc(format.advanceCount))
                        : 1,
                    ...(ranking ? { ranking } : {}),
                  },
                }
              : {}),
          } satisfies LiveMatch,
        ];
      });
    // The draw's own order, whatever order the rows came back in.
    const stage = (match: LiveMatch) =>
      match.bracket === "pool" ? 0 : match.bracket === "final" ? 2 : 1;
    liveMatches.sort(
      (left, right) =>
        stage(left) - stage(right) ||
        left.round - right.round ||
        left.bracket.localeCompare(right.bracket) ||
        left.position - right.position ||
        left.logicalId.localeCompare(right.logicalId),
    );
    liveDivisions.push({
      id: division.id,
      name: division.name,
      bracketId: bracket.id,
      version: bracket.version,
      format: bracket.format,
      advancePerPool: advancePerPoolOf(division.settings),
      teams,
      pools: structure.pools,
      matches: liveMatches,
      junior:
        juniorBySettings(division.settings) ||
        teams.some((team) =>
          team.memberIds.some((personId) => peopleById[personId]?.isMinor),
        ),
    });
  }
  const recipientsOf = new Map<string, typeof recipientRows>();
  for (const row of recipientRows) {
    const list = recipientsOf.get(row.callId) ?? [];
    list.push(row);
    recipientsOf.set(row.callId, list);
  }
  const calls: LiveCourtCall[] = [];
  const seenCall = new Set<string>();
  for (const row of callRows) {
    if (seenCall.has(row.matchId)) continue;
    seenCall.add(row.matchId);
    calls.push({
      id: row.id,
      matchId: row.matchId,
      courtId: row.courtId,
      calledAt: row.createdAt.toISOString(),
      recipients: (recipientsOf.get(row.id) ?? []).map((entry) => ({
        personId: entry.personId,
        teamId: entry.teamId,
        ...(entry.guardianOfPersonId
          ? { guardianOfPersonId: entry.guardianOfPersonId }
          : {}),
        ...(entry.openedAt ? { openedAt: entry.openedAt.toISOString() } : {}),
      })),
    });
  }
  return {
    session: {
      id: session.id,
      slug: session.slug,
      title: session.title,
      status: session.status,
      timezone: session.timezone,
      startsAt: session.startsAt.toISOString(),
      ...(found.organizationId ? { organizationId: found.organizationId } : {}),
      ...(session.venueId ? { venueId: session.venueId } : {}),
    },
    autoAssignCourts: stateRows[0]?.autoAssignCourts ?? false,
    scoreAccess:
      (stateRows[0]?.scoreAccess as LiveScoreAccess | undefined) ??
      LIVE_POLICY.defaultScoreAccess,
    ...(stateRows[0]?.finishedAt
      ? { finishedAt: stateRows[0].finishedAt.toISOString() }
      : {}),
    ...(stateRows[0]?.resultsConfirmedAt
      ? { resultsConfirmedAt: stateRows[0].resultsConfirmedAt.toISOString() }
      : {}),
    resultsVersion: stateRows[0]?.resultsVersion ?? 0,
    ...(typeof stateRows[0]?.spectatorsSeeCourts === "boolean"
      ? { spectatorsSeeCourts: stateRows[0].spectatorsSeeCourts }
      : {}),
    ...(stateRows[0]?.schedulePublishedAt
      ? { schedulePublishedAt: stateRows[0].schedulePublishedAt.toISOString() }
      : {}),
    courts: [...courtRows].sort((left, right) =>
      left.name.localeCompare(right.name, "en", { numeric: true }),
    ),
    divisions: liveDivisions,
    people: peopleById,
    changes: changeRows.map((row) => ({
      id: row.id,
      matchId: row.matchId,
      kind: row.kind as "court" | "time" | "delay",
      ...(row.fromCourtId ? { fromCourtId: row.fromCourtId } : {}),
      ...(row.toCourtId ? { toCourtId: row.toCourtId } : {}),
      ...(iso(row.fromScheduledAt)
        ? { fromScheduledAt: iso(row.fromScheduledAt)! }
        : {}),
      ...(iso(row.toScheduledAt)
        ? { toScheduledAt: iso(row.toScheduledAt)! }
        : {}),
      ...(row.delayMinutes ? { delayMinutes: row.delayMinutes } : {}),
      reason: row.reason,
      at: row.createdAt.toISOString(),
    })),
    calls,
  };
}

/**
 * The event's version, in one query: it changes when the event, any match,
 * a score in play or any live record changes. A poll that sends the version
 * it holds costs exactly this.
 */
export async function loadLiveVersion(
  where: { readonly sessionId: string } | { readonly slug: string },
): Promise<string | undefined> {
  const condition =
    "sessionId" in where
      ? sql`s.id = ${where.sessionId}::uuid`
      : sql`s.slug = ${where.slug}`;
  const result = await getDatabase().execute(sql`
    select
      s.status as status,
      (extract(epoch from s.updated_at) * 1000)::bigint as session_at,
      coalesce((select e.revision from live_event_state e where e.session_id = s.id), 0) as revision,
      coalesce((select (extract(epoch from max(m.updated_at)) * 1000)::bigint
                  from matches m join divisions d on d.id = m.division_id
                 where d.session_id = s.id), 0) as match_at,
      (select count(*) from matches m join divisions d on d.id = m.division_id
        where d.session_id = s.id) as match_count,
      (select count(*) from rally_events r
        where r.match_id in (
          select m.id from matches m join divisions d on d.id = m.division_id
           where d.session_id = s.id and m.status in ('live', 'warmup'))) as rally_count
    from sessions s
    where ${condition}
    limit 1`);
  const rows = (
    Array.isArray(result) ? result : (result as { rows: unknown[] }).rows
  ) as Record<string, unknown>[];
  const row = rows[0];
  if (!row) return undefined;
  return [
    row.status,
    row.session_at,
    row.revision,
    row.match_at,
    row.match_count,
    row.rally_count,
  ]
    .map((value) => String(value))
    .join(".");
}
