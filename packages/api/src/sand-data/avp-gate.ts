import {
  getDatabase,
  importSources,
  professionalEvents,
  sandIngestionRuns,
} from "@duna/db";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { decideAvpRun, type AvpRunDecision } from "./avp-cadence";
import { importSandSource } from "./service";

export type AvpGatedSource = "avp-league" | "avp-tournaments";
export type AvpGatedResult =
  | { readonly skipped: true; readonly reason: string }
  | (Awaited<ReturnType<typeof importSandSource>> & {
      readonly skipped?: false;
      readonly scope: "live" | "season";
    });

/** Runs older than this that are still `running` were killed by the function timeout. */
export const STALE_SAND_RUN_MS = 15 * 60 * 1_000;

async function decideForSource(
  source: AvpGatedSource,
  now: Date,
): Promise<AvpRunDecision> {
  const database = getDatabase();
  const sourceRow = await database.query.importSources.findFirst({
    where: eq(importSources.slug, source),
  });
  // First ever run: nothing to gate on.
  if (!sourceRow) return decideAvpRun({ events: [], now });
  const today = now.toISOString().slice(0, 10);
  const [events, [lastFull]] = await Promise.all([
    database
      .select({
        externalEventId: professionalEvents.externalEventId,
        startsOn: professionalEvents.startsOn,
        endsOn: professionalEvents.endsOn,
      })
      .from(professionalEvents)
      .where(
        and(
          eq(professionalEvents.sourceId, sourceRow.id),
          lte(professionalEvents.startsOn, today),
        ),
      ),
    database
      .select({ startedAt: sandIngestionRuns.startedAt })
      .from(sandIngestionRuns)
      .where(
        and(
          eq(sandIngestionRuns.sourceId, sourceRow.id),
          eq(sandIngestionRuns.mode, "season"),
          inArray(sandIngestionRuns.status, ["succeeded", "partial"]),
        ),
      )
      .orderBy(desc(sandIngestionRuns.startedAt))
      .limit(1),
  ]);
  return decideAvpRun({
    events,
    lastFullSuccessAt: lastFull?.startedAt,
    now,
  });
}

async function runGated(
  source: AvpGatedSource,
  input: { readonly season?: number; readonly now?: Date },
): Promise<AvpGatedResult> {
  const now = input.now ?? new Date();
  const decision = await decideForSource(source, now);
  if (!decision.run) return { skipped: true, reason: decision.reason };
  const imported = await importSandSource({
    source,
    externalId: String(input.season ?? now.getUTCFullYear()),
    scope: decision.scope,
    liveEventIds: decision.liveEventIds,
    now,
  });
  return { ...imported, scope: decision.scope };
}

/** Cron entry: AVP League page. Skips without any upstream call or run row. */
export function refreshAvpLeagueIfDue(input: {
  readonly season?: number;
  readonly now?: Date;
}) {
  return runGated("avp-league", input);
}

/** Cron entry: AVP tournament feed. Live events only while one is live. */
export function refreshAvpTournamentsIfDue(input: {
  readonly season?: number;
  readonly now?: Date;
}) {
  return runGated("avp-tournaments", input);
}

/**
 * Cron runs killed by the 300s function limit never reach their catch block
 * and would stay `running` forever. Called at the start of each sand cron.
 */
export async function failStaleSandRuns(
  input: { readonly now?: Date; readonly olderThanMs?: number } = {},
): Promise<number> {
  const now = input.now ?? new Date();
  const cutoff = new Date(
    now.getTime() - (input.olderThanMs ?? STALE_SAND_RUN_MS),
  );
  const rows = await getDatabase()
    .update(sandIngestionRuns)
    .set({
      status: "failed",
      errorKind: "timeout",
      errorMessage:
        "The run did not finish; the cron function was stopped by its time limit.",
      completedAt: now,
    })
    .where(
      and(
        eq(sandIngestionRuns.status, "running"),
        lte(sandIngestionRuns.startedAt, cutoff),
      ),
    )
    .returning({ id: sandIngestionRuns.id });
  return rows.length;
}
