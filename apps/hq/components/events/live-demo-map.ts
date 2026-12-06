import { demoId } from "@duna/core/demo/ids";
import { demoEventIds } from "./events-demo";

/**
 * Where the demo club's events find their Duna Live day (H-LIVE-2). HQ's
 * demo events are HQ fixtures; Duna Live answers in demo mode from its own
 * demo events (packages/api/src/services/live/demo-day.ts and
 * demo-classic.ts). The demo club's live event opens the tournament day in
 * play ("Golden Hour Open": scorekeepers on two courts, a corrected result,
 * a members-only division with prize money, a junior division) and its
 * finished event opens the one that is over and confirmed ("Golden Hour
 * Classic": final placings and prize awards).
 */
export const liveDemoDay = {
  sessionId: demoId("live", 1001),
  slug: "golden-hour-open",
} as const;

export const liveDemoClassic = {
  sessionId: demoId("live", 2001),
  slug: "golden-hour-classic",
} as const;

/** The Duna Live demo event behind one of HQ's demo events, if it has one. */
export function demoLiveEvent(
  sessionId: string,
): { readonly sessionId: string; readonly slug: string } | undefined {
  if (sessionId === demoEventIds.live) return liveDemoDay;
  if (sessionId === demoEventIds.finished) return liveDemoClassic;
  return undefined;
}

/* ─────────── States the demo day must be able to show (LIVE-FINISH) ─────────── */

/**
 * The desk draws a delayed court, a forfeit and a camera that lost signal,
 * and the Duna Live demo day has none of them. So the demo club's desk
 * marks one of each on the answer it shows: the first court whose next
 * match has not started is delayed, one decided match is a forfeit, and one
 * second camera has lost signal. Only what the demo club reads changes;
 * nothing is saved, and a real event's answer is never touched.
 */
export const DEMO_DELAY_MINUTES = 15;

interface DemoDeskMatch {
  readonly state: string;
  readonly delayedMinutes?: number;
}

/** One court's next match is running late. */
export function demoDeskStates<
  Desk extends {
    readonly courts: readonly {
      readonly now?: unknown;
      readonly next?: DemoDeskMatch;
    }[];
  },
>(desk: Desk): Desk {
  const late = (match: DemoDeskMatch | undefined) =>
    Boolean(match?.delayedMinutes);
  if (desk.courts.some((court) => !court.now && late(court.next))) return desk;
  const index = desk.courts.findIndex(
    (court) =>
      !court.now &&
      (court.next?.state === "ready" || court.next?.state === "waiting"),
  );
  if (index < 0) return desk;
  return {
    ...desk,
    courts: desk.courts.map((court, at) =>
      at === index && court.next
        ? {
            ...court,
            next: { ...court.next, delayedMinutes: DEMO_DELAY_MINUTES },
          }
        : court,
    ),
  };
}

/** One decided match was a forfeit (the sixth newest, so it is on the first page). */
export function demoDecidedStates<
  Match extends {
    readonly score?: {
      readonly sets: readonly (readonly [number, number])[];
      readonly forfeit?: boolean;
    };
    readonly corrected?: unknown;
  },
>(matches: readonly Match[]): readonly Match[] {
  if (matches.some((match) => match.score?.forfeit)) return matches;
  const candidates = matches
    .map((match, index) => ({ match, index }))
    .filter(({ match }) => !match.corrected);
  const pick = candidates[Math.min(5, candidates.length - 1)];
  if (!pick) return matches;
  return matches.map((match, index) =>
    index === pick.index
      ? { ...match, score: { ...match.score, sets: [], forfeit: true } }
      : match,
  );
}

/** One match's second camera has lost signal. */
export function demoStreamStates<
  Streams extends {
    readonly matches: readonly {
      readonly streams: readonly { readonly status: string }[];
    }[];
  },
>(streams: Streams): Streams {
  const has = streams.matches.some((match) =>
    match.streams.some((stream) => stream.status === "lost"),
  );
  if (has) return streams;
  const index = streams.matches.findIndex(
    (match) =>
      match.streams.length > 1 && match.streams.at(-1)?.status === "live",
  );
  if (index < 0) return streams;
  return {
    ...streams,
    matches: streams.matches.map((match, at) =>
      at === index
        ? {
            ...match,
            streams: match.streams.map((stream, position) =>
              position === match.streams.length - 1
                ? { ...stream, status: "lost" }
                : stream,
            ),
          }
        : match,
    ),
  };
}
