/**
 * Duna Live: notices that actually send.
 *
 * A trigger queues one `live_notifications` row per person (the players, the
 * verified guardians of any junior among them, and for some triggers the
 * people following the team), once: the unique (person, dedupe key) makes a
 * repeat a no-op. `deliverLiveNotices` then sends each queued row through
 * the Expo push path, by the Concierge rules, and records the outcome:
 * sent, skipped (with the reason), or "not configured" when push has no
 * production values. Nothing is delayed and nothing pretends to have sent.
 *
 * Rows and logs hold ids, a trigger and an outcome: no text, no names, no
 * destinations.
 */
import {
  conciergeOrganizationMutes,
  getDatabase,
  liveFinalResults,
  liveNotifications,
  liveResultCorrections,
  liveTeamFollows,
  messages,
  messagingBlocks,
  messagingPushDevices,
  people,
  personChannelPreferences,
  workflowJobs,
} from "@duna/db";
import { matchesAheadOnCourt } from "@duna/league-engine";
import { log, report, withProviderCall } from "@duna/observability";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { DEMO_SKIP_REASON, isDemoOrganization } from "../../demo-workspaces";
import { isFeatureEnabled } from "../../feature-flag-evaluator";
import {
  sendExpoPushMessages,
  type ExpoPushMessage,
} from "../../messaging-notifications";
import { providerStatus } from "../../provider-readiness";
import { canonicalPublicWebUrl } from "../../public-web-url";
import { isWithinQuietHours } from "../concierge/channel-choice";
import { verifiedGuardiansOf } from "./courts";
import { loadLiveEvent } from "./load";
import {
  cardContext,
  deskIndex,
  matchCard,
  ordinal,
  personName,
  playersOfMatch,
  resolveEvent,
  teamPath,
  type ResolvedDivision,
} from "./model";
import {
  STAFF_TRIGGERS,
  decideLiveNotice,
  liveNoticeCopy,
  type LiveNoticeFacts,
  type LiveNoticeTrigger,
} from "./notice-copy";
import {
  LIVE_POLICY,
  type LiveCorrectionEffect,
  type LiveEvent,
} from "./types";

/** What the newer notices are built from, loaded once per delivery. */
interface NoticeExtras {
  readonly corrections: ReadonlyMap<
    string,
    typeof liveResultCorrections.$inferSelect
  >;
  /** `${version}:${divisionId}:${teamId}` to the stored placing. */
  readonly placings: ReadonlyMap<string, { place: number; tied: boolean }>;
}

export interface NoticeSummary {
  readonly sent: number;
  readonly notConfigured: number;
  readonly skipped: number;
}

const EMPTY: NoticeSummary = { sent: 0, notConfigured: 0, skipped: 0 };
/** A notice not sent within this time is recorded as expired. */
const NOTICE_LIFETIME_MS = 20 * 60_000;
export const LIVE_DELIVER_JOB = "live.deliver-notices";

/** Queue one notice per person. Returns how many rows are new. */
export async function queueLiveNotices(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly trigger: LiveNoticeTrigger;
  readonly matchId?: string;
  /** Names what this notice is about, so the same thing is never sent twice. */
  readonly dedupeKey: string;
  readonly playerIds: readonly string[];
  /** Also tell the signed-in people following these teams. */
  readonly followersOfTeamIds?: readonly string[];
  readonly now: Date;
}): Promise<number> {
  const database = getDatabase();
  const playerIds = [...new Set(input.playerIds)];
  const minors = playerIds.length
    ? await database
        .select({ id: people.id })
        .from(people)
        .where(and(inArray(people.id, playerIds), eq(people.isMinor, true)))
    : [];
  const guardians = await verifiedGuardiansOf(minors.map((row) => row.id));
  const followers = input.followersOfTeamIds?.length
    ? await database
        .select({ personId: liveTeamFollows.personId })
        .from(liveTeamFollows)
        .where(
          and(
            eq(liveTeamFollows.sessionId, input.sessionId),
            inArray(liveTeamFollows.teamId, [...input.followersOfTeamIds]),
          ),
        )
    : [];
  const rows = new Map<string, { guardianOfPersonId?: string }>();
  for (const personId of playerIds) rows.set(personId, {});
  for (const guardian of guardians) {
    if (!rows.has(guardian.guardianId))
      rows.set(guardian.guardianId, { guardianOfPersonId: guardian.minorId });
  }
  for (const follower of followers) {
    if (!rows.has(follower.personId)) rows.set(follower.personId, {});
  }
  if (rows.size === 0) return 0;
  const inserted = await database
    .insert(liveNotifications)
    .values(
      [...rows].map(([personId, row]) => ({
        organizationId: input.organizationId,
        sessionId: input.sessionId,
        personId,
        guardianOfPersonId: row.guardianOfPersonId,
        matchId: input.matchId,
        trigger: input.trigger,
        dedupeKey: input.dedupeKey.slice(0, 192),
        status: "queued",
        createdAt: input.now,
        updatedAt: input.now,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: liveNotifications.id });
  return inserted.length;
}

function clock(
  value: string | undefined,
  timezone: string,
): string | undefined {
  if (!value) return undefined;
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    }).format(new Date(value));
  } catch {
    return undefined;
  }
}

/** The facts of one notice, from the event as it stands now. */
function factsFor(
  event: LiveEvent,
  resolved: readonly ResolvedDivision[],
  row: typeof liveNotifications.$inferSelect,
  followedTeamIds: ReadonlySet<string>,
  extras: NoticeExtras,
): LiveNoticeFacts {
  const trigger = row.trigger as LiveNoticeTrigger;
  const junior = row.guardianOfPersonId
    ? event.people[row.guardianOfPersonId]
    : undefined;
  const base = {
    trigger,
    eventTitle: event.session.title,
    ...(junior ? { forName: personName(junior, "player").split(" ")[0] } : {}),
  };
  if (trigger === "final-placing") {
    // `final-placing:<version>:<divisionId>`
    const [, version, divisionId] = row.dedupeKey.split(":");
    const division = resolved.find(
      (candidate) => candidate.division.id === divisionId,
    );
    const subject = row.guardianOfPersonId ?? row.personId;
    const team = division?.division.teams.find((candidate) =>
      candidate.memberIds.includes(subject),
    );
    const placing = team
      ? extras.placings.get(`${version}:${divisionId}:${team.id}`)
      : undefined;
    return {
      ...base,
      ...(placing && division
        ? { placing: { ...placing, division: division.division.name } }
        : {}),
    };
  }
  const rd = row.matchId
    ? resolved.find((candidate) =>
        candidate.division.matches.some((match) => match.id === row.matchId),
      )
    : undefined;
  const match = rd?.division.matches.find((m) => m.id === row.matchId);
  if (trigger === "result-corrected") {
    return {
      ...base,
      ...correctionFacts(event, resolved, row, followedTeamIds, extras),
    };
  }
  if (!rd || !match) return base;
  const context = cardContext(event, "player");
  const card = matchCard(context, rd, match);
  const subjectId = row.guardianOfPersonId ?? row.personId;
  const players = playersOfMatch(rd, match);
  const ownTeamId = players.find((p) => p.personId === subjectId)?.teamId;
  const followedTeamId = ownTeamId
    ? undefined
    : [...new Set(players.map((p) => p.teamId))].find((teamId) =>
        followedTeamIds.has(teamId),
      );
  const teamId = ownTeamId ?? followedTeamId;
  const names =
    card.sideA.team && card.sideB.team
      ? ([card.sideA.team.name, card.sideB.team.name] as const)
      : undefined;
  const change = event.changes.find((entry) =>
    row.dedupeKey.endsWith(entry.id),
  );
  const fromCourt = change?.fromCourtId
    ? event.courts.find((court) => court.id === change.fromCourtId)?.name
    : undefined;
  let next: LiveNoticeFacts["next"];
  let won: boolean | undefined;
  if (trigger === "result-next" && teamId) {
    won = card.score?.winnerTeamId === teamId;
    const path = teamPath(context, rd, teamId);
    const upcoming = path?.next
      ? rd.division.matches.find((m) => m.id === path.next!.matchId)
      : undefined;
    if (upcoming) {
      const nextCard = matchCard(context, rd, upcoming);
      next = {
        kind: "match",
        label: nextCard.label,
        ...(nextCard.court ? { court: nextCard.court.name } : {}),
        ...(clock(nextCard.scheduledAt, event.session.timezone)
          ? { time: clock(nextCard.scheduledAt, event.session.timezone)! }
          : {}),
      };
    } else if (path?.status === "champion") {
      next = { kind: "champion" };
    } else if (
      path?.place !== undefined &&
      (path.status === "eliminated" || path.status === "finished")
    ) {
      next = {
        kind: "place",
        place: path.place,
        tied: path.placeTied === true,
      };
    } else if (path?.status === "waiting" || path?.status === "pool-play") {
      next = { kind: "waiting" };
    }
  }
  const followedName =
    followedTeamId && !ownTeamId
      ? [card.sideA.team, card.sideB.team].find(
          (team) => team?.id === followedTeamId,
        )?.name
      : undefined;
  const time = clock(card.scheduledAt, event.session.timezone);
  const displaced =
    trigger === "scorekeeper-displaced"
      ? (row.dedupeKey.split(":")[1] as LiveNoticeFacts["displaced"])
      : undefined;
  return {
    ...base,
    ...(displaced ? { displaced } : {}),
    matchLabel: card.label,
    ...(names ? { teams: names } : {}),
    ...(card.court ? { court: card.court.name } : {}),
    ...(fromCourt ? { fromCourt } : {}),
    ...(time ? { time } : {}),
    ...(won !== undefined ? { won } : {}),
    ...(next ? { next } : {}),
    ...(followedName ? { followedTeam: followedName } : {}),
  };
}

/** "21-18, 21-19" as the given team reads it (their points first). */
function scoreWords(
  sets: readonly (readonly [number, number])[],
  teamIsA: boolean,
): string {
  return sets.map(([a, b]) => (teamIsA ? `${a}-${b}` : `${b}-${a}`)).join(", ");
}

/** The facts of a "result corrected" notice for one person. */
function correctionFacts(
  event: LiveEvent,
  resolved: readonly ResolvedDivision[],
  row: typeof liveNotifications.$inferSelect,
  followedTeamIds: ReadonlySet<string>,
  extras: NoticeExtras,
): Partial<LiveNoticeFacts> {
  const correction = extras.corrections.get(row.dedupeKey.split(":")[1] ?? "");
  if (!correction) return {};
  const rd = resolved.find(
    (candidate) => candidate.division.id === correction.divisionId,
  );
  if (!rd) return {};
  const effects = correction.effects as unknown as LiveCorrectionEffect[];
  const subject = row.guardianOfPersonId ?? row.personId;
  const own = effects.find((effect) =>
    rd.teams.get(effect.teamId)?.memberIds.includes(subject),
  );
  const effect =
    own ??
    effects.find((candidate) => followedTeamIds.has(candidate.teamId)) ??
    undefined;
  if (!effect) return {};
  const context = cardContext(event, "player");
  const cardOf = (matchId: string) => {
    const found = rd.division.matches.find((m) => m.id === matchId);
    return found ? matchCard(context, rd, found) : undefined;
  };
  const followed =
    !own && effect ? cardTeamName(context, rd, effect.teamId) : undefined;
  const changes = effect.changes.flatMap((change): string[] => {
    if (change.kind === "standing") {
      return [
        `Pool ${change.pool}: now ${ordinal(change.to)} (was ${ordinal(change.from)}).`,
      ];
    }
    const card = cardOf(change.matchId);
    if (!card) return [];
    if (change.kind === "removed-from") return [`No longer in ${card.label}.`];
    if (change.kind === "replay")
      return [`${card.label} will be played again.`];
    if (change.kind === "stands") return [`${card.label} keeps its result.`];
    const opponent =
      card.sideA.team?.id === effect.teamId
        ? card.sideB.team?.name
        : card.sideA.team?.name;
    const where = [
      card.court?.name,
      clock(card.scheduledAt, event.session.timezone),
    ]
      .filter(Boolean)
      .join(", ");
    return [
      `Now in ${card.label}${opponent ? ` against ${opponent}` : ""}${where ? ` (${where})` : ""}.`,
    ];
  });
  if (effect.role === "corrected") {
    const card = cardOf(correction.matchId);
    const after = correction.after as {
      sets?: [number, number][];
      forfeitTeamId?: string;
    };
    const teamIsA = card?.sideA.team?.id === effect.teamId;
    const opponent = teamIsA ? card?.sideB.team?.name : card?.sideA.team?.name;
    return {
      ...(card ? { matchLabel: card.label } : {}),
      ...(followed ? { followedTeam: followed } : {}),
      correction: {
        role: "corrected",
        ...(opponent ? { opponent } : {}),
        ...(after.forfeitTeamId
          ? { forfeit: true }
          : after.sets?.length
            ? { score: scoreWords(after.sets, teamIsA) }
            : {}),
        reason: correction.reason,
        ...(changes.length ? { changes } : {}),
      },
    };
  }
  return {
    ...(followed ? { followedTeam: followed } : {}),
    correction: { role: "affected", changes },
  };
}

function cardTeamName(
  context: ReturnType<typeof cardContext>,
  rd: ResolvedDivision,
  teamId: string,
): string | undefined {
  for (const match of rd.division.matches) {
    const card = matchCard(context, rd, match);
    if (card.sideA.team?.id === teamId) return card.sideA.team.name;
    if (card.sideB.team?.id === teamId) return card.sideB.team.name;
  }
  return rd.teams.get(teamId)?.name;
}

/**
 * Sends every queued notice of an event. Safe to run at any time and from
 * the workflow runner: a row is claimed by its status, so it is sent once.
 */
export async function deliverLiveNotices(input: {
  readonly sessionId: string;
  readonly now: Date;
}): Promise<
  NoticeSummary & { readonly byKey: ReadonlyMap<string, NoticeSummary> }
> {
  const database = getDatabase();
  const queued = await database
    .select()
    .from(liveNotifications)
    .where(
      and(
        eq(liveNotifications.sessionId, input.sessionId),
        eq(liveNotifications.status, "queued"),
      ),
    )
    .limit(2_000);
  const byKey = new Map<string, NoticeSummary>();
  const count = (key: string, field: keyof NoticeSummary) => {
    const current = byKey.get(key) ?? EMPTY;
    byKey.set(key, { ...current, [field]: current[field] + 1 });
  };
  const total = () =>
    [...byKey.values()].reduce(
      (sum, entry) => ({
        sent: sum.sent + entry.sent,
        notConfigured: sum.notConfigured + entry.notConfigured,
        skipped: sum.skipped + entry.skipped,
      }),
      EMPTY,
    );
  if (queued.length === 0) return { ...EMPTY, byKey };
  const organizationId = queued[0]!.organizationId;
  const fresh = queued.filter(
    (row) =>
      input.now.getTime() - row.createdAt.getTime() <= NOTICE_LIFETIME_MS,
  );
  const settle = async (
    ids: readonly string[],
    values: Partial<typeof liveNotifications.$inferInsert>,
  ) => {
    if (ids.length === 0) return;
    await database
      .update(liveNotifications)
      .set({ ...values, updatedAt: input.now })
      .where(
        and(
          inArray(liveNotifications.id, [...ids]),
          eq(liveNotifications.status, "queued"),
        ),
      );
  };
  // "Go to Court 7 now" an hour late is worse than no notice.
  const stale = queued.filter((row) => !fresh.includes(row));
  if (stale.length > 0) {
    await settle(
      stale.map((row) => row.id),
      { status: "skipped", skipReason: "expired" },
    );
    for (const row of stale) count(row.dedupeKey, "skipped");
    queued.splice(0, queued.length, ...fresh);
    if (queued.length === 0) return { ...total(), byKey };
  }
  if (await isDemoOrganization(organizationId)) {
    await settle(
      queued.map((row) => row.id),
      { status: "skipped", skipReason: DEMO_SKIP_REASON },
    );
    for (const row of queued) count(row.dedupeKey, "skipped");
    return { ...total(), byKey };
  }
  const enabled = await isFeatureEnabled("live.notices", { organizationId });
  if (!enabled) {
    await settle(
      queued.map((row) => row.id),
      { status: "skipped", skipReason: "switched-off" },
    );
    for (const row of queued) count(row.dedupeKey, "skipped");
    log.info("live.notices.skipped", {
      sessionId: input.sessionId,
      reason: "switched-off",
      count: queued.length,
    });
    return { ...total(), byKey };
  }
  if (providerStatus("push") === "not-configured") {
    // Honest: recorded as not sent, and no provider call is made.
    await settle(
      queued.map((row) => row.id),
      { status: "not-configured" },
    );
    for (const row of queued) count(row.dedupeKey, "notConfigured");
    log.info("live.notices.notConfigured", {
      sessionId: input.sessionId,
      count: queued.length,
    });
    return { ...total(), byKey };
  }
  const personIds = [...new Set(queued.map((row) => row.personId))];
  const [personRows, blocks, mutes, preferences, devices, follows, event] =
    await Promise.all([
      database
        .select({
          id: people.id,
          isMinor: people.isMinor,
          status: people.status,
          claim: people.profileClaimStatus,
        })
        .from(people)
        .where(inArray(people.id, personIds)),
      database
        .select({ personId: messagingBlocks.blockerPersonId })
        .from(messagingBlocks)
        .where(
          and(
            inArray(messagingBlocks.blockerPersonId, personIds),
            eq(messagingBlocks.blockedPrincipalType, "organization"),
            eq(messagingBlocks.blockedPrincipalId, organizationId),
            isNull(messagingBlocks.revokedAt),
          ),
        ),
      database
        .select({ personId: conciergeOrganizationMutes.personId })
        .from(conciergeOrganizationMutes)
        .where(
          and(
            inArray(conciergeOrganizationMutes.personId, personIds),
            eq(conciergeOrganizationMutes.organizationId, organizationId),
          ),
        ),
      database
        .select()
        .from(personChannelPreferences)
        .where(inArray(personChannelPreferences.personId, personIds)),
      database
        .select({
          id: messagingPushDevices.id,
          personId: messagingPushDevices.personId,
          token: messagingPushDevices.expoPushToken,
          app: messagingPushDevices.app,
        })
        .from(messagingPushDevices)
        .where(
          and(
            inArray(messagingPushDevices.personId, personIds),
            // Staff notices also reach the Pro app; everyone else's go to
            // the Player only.
            inArray(messagingPushDevices.app, ["player", "pro"]),
            eq(messagingPushDevices.enabled, true),
            isNull(messagingPushDevices.disabledAt),
          ),
        ),
      database
        .select({
          personId: liveTeamFollows.personId,
          teamId: liveTeamFollows.teamId,
        })
        .from(liveTeamFollows)
        .where(
          and(
            eq(liveTeamFollows.sessionId, input.sessionId),
            inArray(liveTeamFollows.personId, personIds),
          ),
        ),
      loadLiveEvent({ sessionId: input.sessionId }, "operator"),
    ]);
  if (!event) return { ...EMPTY, byKey };
  const guardians = await verifiedGuardiansOf(
    personRows.filter((row) => row.isMinor).map((row) => row.id),
  );
  const guarded = new Set(guardians.map((row) => row.minorId));
  const personOf = new Map(personRows.map((row) => [row.id, row]));
  const blocked = new Set(blocks.map((row) => row.personId));
  const muted = new Set(mutes.map((row) => row.personId));
  const preferenceOf = new Map(preferences.map((row) => [row.personId, row]));
  const devicesOf = new Map<
    string,
    { id: string; token: string; app: string }[]
  >();
  for (const device of devices) {
    const list = devicesOf.get(device.personId) ?? [];
    list.push(device);
    devicesOf.set(device.personId, list);
  }
  const followsOf = new Map<string, Set<string>>();
  for (const follow of follows) {
    const set = followsOf.get(follow.personId) ?? new Set<string>();
    set.add(follow.teamId);
    followsOf.set(follow.personId, set);
  }
  const resolved = resolveEvent(event);
  const correctionIds = [
    ...new Set(
      queued
        .filter((row) => row.trigger === "result-corrected")
        .map((row) => row.dedupeKey.split(":")[1])
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const wantsPlacings = queued.some((row) => row.trigger === "final-placing");
  const [correctionRows, placingRows] = await Promise.all([
    correctionIds.length
      ? database
          .select()
          .from(liveResultCorrections)
          .where(inArray(liveResultCorrections.id, correctionIds))
      : Promise.resolve([]),
    wantsPlacings
      ? database
          .select()
          .from(liveFinalResults)
          .where(eq(liveFinalResults.sessionId, input.sessionId))
      : Promise.resolve([]),
  ]);
  const extras: NoticeExtras = {
    corrections: new Map(correctionRows.map((row) => [row.id, row])),
    placings: new Map(
      placingRows.map((row) => [
        `${row.version}:${row.divisionId}:${row.teamId}`,
        { place: row.place, tied: row.tied },
      ]),
    ),
  };
  const url = canonicalPublicWebUrl(`/events/${event.session.slug}/my-day`);
  const outgoing: {
    rowId: string;
    key: string;
    message: ExpoPushMessage;
    deviceId: string;
    app: "player" | "pro";
  }[] = [];
  const skippedBy = new Map<string, string[]>();
  for (const row of queued) {
    const person = personOf.get(row.personId);
    const preference = preferenceOf.get(row.personId);
    const quiet =
      preference?.quietHoursStart &&
      preference.quietHoursEnd &&
      preference.timezone
        ? isWithinQuietHours(input.now, {
            start: preference.quietHoursStart,
            end: preference.quietHoursEnd,
            timezone: preference.timezone,
          })
        : false;
    const staffNotice = STAFF_TRIGGERS.has(row.trigger as LiveNoticeTrigger);
    const targets = (devicesOf.get(row.personId) ?? []).filter(
      (device) => staffNotice || device.app === "player",
    );
    const decision = decideLiveNotice(row.trigger as LiveNoticeTrigger, {
      hasAccount: person?.status === "active" && person.claim === "claimed",
      isMinor: person?.isMinor ?? false,
      hasVerifiedGuardian: guarded.has(row.personId),
      blockedClub: blocked.has(row.personId),
      mutedClub: muted.has(row.personId),
      inQuietHours: quiet,
      deviceCount: targets.length,
    });
    if (!decision.send) {
      const list = skippedBy.get(decision.reason) ?? [];
      list.push(row.id);
      skippedBy.set(decision.reason, list);
      count(row.dedupeKey, "skipped");
      continue;
    }
    const copy = liveNoticeCopy(
      factsFor(
        event,
        resolved,
        row,
        followsOf.get(row.personId) ?? new Set(),
        extras,
      ),
    );
    for (const device of targets) {
      outgoing.push({
        rowId: row.id,
        key: row.dedupeKey,
        deviceId: device.id,
        app: device.app === "pro" ? "pro" : "player",
        message: {
          to: device.token,
          title: copy.title,
          body: copy.body,
          channelId: "events",
          collapseId: `live-${row.matchId ?? row.sessionId}-${row.trigger}`,
          data: {
            type: "duna.live",
            trigger: row.trigger,
            sessionId: row.sessionId,
            ...(row.matchId ? { matchId: row.matchId } : {}),
            ...(row.trigger === "called-to-court"
              ? { callId: row.dedupeKey.split(":").at(-1) }
              : {}),
            deepLink: `duna://events/${event.session.slug}/my-day`,
            // A staff notice opens the match it is about.
            url:
              staffNotice && row.matchId
                ? canonicalPublicWebUrl(
                    `/events/${event.session.slug}/matches/${row.matchId}`,
                  )
                : url,
          },
        },
      });
    }
  }
  for (const [reason, ids] of skippedBy) {
    await settle(ids, { status: "skipped", skipReason: reason });
  }
  if (outgoing.length > 0) {
    const outcomes: Awaited<ReturnType<typeof sendExpoPushMessages>>[number][] =
      [];
    for (const app of ["player", "pro"] as const) {
      const indexes = outgoing.flatMap((entry, index) =>
        entry.app === app ? [index] : [],
      );
      if (indexes.length === 0) continue;
      const sent = await withProviderCall("push", "live-notice", () =>
        sendExpoPushMessages(
          app,
          indexes.map((index) => outgoing[index]!.message),
        ),
      );
      for (const [position, outcome] of sent.entries())
        outcomes[indexes[position]!] = outcome;
    }
    const okRows = new Set<string>();
    const errorOf = new Map<string, string>();
    const deadDevices: string[] = [];
    for (const [index, outcome] of outcomes.entries()) {
      const entry = outgoing[index]!;
      if (outcome.ok) okRows.add(entry.rowId);
      else {
        errorOf.set(entry.rowId, outcome.errorCode);
        if (outcome.errorCode === "DeviceNotRegistered")
          deadDevices.push(entry.deviceId);
      }
    }
    const deviceCountOf = new Map<string, number>();
    for (const entry of outgoing)
      deviceCountOf.set(entry.rowId, (deviceCountOf.get(entry.rowId) ?? 0) + 1);
    const keyOf = new Map(outgoing.map((entry) => [entry.rowId, entry.key]));
    for (const [rowId, key] of keyOf) {
      if (okRows.has(rowId)) {
        await settle([rowId], {
          status: "sent",
          deviceCount: deviceCountOf.get(rowId) ?? 1,
          attempts: 1,
          sentAt: input.now,
        });
        count(key, "sent");
      } else {
        await settle([rowId], {
          status: "failed",
          attempts: 1,
          errorCode: errorOf.get(rowId) ?? "ExpoPushError",
        });
        count(key, "skipped");
      }
    }
    if (deadDevices.length > 0) {
      await database
        .update(messagingPushDevices)
        .set({
          enabled: false,
          disabledAt: input.now,
          lastErrorCode: "DeviceNotRegistered",
          updatedAt: input.now,
        })
        .where(inArray(messagingPushDevices.id, deadDevices));
    }
  }
  const summary = total();
  log.info("live.notices.delivered", {
    sessionId: input.sessionId,
    sent: summary.sent,
    skipped: summary.skipped,
    queued: queued.length,
  });
  return { ...summary, byKey };
}

/**
 * Deliver, never letting a notice failure undo the change that caused it.
 * A pass that fails is queued for the workflow runner to try again.
 */
export async function deliverQuietly(
  sessionId: string,
  now: Date,
): Promise<
  NoticeSummary & { readonly byKey: ReadonlyMap<string, NoticeSummary> }
> {
  try {
    return await deliverLiveNotices({ sessionId, now });
  } catch (error) {
    report(error, {
      event: "live.notices.failed",
      tags: { operation: "deliver" },
    });
    await getDatabase()
      .insert(workflowJobs)
      .values({
        kind: LIVE_DELIVER_JOB,
        idempotencyKey: `${sessionId}:${Math.floor(now.getTime() / 60_000)}`,
        payload: { sessionId },
        maximumAttempts: 4,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .catch(() => undefined);
    return { ...EMPTY, byKey: new Map() };
  }
}

/**
 * "You're up soon": every ready match with a court that is at most two
 * matches from playing there, once per match. Called after anything that
 * moves a court's order (a result, a court change, a call).
 */
export async function queueUpSoon(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly now: Date;
}): Promise<void> {
  const event = await loadLiveEvent(
    { sessionId: input.sessionId },
    "published",
  );
  if (!event || event.session.status !== "live") return;
  const resolved = resolveEvent(event);
  const index = deskIndex(event, resolved, "staff");
  const started = index.matches.some(
    (match) => match.state === "on-court" || match.state === "decided",
  );
  if (!started) return;
  for (const match of index.matches) {
    if (match.state !== "ready" || !match.courtId) continue;
    const ahead = matchesAheadOnCourt(index.matches, match.id);
    if (ahead === undefined || ahead > LIVE_POLICY.upSoonMatchesAhead) continue;
    const rd = index.divisionOf.get(match.id)!;
    const row = rd.division.matches.find((m) => m.id === match.id)!;
    await queueLiveNotices({
      organizationId: input.organizationId,
      sessionId: input.sessionId,
      trigger: "up-soon",
      matchId: match.id,
      dedupeKey: `up-soon:${match.id}`,
      playerIds: playersOfMatch(rd, row).map((player) => player.personId),
      now: input.now,
    });
  }
}

/** Queue a notice for both teams of a match (and, if asked, their followers). */
export async function queueMatchNotice(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly matchId: string;
  readonly trigger: LiveNoticeTrigger;
  readonly dedupeKey: string;
  readonly followers: boolean;
  readonly now: Date;
}): Promise<void> {
  const event = await loadLiveEvent({ sessionId: input.sessionId }, "operator");
  if (!event) return;
  const resolved = resolveEvent(event);
  const rd = resolved.find((candidate) =>
    candidate.division.matches.some((match) => match.id === input.matchId),
  );
  const match = rd?.division.matches.find((m) => m.id === input.matchId);
  if (!rd || !match) return;
  const players = playersOfMatch(rd, match);
  if (players.length === 0) return;
  await queueLiveNotices({
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    trigger: input.trigger,
    matchId: input.matchId,
    dedupeKey: input.dedupeKey,
    playerIds: players.map((player) => player.personId),
    ...(input.followers
      ? { followersOfTeamIds: [...new Set(players.map((p) => p.teamId))] }
      : {}),
    now: input.now,
  });
}

/**
 * "The event went live": the sender for the push rows `publishTournamentLive`
 * queues in `messages`. Each of those rows ends as sent, skipped, failed or
 * not-configured: none is left queued.
 */
export async function sendEventLiveNotices(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly personIds: readonly string[];
  /** When the rows were queued: only that publish's rows are settled. */
  readonly queuedAt?: Date;
  readonly now: Date;
}): Promise<NoticeSummary> {
  if (input.personIds.length === 0) return EMPTY;
  const key = `event-live:${input.sessionId}`;
  await queueLiveNotices({
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    trigger: "event-live",
    dedupeKey: key,
    playerIds: input.personIds,
    now: input.now,
  });
  const delivered = await deliverLiveNotices({
    sessionId: input.sessionId,
    now: input.now,
  });
  const database = getDatabase();
  const outcomes = await database
    .select({
      personId: liveNotifications.personId,
      status: liveNotifications.status,
    })
    .from(liveNotifications)
    .where(
      and(
        eq(liveNotifications.sessionId, input.sessionId),
        eq(liveNotifications.dedupeKey, key),
        inArray(liveNotifications.personId, [...input.personIds]),
      ),
    );
  const byStatus = new Map<string, string[]>();
  for (const outcome of outcomes) {
    const list = byStatus.get(outcome.status) ?? [];
    list.push(outcome.personId);
    byStatus.set(outcome.status, list);
  }
  for (const [status, personIds] of byStatus) {
    if (status === "queued") continue;
    await database
      .update(messages)
      .set({
        status,
        ...(status === "sent" ? { sentAt: input.now } : {}),
        updatedAt: input.now,
      })
      .where(
        and(
          eq(messages.organizationId, input.organizationId),
          eq(messages.kind, "tournament-live"),
          eq(messages.channel, "push"),
          eq(messages.status, "queued"),
          inArray(messages.recipientPersonId, personIds),
          ...(input.queuedAt ? [eq(messages.scheduledAt, input.queuedAt)] : []),
        ),
      );
  }
  return delivered.byKey.get(key) ?? EMPTY;
}
