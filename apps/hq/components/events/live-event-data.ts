import { log } from "@duna/observability";
import type { getServerCaller } from "@/lib/api";
import { isNotConfiguredAnswer } from "@/components/money/money-data";
import { hasScope } from "@/components/shell/hq-session";
import type { ShellSession } from "@/components/shell/session-types";
import { isPermissionDenied } from "@/lib/permission-denied";
import { demoLiveEvent } from "./live-demo-map";
import type { CorrectionEntry, EventPhase } from "./live-words";

type Caller = Awaited<ReturnType<typeof getServerCaller>>;

/**
 * What an open event's pages know from Duna Live (H-LIVE-2), read once per
 * request with the event: where it is (live, finished, results confirmed),
 * the final placings once confirmed, the corrections log for the people
 * who run the day, and what this person's role may do. None of it is
 * money. A part that cannot be read is left out; the pages work without it.
 */
export interface LiveFacts {
  readonly phase?: EventPhase;
  readonly confirmedAt?: string;
  readonly resultsVersion?: number;
  /** LIVE-FINISH: when the schedule was published before going live. */
  readonly schedulePublishedAt?: string;
  /** Final placings as the last confirmation stored them. */
  readonly placings: readonly {
    readonly id: string;
    readonly name: string;
    readonly placings: readonly {
      readonly place: number;
      readonly tied: boolean;
      readonly team: string;
    }[];
  }[];
  /** Absent for a role the server does not show the log to. */
  readonly corrections?: readonly CorrectionEntry[];
  /** Corrected matches by id, for the small mark on every list. */
  readonly corrected: Readonly<
    Record<string, { readonly at: string; readonly afterPlay: boolean }>
  >;
  readonly can: {
    /** Take over scoring, correct a result, finish, confirm. */
    readonly results: boolean;
    /** Reopen confirmed results: the owner. */
    readonly reopen: boolean;
    /** Set prize money, mark an award paid, edit a split. */
    readonly prizes: boolean;
  };
  /** The demo club: the Duna Live demo event these facts come from. */
  readonly demoSlug?: string;
}

export function liveRights(session: ShellSession): LiveFacts["can"] {
  return {
    results:
      hasScope(session, "matches:score") && hasScope(session, "sessions:write"),
    reopen: session.scopes.includes("*"),
    prizes: hasScope(session, "payments:write"),
  };
}

const quiet = (error: unknown, part: string) => {
  if (!isPermissionDenied(error) && !isNotConfiguredAnswer(error))
    log.warn("hq.events.live_facts_unavailable", { part });
  return undefined;
};

export async function loadLiveFacts(
  caller: Caller,
  input: {
    readonly session: ShellSession;
    readonly sessionId: string;
    readonly slug: string;
  },
): Promise<LiveFacts> {
  const demo = input.session.demo ? demoLiveEvent(input.sessionId) : undefined;
  const sessionId = demo?.sessionId ?? input.sessionId;
  const slug = demo?.slug ?? input.slug;
  const can = liveRights(input.session);
  // The demo club's other events have no Duna Live day behind them.
  if (input.session.demo && !demo) return { placings: [], corrected: {}, can };
  const [results, log_] = await Promise.all([
    caller.public.live
      .finalResults({ slug })
      .catch((error: unknown) => quiet(error, "phase")),
    caller.operator.live
      .corrections({ sessionId })
      .catch((error: unknown) => quiet(error, "corrections")),
  ]);
  // Whether the schedule went out before the day: asked only while the event
  // is still to come or in play (the header says when it was published).
  const phase = results?.changed ? results.phase : undefined;
  const schedule =
    phase === "upcoming" || phase === "live"
      ? await caller.operator.live
          .publishSchedulePreview({ sessionId })
          .catch((error: unknown) => quiet(error, "schedule"))
      : undefined;
  const corrected: Record<string, { at: string; afterPlay: boolean }> = {};
  for (const entry of log_?.corrections ?? []) {
    corrected[entry.matchId] = { at: entry.at, afterPlay: false };
    for (const choice of entry.choices)
      if (choice.choice === "stand")
        corrected[choice.matchId] ??= { at: entry.at, afterPlay: true };
  }
  return {
    ...(results?.changed
      ? {
          phase: results.phase,
          resultsVersion: results.resultsVersion,
          ...(results.confirmedAt ? { confirmedAt: results.confirmedAt } : {}),
        }
      : {}),
    placings: results?.changed
      ? results.divisions.map((division) => ({
          id: division.id,
          name: division.name,
          placings: division.placings.map((placing) => ({
            place: placing.place,
            tied: placing.tied,
            team: placing.team.name,
          })),
        }))
      : [],
    ...(schedule?.publishedAt
      ? { schedulePublishedAt: schedule.publishedAt }
      : {}),
    ...(log_ ? { corrections: log_.corrections } : {}),
    corrected,
    can,
    ...(demo ? { demoSlug: demo.slug } : {}),
  };
}
