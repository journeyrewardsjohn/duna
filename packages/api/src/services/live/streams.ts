/**
 * Streams on a Duna Live match (STREAMS): the database side. The rules are
 * in ./stream-rules.ts; this file reads the facts, decides, writes with an
 * audit row and raises the event's change counter so polls see it.
 *
 * Nothing here fetches a link, a title or a thumbnail. A link is checked
 * against the allow-list when it is attached AND every time it is shown.
 * docs/design/duna-live-streams.md.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  acceptedStreamServices,
  isAllowedStreamHost,
  type PersonRole,
  type StreamHostRule,
} from "@duna/core";
import {
  getDatabase,
  getTransactionalDatabase,
  guardianships,
  liveEventState,
  liveMatchStreams,
  livePersonSettings,
  liveStreamJoinTokens,
  liveStreamReports,
  matches,
  organizationMemberships,
  people,
  teamMembers,
  videos,
} from "@duna/db";
import { and, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { report } from "@duna/observability";
import { isClubStaff } from "../../club-staff";
import type { ApiActor } from "../../context";
import type {
  LiveMatchStreams,
  LiveOperatorStream,
  LiveStreamAdd,
  LiveStreamSource,
} from "../../contracts/live-streams";
import { getDunaPlusEntitlement } from "../../membership";
import { scopesForRoles } from "../../role-scopes";
import { loadStreamHostRules } from "../stream-hosts";
import type { LiveReader } from "./load";
import { deliverQuietly, queueLiveNotices } from "./notify";
import {
  loadScoringContext,
  type ScoringContext,
  type WriteMeta,
} from "./scorekeeper";
import { audit, bumpRevision, reader, type LiveTx } from "./store";
import {
  STREAM_POLICY,
  STREAM_REFUSALS,
  attachRefusal,
  bylineOf,
  captureStaleAt,
  cleanStreamLabel,
  fanAdders,
  isDeadCapture,
  settleStaleCaptures,
  orderStreams,
  publicStreams,
  relationOf,
  standingRelation,
  streamPlay,
  streamShows,
  type StreamPerson,
  type StreamRelation,
  type StreamReportReason,
  type StreamRow,
  type StreamSetting,
} from "./stream-rules";
import { LiveError } from "./types";

/**
 * THE CAPTURE SEAM. A `duna_capture` stream (a camera in the Duna app) is
 * accepted only when the caller is server code that passes this object:
 * the public procedure `player.live.streams.add` never does, so it answers
 * `capture_not_available`. The capture work calls `attachStream` from its
 * own procedure, after starting the recording, with
 * `trustedCapture: CAPTURE_PATH`.
 */
export const CAPTURE_PATH = { via: "duna-capture" } as const;
export type TrustedCapture = typeof CAPTURE_PATH;

type Database = LiveReader;

/** Statuses of an event a person outside the club can see. */
const PUBLIC_STATUSES = new Set([
  "published",
  "registration-open",
  "live",
  "weather-hold",
  "completed",
]);

const holds = (scopes: readonly string[], scope: string) =>
  scopes.includes("*") || scopes.includes(scope);

/**
 * Whether this person MODERATES the event's streams: club staff with the
 * event's write scope (owner, director, manager, front desk). They remove
 * any stream, change the setting, decide reports, mint codes as the club
 * and are not capped per person. Who ADDS as the club is wider: see
 * `isStreamStaff`.
 */
export async function isStreamModerator(
  actor: Pick<ApiActor, "personId" | "organizationId" | "scopes">,
  organizationId: string,
  database: Database = getDatabase(),
): Promise<boolean> {
  if (
    actor.organizationId === organizationId &&
    holds(actor.scopes, "sessions:write")
  )
    return true;
  // In the Player app a staff member carries no club context: their
  // membership still says what they may do.
  const rows = await database
    .select({
      role: organizationMemberships.role,
      scopes: organizationMemberships.scopes,
    })
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.personId, actor.personId),
        eq(organizationMemberships.active, true),
      ),
    );
  return rows.some((row) =>
    holds(
      [...scopesForRoles([row.role as PersonRole]), ...row.scopes],
      "sessions:write",
    ),
  );
}

/**
 * Whether this person ADDS a stream as the club: any active staff member of
 * the event's club, a coach, a scorer and an accountant included. The same
 * lookup the video visibility gate uses (../../club-staff.ts).
 */
export async function isStreamStaff(
  actor: Pick<ApiActor, "personId" | "organizationId" | "scopes">,
  organizationId: string,
  database: Database = getDatabase(),
): Promise<boolean> {
  return (
    // Signed in to this club (HQ, Pro): a member by definition.
    actor.organizationId === organizationId ||
    (await isStreamModerator(actor, organizationId, database)) ||
    (await isClubStaff(organizationId, actor.personId, database))
  );
}

export interface StreamContext {
  readonly match: ScoringContext;
  readonly setting: StreamSetting;
  /** Everyone playing in the match (both teams, or a heat's teams). */
  readonly participantIds: readonly string[];
  /** Whether a person outside the club can see the event at all. */
  readonly visible: boolean;
  /** Whether streams can be added: a visible event that is not cancelled. */
  readonly open: boolean;
}

async function settingOf(
  sessionId: string,
  database: Database,
): Promise<StreamSetting> {
  const [row] = await database
    .select({ setting: liveEventState.communityStreams })
    .from(liveEventState)
    .where(eq(liveEventState.sessionId, sessionId))
    .limit(1);
  return (
    (row?.setting as StreamSetting | undefined) ?? STREAM_POLICY.defaultSetting
  );
}

/** A match as the stream rules read it, or NOT_FOUND outside an event's draw. */
export async function loadStreamContext(
  matchId: string,
  database: Database = getDatabase(),
): Promise<StreamContext> {
  const match = await loadScoringContext(matchId, database);
  if (!match) {
    throw new LiveError(
      "NOT_FOUND",
      "This match is not part of an event's current draw.",
    );
  }
  const format = match.match.format as Record<string, unknown>;
  const heatTeams = Array.isArray(format.participantTeamIds)
    ? format.participantTeamIds.filter(
        (teamId): teamId is string => typeof teamId === "string",
      )
    : [];
  const [setting, heatMembers] = await Promise.all([
    settingOf(match.sessionId, database),
    heatTeams.length
      ? database
          .select({ personId: teamMembers.personId })
          .from(teamMembers)
          .where(inArray(teamMembers.teamId, heatTeams))
      : Promise.resolve([]),
  ]);
  const visible = PUBLIC_STATUSES.has(match.sessionStatus);
  return {
    match,
    setting,
    participantIds: [
      ...new Set([
        ...match.teamAIds,
        ...match.teamBIds,
        ...heatMembers.map((row) => row.personId),
      ]),
    ],
    visible,
    open: match.sessionStatus !== "cancelled",
  };
}

/**
 * The relation the server records for this person on this match. Adding a
 * stream, `club` is any active staff member of the event's club; minting a
 * second-camera code as the club (`as: "moderates"`) needs the event's
 * write scope.
 */
export async function relationFor(
  actor: Pick<ApiActor, "personId" | "organizationId" | "scopes">,
  context: StreamContext,
  database: Database = getDatabase(),
  as: "adds" | "moderates" = "adds",
): Promise<StreamRelation> {
  const club =
    as === "moderates"
      ? await isStreamModerator(actor, context.match.organizationId, database)
      : await isStreamStaff(actor, context.match.organizationId, database);
  if (club) return "club";
  if (context.participantIds.includes(actor.personId)) return "participant";
  const guardian = context.participantIds.length
    ? await database
        .select({ minorId: guardianships.minorId })
        .from(guardianships)
        .where(
          and(
            eq(guardianships.guardianId, actor.personId),
            inArray(guardianships.minorId, [...context.participantIds]),
            eq(guardianships.verified, true),
            eq(guardianships.reviewStatus, "verified"),
          ),
        )
        .limit(1)
    : [];
  return relationOf({
    club: false,
    participant: false,
    guardian: guardian.length > 0,
  });
}

/** Duna Premium, by the one existing entitlement (paid or complimentary). */
async function isPremium(personId: string, now: Date): Promise<boolean> {
  return (await getDunaPlusEntitlement(personId, now)).active;
}

async function peopleOf(
  personIds: readonly string[],
  database: Database,
): Promise<Map<string, StreamPerson>> {
  const ids = [...new Set(personIds)];
  if (ids.length === 0) return new Map();
  const rows = await database
    .select({
      id: people.id,
      givenName: people.givenName,
      familyName: people.familyName,
      displayName: people.displayName,
      hidden: livePersonSettings.hideFromEventSearch,
    })
    .from(people)
    .leftJoin(livePersonSettings, eq(livePersonSettings.personId, people.id))
    .where(inArray(people.id, ids));
  return new Map(
    rows.map((row) => [
      row.id,
      {
        givenName: row.givenName,
        familyName: row.familyName,
        displayName: row.displayName,
        hidden: row.hidden ?? false,
      },
    ]),
  );
}

const namedIds = (rows: readonly StreamRow[]) =>
  rows.flatMap((row) =>
    row.invitedByPersonId
      ? [row.addedByPersonId, row.invitedByPersonId]
      : [row.addedByPersonId],
  );

const staleCutoff = (now: Date) =>
  new Date(now.getTime() - STREAM_POLICY.captureStaleMinutes * 60_000);
const deadCutoff = (now: Date) =>
  new Date(now.getTime() - STREAM_POLICY.captureDeadHours * 3_600_000);
const lastHeardSql = sql`coalesce(${liveMatchStreams.captureTouchedAt}, ${liveMatchStreams.createdAt})`;

/**
 * Ends, for good, cameras nobody heard from for six hours. (A camera quiet
 * for five minutes only READS as lost: nothing is written, so its next
 * touch brings it back.) The WHERE re-checks the row.
 */
async function writeDeadCaptures(
  transaction: LiveTx,
  dead: readonly StreamRow[],
  now: Date,
): Promise<void> {
  const cutoff = deadCutoff(now).toISOString();
  const sessions = new Set<string>();
  for (const row of dead) {
    const ended = await transaction
      .update(liveMatchStreams)
      .set({ status: "ended", endedAt: captureStaleAt(row), updatedAt: now })
      .where(
        and(
          eq(liveMatchStreams.id, row.id),
          eq(liveMatchStreams.status, "live"),
          sql`${lastHeardSql} <= ${cutoff}::timestamptz`,
        ),
      )
      .returning({ id: liveMatchStreams.id });
    if (ended.length === 0) continue;
    sessions.add(row.sessionId);
    await audit(
      transaction,
      { organizationId: row.organizationId, requestId: "stream-quiet", now },
      {
        action: "stream.ended",
        entityType: "live_match_stream",
        entityId: row.id,
        before: { status: "live" },
        after: { status: "ended", by: "quiet" },
        reason: `A Duna camera was not heard from for ${STREAM_POLICY.captureDeadHours} hours: its angle was marked ended.`,
      },
    );
  }
  for (const sessionId of sessions)
    await bumpRevision(transaction, sessionId, now);
}

/**
 * The rows as they read at `now`: a camera that went quiet is `lost` (read
 * only), one quiet for six hours is ended, and that ending is recorded:
 * inside the caller's transaction when there is one, else on its own. A
 * read never fails because that write did.
 */
async function settled(
  rows: StreamRow[],
  now: Date,
  transaction?: LiveTx,
): Promise<StreamRow[]> {
  const dead = rows.filter((row) => isDeadCapture(row, now));
  if (dead.length > 0) {
    if (transaction) {
      await writeDeadCaptures(transaction, dead, now);
    } else {
      try {
        await getTransactionalDatabase().transaction((own) =>
          writeDeadCaptures(own, dead, now),
        );
      } catch (error) {
        report(error, { event: "live.streams.quiet_end_failed" });
      }
    }
  }
  return settleStaleCaptures(rows, now);
}

async function rowsOfMatch(
  matchId: string,
  database: Database,
  now: Date,
  transaction?: LiveTx,
): Promise<StreamRow[]> {
  const rows: StreamRow[] = await database
    .select()
    .from(liveMatchStreams)
    .where(
      and(
        eq(liveMatchStreams.matchId, matchId),
        ne(liveMatchStreams.status, "removed"),
      ),
    );
  return settled(rows, now, transaction);
}

async function describeMatch(
  context: StreamContext,
  database: Database,
  now: Date,
  transaction?: LiveTx,
): Promise<LiveMatchStreams> {
  if (context.setting === "off") return { setting: "off", items: [] };
  const [rows, rules] = await Promise.all([
    rowsOfMatch(context.match.match.id, database, now, transaction),
    loadStreamHostRules(),
  ]);
  // A Fan stream is listed only while its adder holds Premium now (F20).
  const lapsed = await Promise.all(
    fanAdders(rows).map(async (personId) =>
      (await getDunaPlusEntitlement(personId, now)).active
        ? undefined
        : personId,
    ),
  );
  return {
    setting: context.setting,
    items: publicStreams({
      rows,
      setting: context.setting,
      rules,
      people: await peopleOf(namedIds(rows), database),
      fansWithoutPremium: new Set(
        lapsed.filter((id): id is string => Boolean(id)),
      ),
    }),
  };
}

/**
 * The SQL of a match's streams stamp: it moves when a stream is added,
 * ended, hidden or removed, when the event's setting changes, when the
 * allow-list changes and when a live Duna camera loses its signal, comes
 * back or has been quiet for good (so the poll that follows reads it so).
 * `m` is the `matches` row of the surrounding query.
 */
export const streamsStampSql = (now: Date = new Date()) => sql`
  (select count(*) from live_match_streams t where t.match_id = m.id) as stream_count,
  (select count(*) from live_match_streams t
    where t.match_id = m.id and t.source_kind = 'duna_capture' and t.status = 'live'
      and coalesce(t.capture_touched_at, t.created_at) <= ${staleCutoff(now).toISOString()}::timestamptz) as stream_stale,
  (select count(*) from live_match_streams t
    where t.match_id = m.id and t.source_kind = 'duna_capture' and t.status = 'live'
      and coalesce(t.capture_touched_at, t.created_at) <= ${deadCutoff(now).toISOString()}::timestamptz) as stream_dead,
  coalesce((select (extract(epoch from max(t.updated_at)) * 1000)::bigint
              from live_match_streams t where t.match_id = m.id), 0) as stream_at,
  coalesce((select e.community_streams from live_event_state e
             join divisions d on d.session_id = e.session_id
            where d.id = m.division_id), 'on') as stream_setting,
  coalesce((select (extract(epoch from max(h.updated_at)) * 1000)::bigint
              from stream_allowed_hosts h), 0) as stream_hosts_at`;

export const streamsStampOf = (row: Record<string, unknown>) =>
  [
    row.stream_count,
    row.stream_at,
    row.stream_setting,
    row.stream_hosts_at,
    row.stream_stale,
    row.stream_dead,
  ]
    .map((value) => String(value))
    .join(".");

/** The version of a match's streams, in one query. */
export async function loadStreamsVersion(
  matchId: string,
  now: Date = new Date(),
): Promise<string | undefined> {
  const result = await getDatabase().execute(sql`
    select ${streamsStampSql(now)} from matches m where m.id = ${matchId}::uuid limit 1`);
  const rows = (
    Array.isArray(result) ? result : (result as { rows: unknown[] }).rows
  ) as Record<string, unknown>[];
  return rows[0] ? streamsStampOf(rows[0]) : undefined;
}

/** A match's streams as anyone may see them. Rides on the match read too. */
export async function loadMatchStreams(input: {
  readonly matchId: string;
  readonly context?: StreamContext;
  readonly now?: Date;
}): Promise<LiveMatchStreams> {
  const database = getDatabase();
  const context =
    input.context ?? (await loadStreamContext(input.matchId, database));
  if (!context.visible)
    throw new LiveError("NOT_FOUND", "This match was not found.");
  return describeMatch(context, database, input.now ?? new Date());
}

export async function loadPublicMatchStreams(input: {
  readonly matchId: string;
  readonly version?: string;
  readonly now?: Date;
}) {
  const version = await loadStreamsVersion(input.matchId, input.now);
  if (!version) throw new LiveError("NOT_FOUND", "This match was not found.");
  if (input.version && input.version === version)
    return { changed: false as const, version };
  return {
    changed: true as const,
    version,
    streams: await loadMatchStreams({
      matchId: input.matchId,
      ...(input.now ? { now: input.now } : {}),
    }),
  };
}

const limits = () => ({
  perMatch: STREAM_POLICY.maximumPerMatch,
  perPerson: STREAM_POLICY.maximumLinksPerPersonPerMatch,
  labelMaximum: STREAM_POLICY.labelMaximum,
  reportsToHide: STREAM_POLICY.reportsToHide,
});

interface Standing {
  readonly context: StreamContext;
  readonly relation: StreamRelation;
  /** Staff with the event's write scope: uncapped, and may change any stream. */
  readonly moderator: boolean;
  readonly rows: StreamRow[];
  readonly refusal?: ReturnType<typeof attachRefusal>;
}

async function standingFor(
  actor: ApiActor,
  matchId: string,
  source: "link" | "duna_capture",
  now: Date,
  database: Database,
  invitedRelation?: Exclude<StreamRelation, "fan">,
  transaction?: LiveTx,
): Promise<Standing> {
  const context = await loadStreamContext(matchId, database);
  const moderator = await isStreamModerator(
    actor,
    context.match.organizationId,
    database,
  );
  const relation = moderator
    ? "club"
    : await relationFor(actor, context, database);
  if (!context.visible && relation !== "club")
    throw new LiveError("NOT_FOUND", "This match was not found.");
  const rows = await rowsOfMatch(matchId, database, now, transaction);
  const refusal = attachRefusal({
    setting: context.setting,
    relation,
    // Only a fan is asked for Premium: nobody else costs a lookup.
    premium:
      relation === "fan" && !invitedRelation
        ? await isPremium(actor.personId, now)
        : true,
    eventOpen: context.open,
    onMatch: rows.length,
    ownOfKind: rows.filter(
      (row) =>
        row.addedByPersonId === actor.personId && row.sourceKind === source,
    ).length,
    source,
    uncapped: moderator,
    ...(invitedRelation ? { invitedRelation } : {}),
  });
  return {
    context,
    relation,
    moderator,
    rows,
    ...(refusal ? { refusal } : {}),
  };
}

/** What a signed-in person may do with this match's streams. */
export async function loadStreamOptions(input: {
  readonly actor: ApiActor;
  readonly matchId: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const standing = await standingFor(
    input.actor,
    input.matchId,
    "link",
    input.now,
    database,
  );
  const [rules, reported] = await Promise.all([
    loadStreamHostRules(),
    database
      .select({ streamId: liveStreamReports.streamId })
      .from(liveStreamReports)
      .innerJoin(
        liveMatchStreams,
        eq(liveMatchStreams.id, liveStreamReports.streamId),
      )
      .where(
        and(
          eq(liveMatchStreams.matchId, input.matchId),
          eq(liveStreamReports.reporterPersonId, input.actor.personId),
        ),
      ),
  ]);
  return {
    setting: standing.context.setting,
    relation: standing.relation,
    allowed: !standing.refusal,
    ...(standing.refusal
      ? {
          refusal: standing.refusal,
          message: STREAM_REFUSALS[standing.refusal],
        }
      : {}),
    services: acceptedStreamServices(rules),
    limits: limits(),
    mine: standing.rows
      .filter((row) => row.addedByPersonId === input.actor.personId)
      .map((row) => row.id),
    reported: reported.map((row) => row.streamId),
    moderator: standing.moderator,
  };
}

type Refused = Extract<LiveStreamAdd, { added: false }>;

function refused(
  refusal: Exclude<Refused["refusal"], "link_refused">,
  rules: readonly StreamHostRule[],
): Refused {
  return {
    added: false,
    refusal,
    message: STREAM_REFUSALS[refusal],
    services: acceptedStreamServices(rules),
  };
}

function linkVerdict(
  url: string,
  rows: readonly StreamRow[],
  rules: readonly StreamHostRule[],
) {
  const verdict = isAllowedStreamHost(url.trim(), rules);
  if (!verdict.allowed) {
    return {
      refusal: {
        added: false as const,
        refusal: "link_refused" as const,
        linkReason: verdict.reason,
        message: verdict.message,
        services: acceptedStreamServices(rules),
      },
    };
  }
  // The same video twice, however the link was written.
  const same = (row: StreamRow) => {
    if (row.sourceKind !== "link") return false;
    if (row.linkUrl === verdict.url) return true;
    const other = isAllowedStreamHost(row.linkUrl, rules);
    return Boolean(
      verdict.embedUrl && other.allowed && other.embedUrl === verdict.embedUrl,
    );
  };
  if (rows.some(same)) return { refusal: refused("duplicate", rules) };
  return { verdict };
}

/** "Is this link accepted, and may I add it?", as the person types. */
export async function checkStreamLink(input: {
  readonly actor: ApiActor;
  readonly matchId: string;
  readonly url: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const [standing, rules] = await Promise.all([
    standingFor(input.actor, input.matchId, "link", input.now, database),
    loadStreamHostRules(),
  ]);
  const answer = (refusal: Refused) => ({
    accepted: false as const,
    refusal: refusal.refusal,
    ...(refusal.linkReason ? { linkReason: refusal.linkReason } : {}),
    message: refusal.message,
    services: refusal.services,
  });
  if (standing.refusal) return answer(refused(standing.refusal, rules));
  const checked = linkVerdict(input.url, standing.rows, rules);
  if (checked.refusal) return answer(checked.refusal);
  return {
    accepted: true as const,
    service: checked.verdict.service,
    mode: checked.verdict.mode,
  };
}

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const auditOf = (
  organizationId: string,
  actorPersonId: string,
  meta: WriteMeta,
) => ({
  organizationId,
  actorPersonId,
  requestId: meta.requestId,
  ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
  now: meta.now,
});

/** Locks the match row so two attaches cannot both pass a cap. */
async function lockMatch(transaction: LiveTx, matchId: string) {
  await transaction
    .select({ id: matches.id })
    .from(matches)
    .where(eq(matches.id, matchId))
    .for("update");
}

/**
 * Attach a stream to a match. The relation is decided here, never sent.
 * Answers `added: false` with a stable `refusal` and plain words when the
 * rules say no. `duna_capture` needs `trustedCapture` (see CAPTURE_PATH).
 */
export async function attachStream(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly matchId: string;
    readonly source: LiveStreamSource;
    readonly label?: string;
    readonly trustedCapture?: TrustedCapture;
  },
): Promise<LiveStreamAdd> {
  const rules = await loadStreamHostRules();
  if (
    input.source.kind === "duna_capture" &&
    input.trustedCapture !== CAPTURE_PATH
  ) {
    return refused("capture_not_available", rules);
  }
  const source = input.source;
  return getTransactionalDatabase().transaction(async (transaction) => {
    const database = reader(transaction);
    await lockMatch(transaction, input.matchId);

    // A second camera joining with a token takes the minter's standing.
    let token: typeof liveStreamJoinTokens.$inferSelect | undefined;
    if (source.kind === "duna_capture" && source.joinToken) {
      [token] = await transaction
        .select()
        .from(liveStreamJoinTokens)
        .where(
          and(
            eq(liveStreamJoinTokens.tokenHash, hashToken(source.joinToken)),
            eq(liveStreamJoinTokens.matchId, input.matchId),
            isNull(liveStreamJoinTokens.revokedAt),
            gt(liveStreamJoinTokens.expiresAt, input.now),
          ),
        )
        .limit(1);
      if (!token) return refused("join_token_invalid", rules);
    }
    const invitedRelation =
      token && token.mintedByPersonId !== input.actor.personId
        ? (token.relation as Exclude<StreamRelation, "fan">)
        : undefined;

    const standing = await standingFor(
      input.actor,
      input.matchId,
      source.kind,
      input.now,
      database,
      invitedRelation,
      transaction,
    );
    if (standing.refusal) return refused(standing.refusal, rules);
    const context = standing.context;

    let values: Pick<
      typeof liveMatchStreams.$inferInsert,
      | "linkUrl"
      | "linkHost"
      | "captureRef"
      | "captureLiveInputRef"
      | "deviceLabel"
      | "invitedByPersonId"
      | "invitedRelation"
      | "joinTokenId"
    >;
    if (source.kind === "link") {
      const checked = linkVerdict(source.url, standing.rows, rules);
      if (checked.refusal) return checked.refusal;
      values = {
        linkUrl: checked.verdict.url,
        linkHost: checked.verdict.host,
      };
    } else {
      if (
        invitedRelation &&
        context.match.junior &&
        input.actor.ageBand !== "adult"
      )
        return refused("adult_required", rules);
      const [video] = await transaction
        .select({ ownerPersonId: videos.ownerPersonId })
        .from(videos)
        .where(eq(videos.id, source.videoId))
        .limit(1);
      if (!video || video.ownerPersonId !== input.actor.personId)
        return refused("capture_not_yours", rules);
      if (
        standing.rows.some(
          (row) =>
            row.sourceKind === "duna_capture" &&
            row.captureRef === source.videoId,
        )
      )
        return refused("duplicate", rules);
      values = {
        captureRef: source.videoId,
        captureLiveInputRef: source.liveInputId ?? null,
        deviceLabel: cleanStreamLabel(source.deviceLabel),
        ...(invitedRelation && token
          ? {
              invitedByPersonId: token.mintedByPersonId,
              invitedRelation,
              joinTokenId: token.id,
            }
          : {}),
      };
    }

    const [row] = await transaction
      .insert(liveMatchStreams)
      .values({
        organizationId: context.match.organizationId,
        sessionId: context.match.sessionId,
        matchId: input.matchId,
        addedByPersonId: input.actor.personId,
        relation: standing.relation,
        sourceKind: source.kind,
        label: cleanStreamLabel(input.label),
        status: "live",
        createdAt: input.now,
        updatedAt: input.now,
        ...values,
      })
      .returning();
    if (!row) throw new LiveError("CONFLICT", "The stream was not added.");
    if (token && invitedRelation) {
      await transaction
        .update(liveStreamJoinTokens)
        .set({ uses: sql`${liveStreamJoinTokens.uses} + 1` })
        .where(eq(liveStreamJoinTokens.id, token.id));
    }
    await audit(
      transaction,
      auditOf(context.match.organizationId, input.actor.personId, input),
      {
        action: "stream.added",
        entityType: "live_match_stream",
        entityId: row.id,
        after: {
          matchId: row.matchId,
          relation: row.relation,
          sourceKind: row.sourceKind,
          linkHost: row.linkHost,
          invitedRelation: row.invitedRelation,
        },
        reason:
          row.sourceKind === "link"
            ? `A person added a stream link to a match as ${row.relation}.`
            : `A person attached a Duna camera to a match as ${row.invitedRelation ? `invited by ${row.invitedRelation}` : row.relation}.`,
      },
    );
    await bumpRevision(transaction, context.match.sessionId, input.now);
    const streams = await describeMatch(
      context,
      database,
      input.now,
      transaction,
    );
    const stream = streams.items.find((item) => item.id === row.id);
    if (!stream) throw new LiveError("CONFLICT", "The stream was not added.");
    return { added: true as const, stream, streams };
  });
}

async function ownedStream(transaction: LiveTx, streamId: string) {
  const [row] = await transaction
    .select()
    .from(liveMatchStreams)
    .where(eq(liveMatchStreams.id, streamId))
    .for("update")
    .limit(1);
  if (!row) throw new LiveError("NOT_FOUND", "This stream was not found.");
  return row;
}

/** The person who added it, or club staff with the event's write scope. */
async function mayChange(
  actor: ApiActor,
  row: StreamRow,
  database: Database,
): Promise<"own" | "club"> {
  if (await isStreamModerator(actor, row.organizationId, database))
    return "club";
  if (row.addedByPersonId === actor.personId) return "own";
  // Another person's stream looks like a missing one.
  throw new LiveError("NOT_FOUND", "This stream was not found.");
}

async function closeReports(
  transaction: LiveTx,
  streamId: string,
  resolution: "kept" | "removed",
  personId: string,
  now: Date,
): Promise<number> {
  const closed = await transaction
    .update(liveStreamReports)
    .set({ resolution, resolvedAt: now, resolvedByPersonId: personId })
    .where(
      and(
        eq(liveStreamReports.streamId, streamId),
        isNull(liveStreamReports.resolvedAt),
      ),
    )
    .returning({ id: liveStreamReports.id });
  return closed.length;
}

/** "This stream has ended": it stays on the match as a recording link. */
export async function endStream(
  input: WriteMeta & { readonly actor: ApiActor; readonly streamId: string },
) {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const row = await ownedStream(transaction, input.streamId);
    await mayChange(input.actor, row, reader(transaction));
    if (row.status !== "live") return { status: row.status as "ended" };
    await transaction
      .update(liveMatchStreams)
      .set({ status: "ended", endedAt: input.now, updatedAt: input.now })
      .where(eq(liveMatchStreams.id, row.id));
    await audit(
      transaction,
      auditOf(row.organizationId, input.actor.personId, input),
      {
        action: "stream.ended",
        entityType: "live_match_stream",
        entityId: row.id,
        before: { status: "live" },
        after: { status: "ended" },
        reason: "A person marked a stream as ended.",
      },
    );
    await bumpRevision(transaction, row.sessionId, input.now);
    return { status: "ended" as const };
  });
}

/** Remove a stream: your own, or any stream of the event for the club. */
export async function removeStream(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly streamId: string;
    /** From HQ: the club the caller is working in must own the event. */
    readonly organizationId?: string;
  },
) {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const row = await ownedStream(transaction, input.streamId);
    if (input.organizationId && row.organizationId !== input.organizationId)
      throw new LiveError("NOT_FOUND", "This stream was not found.");
    const as = await mayChange(input.actor, row, reader(transaction));
    if (row.status === "removed") return { removed: true };
    await transaction
      .update(liveMatchStreams)
      .set({
        status: "removed",
        removedAt: input.now,
        removedByPersonId: input.actor.personId,
        updatedAt: input.now,
      })
      .where(eq(liveMatchStreams.id, row.id));
    await closeReports(
      transaction,
      row.id,
      "removed",
      input.actor.personId,
      input.now,
    );
    await audit(
      transaction,
      auditOf(row.organizationId, input.actor.personId, input),
      {
        action: "stream.removed",
        entityType: "live_match_stream",
        entityId: row.id,
        before: { status: row.status },
        after: { status: "removed", by: as },
        reason:
          as === "club"
            ? "The club removed a stream from a match."
            : "A person removed their own stream from a match.",
      },
    );
    await bumpRevision(transaction, row.sessionId, input.now);
    return { removed: true };
  });
}

/**
 * "Report this stream": any signed-in viewer, once per stream. It goes to
 * the club's desk; enough different viewers hide the stream until the club
 * keeps or removes it. The reason is one of a fixed list: no text.
 */
export async function reportStream(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly streamId: string;
    readonly reason: StreamReportReason;
  },
) {
  const outcome = await getTransactionalDatabase().transaction(
    async (transaction) => {
      const row = await ownedStream(transaction, input.streamId);
      const setting = await settingOf(row.sessionId, reader(transaction));
      const moderator = await isStreamModerator(
        input.actor,
        row.organizationId,
        reader(transaction),
      );
      if (row.status === "removed" || (!moderator && setting === "off"))
        throw new LiveError("NOT_FOUND", "This stream was not found.");
      if (row.addedByPersonId === input.actor.personId) {
        throw new LiveError(
          "PRECONDITION_FAILED",
          "This is your own stream: remove it instead of reporting it.",
        );
      }
      const inserted = await transaction
        .insert(liveStreamReports)
        .values({
          streamId: row.id,
          organizationId: row.organizationId,
          sessionId: row.sessionId,
          reporterPersonId: input.actor.personId,
          reason: input.reason,
          createdAt: input.now,
        })
        .onConflictDoNothing()
        .returning({ id: liveStreamReports.id });
      if (inserted.length === 0)
        return { answer: { reported: true, hidden: Boolean(row.hiddenAt) } };
      const [open] = await transaction
        .select({ count: sql<number>`count(*)::int` })
        .from(liveStreamReports)
        .where(
          and(
            eq(liveStreamReports.streamId, row.id),
            isNull(liveStreamReports.resolvedAt),
          ),
        );
      const hide =
        !row.hiddenAt && (open?.count ?? 0) >= STREAM_POLICY.reportsToHide;
      // Every report touches the row so the desk's poll sees it.
      await transaction
        .update(liveMatchStreams)
        .set({ ...(hide ? { hiddenAt: input.now } : {}), updatedAt: input.now })
        .where(eq(liveMatchStreams.id, row.id));
      await audit(
        transaction,
        auditOf(row.organizationId, input.actor.personId, input),
        {
          action: hide ? "stream.hidden_by_reports" : "stream.reported",
          entityType: "live_match_stream",
          entityId: row.id,
          after: { reason: input.reason, open: open?.count ?? 0, hidden: hide },
          reason: hide
            ? "Enough viewers reported a stream: it is hidden until the club reviews it."
            : "A viewer reported a stream to the club.",
        },
      );
      await bumpRevision(transaction, row.sessionId, input.now);
      return {
        answer: { reported: true, hidden: hide || Boolean(row.hiddenAt) },
        tell: { row, hide },
      };
    },
  );
  if (outcome.tell) {
    await tellDesk({
      ...outcome.tell,
      reporterPersonId: input.actor.personId,
      now: input.now,
    });
  }
  return outcome.answer;
}

/** The event's desk staff: active members of the club who can change the event. */
export async function deskStaffOf(organizationId: string): Promise<string[]> {
  const rows = await getDatabase()
    .select({
      personId: organizationMemberships.personId,
      role: organizationMemberships.role,
      scopes: organizationMemberships.scopes,
    })
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.active, true),
      ),
    );
  return [
    ...new Set(
      rows
        .filter((row) =>
          holds(
            [...scopesForRoles([row.role as PersonRole]), ...row.scopes],
            "sessions:write",
          ),
        )
        .map((row) => row.personId),
    ),
  ];
}

/**
 * Tell the desk about a reported stream: one notice per stream however many
 * people report it, and a second when the reports hide it. The notice names
 * the match and the court only. The reporter is told nothing more than the
 * answer to their own request. A notice that fails never undoes the report.
 */
async function tellDesk(input: {
  readonly row: StreamRow;
  readonly hide: boolean;
  readonly reporterPersonId: string;
  readonly now: Date;
}): Promise<void> {
  try {
    const staff = (await deskStaffOf(input.row.organizationId)).filter(
      (personId) => personId !== input.reporterPersonId,
    );
    if (staff.length === 0) return;
    const queue = (trigger: "stream-reported" | "stream-hidden") =>
      queueLiveNotices({
        organizationId: input.row.organizationId,
        sessionId: input.row.sessionId,
        trigger,
        matchId: input.row.matchId,
        dedupeKey: `${trigger}:${input.row.id}`,
        playerIds: staff,
        now: input.now,
      });
    const queued =
      (await queue("stream-reported")) +
      (input.hide ? await queue("stream-hidden") : 0);
    if (queued > 0) await deliverQuietly(input.row.sessionId, input.now);
  } catch (error) {
    report(error, { event: "live.streams.report_notice_failed" });
  }
}

// --- The club -----------------------------------------------------------------

function operatorStream(
  row: StreamRow,
  setting: StreamSetting,
  rules: readonly StreamHostRule[],
  names: ReadonlyMap<string, StreamPerson>,
  reports: readonly { reason: string; createdAt: Date }[],
): LiveOperatorStream {
  const playing = streamPlay(row, rules);
  const relation = standingRelation(row);
  const reasons = new Map<string, number>();
  for (const report of reports)
    reasons.set(report.reason, (reasons.get(report.reason) ?? 0) + 1);
  const latest = reports.reduce<Date | undefined>(
    (max, report) => (!max || report.createdAt > max ? report.createdAt : max),
    undefined,
  );
  return {
    id: row.id,
    matchId: row.matchId,
    source: row.sourceKind as "link" | "duna_capture",
    relation,
    fan: relation === "fan",
    invited: Boolean(row.invitedByPersonId),
    byline: bylineOf(row, names, "staff"),
    addedBy: {
      personId: row.addedByPersonId,
      name: names.get(row.addedByPersonId)?.displayName ?? "A Duna member",
    },
    ...(row.invitedByPersonId
      ? {
          invitedBy: {
            personId: row.invitedByPersonId,
            name:
              names.get(row.invitedByPersonId)?.displayName ?? "A Duna member",
          },
        }
      : {}),
    ...(playing?.service ? { service: playing.service } : {}),
    ...(row.linkUrl ? { link: row.linkUrl } : {}),
    ...(row.captureRef ? { videoId: row.captureRef } : {}),
    ...(row.label ? { label: row.label } : {}),
    ...(row.deviceLabel ? { deviceLabel: row.deviceLabel } : {}),
    status: row.status as "live" | "lost" | "ended" | "removed",
    hidden: Boolean(row.hiddenAt),
    serviceAccepted: Boolean(playing),
    showing: Boolean(playing) && streamShows(row, setting),
    addedAt: row.createdAt.toISOString(),
    ...(row.endedAt ? { endedAt: row.endedAt.toISOString() } : {}),
    ...(row.removedAt ? { removedAt: row.removedAt.toISOString() } : {}),
    reports: {
      open: reports.length,
      reasons: [...reasons].map(([reason, count]) => ({
        reason: reason as StreamReportReason,
        count,
      })),
      ...(latest ? { latestAt: latest.toISOString() } : {}),
    },
    ...(playing ? { play: playing.play } : {}),
  };
}

/** The desk: every stream of the event with who added it, and the reports. */
export async function loadEventStreams(input: {
  readonly sessionId: string;
  readonly now?: Date;
}) {
  const database = getDatabase();
  const [setting, stored, reportRows, rules] = await Promise.all([
    settingOf(input.sessionId, database),
    database
      .select()
      .from(liveMatchStreams)
      .where(
        and(
          eq(liveMatchStreams.sessionId, input.sessionId),
          ne(liveMatchStreams.status, "removed"),
        ),
      ) as Promise<StreamRow[]>,
    database
      .select({
        streamId: liveStreamReports.streamId,
        reason: liveStreamReports.reason,
        createdAt: liveStreamReports.createdAt,
      })
      .from(liveStreamReports)
      .where(
        and(
          eq(liveStreamReports.sessionId, input.sessionId),
          isNull(liveStreamReports.resolvedAt),
        ),
      ),
    loadStreamHostRules(),
  ]);
  const rows = await settled(stored, input.now ?? new Date());
  const names = await peopleOf(namedIds(rows), database);
  const described = orderStreams(rows).map((row) =>
    operatorStream(
      row,
      setting,
      rules,
      names,
      reportRows.filter((report) => report.streamId === row.id),
    ),
  );
  const byMatch = new Map<string, LiveOperatorStream[]>();
  for (const stream of described)
    byMatch.set(stream.matchId, [
      ...(byMatch.get(stream.matchId) ?? []),
      stream,
    ]);
  return {
    setting,
    services: acceptedStreamServices(rules),
    limits: limits(),
    matches: [...byMatch].map(([matchId, streams]) => ({ matchId, streams })),
    reports: described
      .filter((stream) => stream.reports.open > 0)
      .sort(
        (a, b) =>
          Number(b.hidden) - Number(a.hidden) ||
          b.reports.open - a.reports.open ||
          (b.reports.latestAt ?? "").localeCompare(a.reports.latestAt ?? ""),
      ),
  };
}

/** The event's community-streams setting: on, club only, or off. */
export async function setCommunityStreams(
  input: WriteMeta & {
    readonly organizationId: string;
    readonly actorPersonId: string;
    readonly sessionId: string;
    readonly setting: StreamSetting;
  },
): Promise<{ readonly setting: StreamSetting }> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const before = await settingOf(input.sessionId, reader(transaction));
    if (before === input.setting) return { setting: input.setting };
    await transaction
      .insert(liveEventState)
      .values({
        sessionId: input.sessionId,
        communityStreams: input.setting,
        updatedByPersonId: input.actorPersonId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: liveEventState.sessionId,
        set: {
          communityStreams: input.setting,
          updatedByPersonId: input.actorPersonId,
          updatedAt: input.now,
        },
      });
    await audit(
      transaction,
      auditOf(input.organizationId, input.actorPersonId, input),
      {
        action: "event.community_streams_changed",
        entityType: "session",
        entityId: input.sessionId,
        before: { setting: before },
        after: { setting: input.setting },
        reason: "A person changed who may add streams at this event.",
      },
    );
    await bumpRevision(transaction, input.sessionId, input.now);
    return { setting: input.setting };
  });
}

/** The reports queue: keep the stream (it shows again) or remove it. */
export async function resolveStreamReports(
  input: WriteMeta & {
    readonly actor: ApiActor;
    readonly organizationId: string;
    readonly streamId: string;
    readonly decision: "keep" | "remove";
  },
) {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const row = await ownedStream(transaction, input.streamId);
    if (row.organizationId !== input.organizationId)
      throw new LiveError("NOT_FOUND", "This stream was not found.");
    const removing = input.decision === "remove" && row.status !== "removed";
    const resolved = await closeReports(
      transaction,
      row.id,
      input.decision === "keep" ? "kept" : "removed",
      input.actor.personId,
      input.now,
    );
    const status = removing ? "removed" : row.status;
    if (removing || row.hiddenAt || resolved > 0) {
      await transaction
        .update(liveMatchStreams)
        .set({
          ...(removing
            ? {
                status: "removed",
                removedAt: input.now,
                removedByPersonId: input.actor.personId,
              }
            : { hiddenAt: null }),
          updatedAt: input.now,
        })
        .where(eq(liveMatchStreams.id, row.id));
      await audit(
        transaction,
        auditOf(row.organizationId, input.actor.personId, input),
        {
          action: removing ? "stream.removed" : "stream.reports_kept",
          entityType: "live_match_stream",
          entityId: row.id,
          before: { status: row.status, hidden: Boolean(row.hiddenAt) },
          after: { status, hidden: false, reportsClosed: resolved },
          reason: removing
            ? "The club removed a reported stream."
            : "The club reviewed a reported stream and kept it.",
        },
      );
      await bumpRevision(transaction, row.sessionId, input.now);
    }
    return {
      status: status as "live" | "ended" | "removed",
      hidden: removing ? Boolean(row.hiddenAt) : false,
      resolved,
    };
  });
}

// --- The recorder's touch -----------------------------------------------------

/**
 * "This camera is still filming." The recorder calls it every 60 seconds
 * for the video it attached with `attachStream`. Server code only
 * (`trustedCapture: CAPTURE_PATH`, as for attaching). One statement: it
 * moves neither `updatedAt` nor the event's change counter, and writes no
 * audit row.
 *
 * A live camera not touched for STREAM_POLICY.captureStaleMinutes READS as
 * `lost` ("Camera lost signal"); nothing is written, so the next touch from
 * the same person and video makes it live again (no signal at a beach is
 * common). Only three things stop a touch from working, and each answers
 * `touched: false`: the angle was marked `ended` (by its owner, the club or
 * the upload), it was `removed`, or it was quiet for
 * STREAM_POLICY.captureDeadHours and is `ended` for good. `none`: this
 * person has no camera on a match for that video.
 */
export async function touchStream(input: {
  readonly actor: Pick<ApiActor, "personId">;
  /** The `videos` row the camera was attached with. */
  readonly videoId: string;
  readonly now: Date;
  readonly trustedCapture: TrustedCapture;
}): Promise<{
  readonly touched: boolean;
  readonly status: "live" | "ended" | "removed" | "none";
}> {
  if (input.trustedCapture !== CAPTURE_PATH)
    throw new LiveError("FORBIDDEN", "This is not available from here.");
  const mine = and(
    eq(liveMatchStreams.sourceKind, "duna_capture"),
    eq(liveMatchStreams.captureRef, input.videoId),
    eq(liveMatchStreams.addedByPersonId, input.actor.personId),
  );
  const touched = await getTransactionalDatabase()
    .update(liveMatchStreams)
    .set({ captureTouchedAt: input.now })
    .where(
      and(
        mine,
        eq(liveMatchStreams.status, "live"),
        sql`${lastHeardSql} > ${deadCutoff(input.now).toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: liveMatchStreams.id });
  if (touched.length > 0) return { touched: true, status: "live" };
  const stored: StreamRow[] = await getDatabase()
    .select()
    .from(liveMatchStreams)
    .where(mine)
    .orderBy(desc(liveMatchStreams.createdAt));
  // A camera quiet for six hours is ended here, by the write that noticed.
  const rows = await settled(stored, input.now);
  const row =
    rows.find((candidate) => candidate.status !== "removed") ?? rows[0];
  if (!row) return { touched: false, status: "none" };
  return {
    touched: false,
    status: row.status === "removed" ? "removed" : "ended",
  };
}

// --- Second-camera join tokens ---------------------------------------------

type TokenRow = typeof liveStreamJoinTokens.$inferSelect;

function describeToken(
  row: TokenRow,
  names: ReadonlyMap<string, StreamPerson>,
  viewerId: string,
  now: Date,
) {
  return {
    id: row.id,
    matchId: row.matchId,
    relation: row.relation as Exclude<StreamRelation, "fan">,
    mintedByName: names.get(row.mintedByPersonId)?.displayName ?? "A member",
    mine: row.mintedByPersonId === viewerId,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    open: !row.revokedAt && row.expiresAt > now,
    ...(row.revokedAt ? { revokedAt: row.revokedAt.toISOString() } : {}),
    uses: row.uses,
  };
}

/**
 * Mint a second-camera join token for one match. Only a person who may add
 * a stream as the club, a player or a guardian: never a fan. The secret is
 * returned once and only its hash is stored. It lets another signed-in
 * person attach a `duna_capture` stream to THIS match with the minter's
 * standing; it grants nothing else.
 */
export async function mintJoinToken(
  input: WriteMeta & { readonly actor: ApiActor; readonly matchId: string },
) {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const database = reader(transaction);
    await lockMatch(transaction, input.matchId);
    const context = await loadStreamContext(input.matchId, database);
    // Minting as the club is moderation; other staff mint only as a
    // player or a guardian of one.
    const relation = await relationFor(
      input.actor,
      context,
      database,
      "moderates",
    );
    if (
      !context.visible &&
      !(await isStreamStaff(
        input.actor,
        context.match.organizationId,
        database,
      ))
    )
      throw new LiveError("NOT_FOUND", "This match was not found.");
    const refuse = (
      refusal:
        | "streams_off"
        | "club_only"
        | "event_not_open"
        | "not_allowed"
        | "token_limit",
      message: string,
    ) => ({ minted: false as const, refusal, message });
    if (!context.open)
      return refuse("event_not_open", STREAM_REFUSALS.event_not_open);
    if (context.setting === "off")
      return refuse("streams_off", STREAM_REFUSALS.streams_off);
    if (context.setting === "club_only" && relation !== "club")
      return refuse("club_only", STREAM_REFUSALS.club_only);
    if (relation === "fan") {
      return refuse(
        "not_allowed",
        "Only the club, a player in this match or a player's guardian can invite a second camera.",
      );
    }
    const open = await transaction
      .select({ id: liveStreamJoinTokens.id })
      .from(liveStreamJoinTokens)
      .where(
        and(
          eq(liveStreamJoinTokens.matchId, input.matchId),
          eq(liveStreamJoinTokens.mintedByPersonId, input.actor.personId),
          isNull(liveStreamJoinTokens.revokedAt),
          gt(liveStreamJoinTokens.expiresAt, input.now),
        ),
      );
    if (open.length >= STREAM_POLICY.maximumJoinTokensPerPersonPerMatch) {
      return refuse(
        "token_limit",
        `You already have ${STREAM_POLICY.maximumJoinTokensPerPersonPerMatch} second-camera codes open for this match. Withdraw one, or wait for one to expire.`,
      );
    }
    const token = randomBytes(32).toString("base64url");
    const [row] = await transaction
      .insert(liveStreamJoinTokens)
      .values({
        organizationId: context.match.organizationId,
        sessionId: context.match.sessionId,
        matchId: input.matchId,
        mintedByPersonId: input.actor.personId,
        relation,
        tokenHash: hashToken(token),
        expiresAt: new Date(
          input.now.getTime() + STREAM_POLICY.joinTokenMinutes * 60_000,
        ),
        createdAt: input.now,
      })
      .returning();
    if (!row) throw new LiveError("CONFLICT", "The code was not created.");
    await audit(
      transaction,
      auditOf(context.match.organizationId, input.actor.personId, input),
      {
        action: "stream.join_token_minted",
        entityType: "live_stream_join_token",
        entityId: row.id,
        after: { matchId: row.matchId, relation, expiresAt: row.expiresAt },
        reason: "A person created a second-camera code for a match.",
      },
    );
    return {
      minted: true as const,
      token,
      joinToken: describeToken(
        row,
        await peopleOf([row.mintedByPersonId], database),
        input.actor.personId,
        input.now,
      ),
    };
  });
}

/** Withdraw a code: the person who minted it, or the club. */
export async function revokeJoinToken(
  input: WriteMeta & { readonly actor: ApiActor; readonly tokenId: string },
) {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const [row] = await transaction
      .select()
      .from(liveStreamJoinTokens)
      .where(eq(liveStreamJoinTokens.id, input.tokenId))
      .for("update")
      .limit(1);
    const allowed =
      row &&
      (row.mintedByPersonId === input.actor.personId ||
        (await isStreamModerator(
          input.actor,
          row.organizationId,
          reader(transaction),
        )));
    if (!row || !allowed)
      throw new LiveError("NOT_FOUND", "This code was not found.");
    if (row.revokedAt) return { revoked: true };
    await transaction
      .update(liveStreamJoinTokens)
      .set({ revokedAt: input.now, revokedByPersonId: input.actor.personId })
      .where(eq(liveStreamJoinTokens.id, row.id));
    await audit(
      transaction,
      auditOf(row.organizationId, input.actor.personId, input),
      {
        action: "stream.join_token_revoked",
        entityType: "live_stream_join_token",
        entityId: row.id,
        reason: "A person withdrew a second-camera code.",
      },
    );
    return { revoked: true };
  });
}

/** My codes for a match; the club sees every code for it. Never the secret. */
export async function listJoinTokens(input: {
  readonly actor: ApiActor;
  readonly matchId: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const context = await loadStreamContext(input.matchId, database);
  const moderator = await isStreamModerator(
    input.actor,
    context.match.organizationId,
    database,
  );
  const rows = await database
    .select()
    .from(liveStreamJoinTokens)
    .where(
      and(
        eq(liveStreamJoinTokens.matchId, input.matchId),
        ...(moderator
          ? []
          : [eq(liveStreamJoinTokens.mintedByPersonId, input.actor.personId)]),
      ),
    )
    .orderBy(desc(liveStreamJoinTokens.createdAt))
    .limit(50);
  const names = await peopleOf(
    rows.map((row) => row.mintedByPersonId),
    database,
  );
  return {
    items: rows.map((row) =>
      describeToken(row, names, input.actor.personId, input.now),
    ),
    limits: {
      minutes: STREAM_POLICY.joinTokenMinutes,
      perPerson: STREAM_POLICY.maximumJoinTokensPerPersonPerMatch,
    },
  };
}
