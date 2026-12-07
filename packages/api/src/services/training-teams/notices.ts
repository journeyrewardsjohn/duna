/**
 * Tryouts and teams (TEAMS-A): the notices a published result and the
 * after-publish changes send.
 *
 * - Results: one in-app notice and one push per person, the same neutral
 *   words for everyone ("Tryout results are in" + the program name) so a lock
 *   screen gives nothing away. Never a team name. A junior's verified
 *   guardians each get their own.
 * - Moves and coach changes: quiet notices, listed in the app and never
 *   pushed (push status "in-app").
 *
 * The (recipient, dedupe key) pair makes a repeat queue a no-op, and a
 * delivery pass claims queued rows by status, so running it twice sends
 * once. Without push credentials the rows are recorded "not-configured" and
 * no provider call is made. Rows and logs hold ids and states, never text.
 */
import {
  getDatabase,
  messagingBlocks,
  messagingPushDevices,
  people,
  trainingPrograms,
  trainingTeamNotices,
  trainingTeamSets,
  trainingTeams,
} from "@duna/db";
import { log, report } from "@duna/observability";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { DEMO_SKIP_REASON, isDemoOrganization } from "../../demo-workspaces";
import {
  sendExpoPushMessages,
  type ExpoPushMessage,
} from "../../messaging-notifications";
import { providerStatus } from "../../provider-readiness";
import {
  juniorName,
  loadPersonFacts,
  verifiedGuardiansOf,
  type Transaction,
} from "./shared";

export type TeamNoticeKind = "results" | "moved" | "coach-changed";

export const RESULTS_TITLE = "Tryout results are in";

/** The words of a notice. Results are neutral; quiet notices may name the team. */
export function teamNoticeCopy(input: {
  readonly kind: TeamNoticeKind;
  readonly programTitle: string;
  readonly teamName?: string;
  /** Set when the recipient is a guardian: the junior's short name. */
  readonly juniorName?: string;
}): { title: string; body: string } {
  if (input.kind === "results") {
    return { title: RESULTS_TITLE, body: input.programTitle };
  }
  const team = input.teamName ?? "your team";
  if (input.kind === "moved") {
    return input.juniorName
      ? {
          title: `${input.juniorName} moved to ${team}`,
          body: input.programTitle,
        }
      : { title: `You've moved to ${team}`, body: input.programTitle };
  }
  return {
    title: `Coach update for ${team}`,
    body: `${team}'s coaches have changed.`,
  };
}

export interface QueueTeamNotices {
  readonly organizationId: string;
  readonly setId: string;
  readonly kind: TeamNoticeKind;
  /** The players it is about; each junior's verified guardians are added. */
  readonly playerIds: readonly string[];
  /** Names what this is about, so the same thing is never sent twice. */
  readonly dedupeKey: (playerId: string) => string;
  readonly resultIdOf?: ReadonlyMap<string, string>;
  readonly teamIdOf?: (playerId: string) => string | undefined;
  readonly changeId?: string;
  readonly now: Date;
}

/** Inserts the notice rows (inside the caller's transaction). Returns how many are new. */
export async function queueTeamNotices(
  tx: Transaction,
  input: QueueTeamNotices,
): Promise<number> {
  const playerIds = [...new Set(input.playerIds)];
  if (playerIds.length === 0) return 0;
  const minors = await tx
    .select({ id: people.id })
    .from(people)
    .where(and(inArray(people.id, playerIds), eq(people.isMinor, true)));
  const guardians = await verifiedGuardiansOf(
    minors.map((row) => row.id),
    tx,
  );
  const rows = [
    ...playerIds.map((playerId) => ({ recipient: playerId, about: playerId })),
    ...guardians.map((row) => ({
      recipient: row.guardianId,
      about: row.minorId,
    })),
  ];
  const quiet = input.kind !== "results";
  const inserted = await tx
    .insert(trainingTeamNotices)
    .values(
      rows.map((row) => ({
        organizationId: input.organizationId,
        setId: input.setId,
        recipientPersonId: row.recipient,
        aboutPersonId: row.about,
        kind: input.kind,
        resultId: input.resultIdOf?.get(row.about) ?? null,
        changeId: input.changeId ?? null,
        teamId: input.teamIdOf?.(row.about) ?? null,
        // A guardian of two juniors gets one notice per junior.
        dedupeKey: `${input.dedupeKey(row.about)}:${row.about}`.slice(0, 160),
        pushStatus: quiet ? "in-app" : "queued",
        createdAt: input.now,
        updatedAt: input.now,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: trainingTeamNotices.id });
  return inserted.length;
}

export interface TeamNoticeSummary {
  readonly sent: number;
  readonly notConfigured: number;
  readonly skipped: number;
  readonly failed: number;
}

const EMPTY: TeamNoticeSummary = {
  sent: 0,
  notConfigured: 0,
  skipped: 0,
  failed: 0,
};

/**
 * Sends every queued results notice of a set. Rows are claimed (queued →
 * sending) in one statement, so overlapping passes never send twice.
 */
export async function deliverTeamNotices(input: {
  readonly setId: string;
  readonly now: Date;
}): Promise<TeamNoticeSummary> {
  const database = getDatabase();
  const claimed = await database
    .update(trainingTeamNotices)
    .set({ pushStatus: "sending", updatedAt: input.now })
    .where(
      and(
        eq(trainingTeamNotices.setId, input.setId),
        eq(trainingTeamNotices.pushStatus, "queued"),
      ),
    )
    .returning();
  if (claimed.length === 0) return EMPTY;
  const settle = async (
    ids: readonly string[],
    values: Partial<typeof trainingTeamNotices.$inferInsert>,
  ) => {
    if (ids.length === 0) return;
    await database
      .update(trainingTeamNotices)
      .set({ ...values, updatedAt: input.now })
      .where(
        and(
          inArray(trainingTeamNotices.id, [...ids]),
          eq(trainingTeamNotices.pushStatus, "sending"),
        ),
      );
  };
  if (providerStatus("push") === "not-configured") {
    // Honest: the in-app notice stands; the push is recorded as not sent.
    await settle(
      claimed.map((row) => row.id),
      { pushStatus: "not-configured" },
    );
    log.info("training-teams.notices.notConfigured", {
      setId: input.setId,
      count: claimed.length,
    });
    return { ...EMPTY, notConfigured: claimed.length };
  }
  const [set] = await database
    .select({
      organizationId: trainingTeamSets.organizationId,
      programTitle: trainingPrograms.title,
    })
    .from(trainingTeamSets)
    .innerJoin(
      trainingPrograms,
      eq(trainingPrograms.id, trainingTeamSets.programId),
    )
    .where(eq(trainingTeamSets.id, input.setId));
  if (!set) return EMPTY;
  if (await isDemoOrganization(set.organizationId)) {
    // A demo club never sends: every notice settles as skipped.
    await settle(
      claimed.map((row) => row.id),
      { pushStatus: "skipped", pushErrorCode: DEMO_SKIP_REASON },
    );
    return { ...EMPTY, skipped: claimed.length };
  }
  const recipients = [...new Set(claimed.map((row) => row.recipientPersonId))];
  const [devices, blocks] = await Promise.all([
    database
      .select({
        personId: messagingPushDevices.personId,
        token: messagingPushDevices.expoPushToken,
      })
      .from(messagingPushDevices)
      .where(
        and(
          inArray(messagingPushDevices.personId, recipients),
          eq(messagingPushDevices.app, "player"),
          eq(messagingPushDevices.enabled, true),
          isNull(messagingPushDevices.disabledAt),
        ),
      ),
    database
      .select({ personId: messagingBlocks.blockerPersonId })
      .from(messagingBlocks)
      .where(
        and(
          inArray(messagingBlocks.blockerPersonId, recipients),
          eq(messagingBlocks.blockedPrincipalType, "organization"),
          eq(messagingBlocks.blockedPrincipalId, set.organizationId),
          isNull(messagingBlocks.revokedAt),
        ),
      ),
  ]);
  const blocked = new Set(blocks.map((row) => row.personId));
  const tokensOf = new Map<string, string[]>();
  for (const device of devices) {
    const list = tokensOf.get(device.personId) ?? [];
    list.push(device.token);
    tokensOf.set(device.personId, list);
  }
  const outgoing: { rowId: string; message: ExpoPushMessage }[] = [];
  const skipped: string[] = [];
  for (const row of claimed) {
    const tokens = tokensOf.get(row.recipientPersonId) ?? [];
    if (blocked.has(row.recipientPersonId) || tokens.length === 0) {
      skipped.push(row.id);
      continue;
    }
    const copy = teamNoticeCopy({
      kind: row.kind as TeamNoticeKind,
      programTitle: set.programTitle,
    });
    for (const token of tokens) {
      outgoing.push({
        rowId: row.id,
        message: {
          to: token,
          title: copy.title,
          body: copy.body,
          channelId: "default",
          collapseId: `training-teams-${row.id}`,
          data: {
            type: "duna.training-teams",
            kind: row.kind,
            noticeId: row.id,
            ...(row.resultId ? { resultId: row.resultId } : {}),
            deepLink: row.resultId
              ? `duna://teams/results/${row.resultId}`
              : "duna://teams/results",
          },
        },
      });
    }
  }
  await settle(skipped, { pushStatus: "skipped", pushErrorCode: "no-device" });
  if (outgoing.length === 0) {
    return { ...EMPTY, skipped: skipped.length };
  }
  let outcomes: Awaited<ReturnType<typeof sendExpoPushMessages>>;
  try {
    outcomes = await sendExpoPushMessages(
      "player",
      outgoing.map((item) => item.message),
    );
  } catch (error) {
    report(error, {
      event: "training-teams.notices.failed",
      tags: { operation: "deliver" },
    });
    const failed = [...new Set(outgoing.map((item) => item.rowId))];
    await settle(failed, {
      pushStatus: "failed",
      pushErrorCode: "provider-rejected",
    });
    return { ...EMPTY, skipped: skipped.length, failed: failed.length };
  }
  const okRows = new Set<string>();
  const errorOf = new Map<string, string>();
  outgoing.forEach((item, index) => {
    const outcome = outcomes[index];
    if (outcome?.ok) okRows.add(item.rowId);
    else if (outcome) errorOf.set(item.rowId, outcome.errorCode.slice(0, 48));
  });
  const sent = [...okRows];
  const failed = [...errorOf.keys()].filter((id) => !okRows.has(id));
  await settle(sent, { pushStatus: "sent", sentAt: input.now });
  for (const id of failed) {
    await settle([id], {
      pushStatus: "failed",
      pushErrorCode: errorOf.get(id) ?? "ExpoPushError",
    });
  }
  log.info("training-teams.notices.delivered", {
    setId: input.setId,
    sent: sent.length,
    skipped: skipped.length,
    failed: failed.length,
  });
  return {
    sent: sent.length,
    notConfigured: 0,
    skipped: skipped.length,
    failed: failed.length,
  };
}

/** Deliver without ever undoing the change that caused it; the cron retries. */
export async function deliverTeamNoticesQuietly(
  setId: string,
  now: Date,
): Promise<TeamNoticeSummary> {
  try {
    return await deliverTeamNotices({ setId, now });
  } catch (error) {
    report(error, {
      event: "training-teams.notices.failed",
      tags: { operation: "deliver-quietly" },
    });
    // Anything left mid-claim goes back to the queue for the next pass.
    await getDatabase()
      .update(trainingTeamNotices)
      .set({ pushStatus: "queued", updatedAt: now })
      .where(
        and(
          eq(trainingTeamNotices.setId, setId),
          eq(trainingTeamNotices.pushStatus, "sending"),
        ),
      )
      .catch(() => undefined);
    return EMPTY;
  }
}

/** Sets that still have queued notices (the cron's backstop). */
export async function setsWithQueuedNotices(limit: number): Promise<string[]> {
  const rows = await getDatabase()
    .selectDistinct({ setId: trainingTeamNotices.setId })
    .from(trainingTeamNotices)
    .where(eq(trainingTeamNotices.pushStatus, "queued"))
    .limit(limit);
  return rows.map((row) => row.setId);
}

/** The words of stored notices, for the in-app list. */
export async function noticeTexts(
  rows: readonly (typeof trainingTeamNotices.$inferSelect)[],
): Promise<Map<string, { title: string; body: string }>> {
  if (rows.length === 0) return new Map();
  const setIds = [...new Set(rows.map((row) => row.setId))];
  const teamIds = [
    ...new Set(
      rows.map((row) => row.teamId).filter((id): id is string => !!id),
    ),
  ];
  const [sets, teams, facts] = await Promise.all([
    getDatabase()
      .select({ id: trainingTeamSets.id, programTitle: trainingPrograms.title })
      .from(trainingTeamSets)
      .innerJoin(
        trainingPrograms,
        eq(trainingPrograms.id, trainingTeamSets.programId),
      )
      .where(inArray(trainingTeamSets.id, setIds)),
    teamIds.length
      ? getDatabase()
          .select({ id: trainingTeams.id, name: trainingTeams.name })
          .from(trainingTeams)
          .where(inArray(trainingTeams.id, teamIds))
      : Promise.resolve([]),
    loadPersonFacts(rows.map((row) => row.aboutPersonId)),
  ]);
  const programOf = new Map(sets.map((row) => [row.id, row.programTitle]));
  const teamOf = new Map(teams.map((row) => [row.id, row.name]));
  return new Map(
    rows.map((row) => {
      const about = facts.get(row.aboutPersonId);
      const forJunior =
        row.recipientPersonId !== row.aboutPersonId && about
          ? juniorName(about)
          : undefined;
      return [
        row.id,
        teamNoticeCopy({
          kind: row.kind as TeamNoticeKind,
          programTitle: programOf.get(row.setId) ?? "Your program",
          ...(row.kind !== "results" && row.teamId
            ? { teamName: teamOf.get(row.teamId) }
            : {}),
          ...(forJunior ? { juniorName: forJunior } : {}),
        }),
      ];
    }),
  );
}

/** Counts by push state, for tests and the publish summary. */
export async function noticeStateCounts(setId: string) {
  const rows = await getDatabase()
    .select({
      pushStatus: trainingTeamNotices.pushStatus,
      count: sql<number>`count(*)::int`,
    })
    .from(trainingTeamNotices)
    .where(eq(trainingTeamNotices.setId, setId))
    .groupBy(trainingTeamNotices.pushStatus);
  return Object.fromEntries(rows.map((row) => [row.pushStatus, row.count]));
}
