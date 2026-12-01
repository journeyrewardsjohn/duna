import "server-only";

import { cache } from "react";
import { load, type Loaded } from "@/components/club/load";
import { pageViewer } from "@/components/club/viewer";
import { getServerCaller } from "@/lib/api";
import {
  liveMatches,
  type LiveDay,
  type LivePlayerDay,
  type LiveSnapshot,
} from "./live-model";
import type {
  LiveEntryAccess,
  LiveFinalResults,
  LivePrizes,
} from "./live-types";
import type { TrailData } from "./points";

/**
 * The event's live answer (`public.live.snapshot`): there, missing (no draw
 * is public for this event) or failed with a reference. Read once a request.
 */
export const loadSnapshot = cache(
  async (
    slug: string,
  ): Promise<Loaded<{ snapshot: LiveSnapshot; version: string }>> => {
    const caller = await getServerCaller();
    const loaded = await load(
      () => caller.public.live.snapshot({ slug }),
      "web.live.snapshot",
      { slug },
    );
    if (loaded.status !== "ok") return loaded;
    // No version was sent, so the answer is always the whole snapshot.
    if (!loaded.value.changed) return { status: "missing" };
    const { event, courts, divisions, version } = loaded.value;
    return {
      status: "ok",
      value: { snapshot: { event, courts, divisions }, version },
    };
  },
);

export interface LiveViewer {
  readonly signedIn: boolean;
  /** The viewer plays in this event (or acts for a junior who does). */
  readonly entrant: boolean;
  /** Their own teams at this event. */
  readonly ownTeamIds: readonly string[];
  /** Teams they follow on the server (signed in only). */
  readonly followedTeamIds: readonly string[];
  readonly day?: LivePlayerDay;
}

/**
 * Who is looking at the event's live pages. Signed out: nothing is read and
 * nothing stored. Signed in: their own day at the event, which carries their
 * teams and the teams they follow.
 */
export const loadLiveViewer = cache(
  async (sessionId: string | undefined): Promise<LiveViewer> => {
    const viewer = await pageViewer();
    if (!viewer.signedIn || !sessionId) {
      return {
        signedIn: viewer.signedIn,
        entrant: false,
        ownTeamIds: [],
        followedTeamIds: [],
      };
    }
    const caller = await getServerCaller();
    const day = await caller.player.live
      .eventDay({ sessionId })
      .catch(() => undefined);
    const ownTeamIds = (day?.entries ?? []).flatMap((entry) =>
      entry.team ? [entry.team.id] : [],
    );
    return {
      signedIn: true,
      entrant: (day?.entries.length ?? 0) > 0,
      ownTeamIds,
      followedTeamIds: day?.followedTeamIds ?? [],
      ...(day ? { day } : {}),
    };
  },
);

/** A player's or a team's public day, exactly as the server returns it. */
export async function loadSubjectDay(
  slug: string,
  subject:
    | { readonly kind: "player"; readonly playerKey: string }
    | { readonly kind: "team"; readonly teamId: string },
): Promise<Loaded<LiveDay>> {
  const caller = await getServerCaller();
  return load(
    () => caller.public.live.eventPlayerDay({ slug, subject }),
    "web.live.player_day",
    { slug, kind: subject.kind },
  );
}

/**
 * The run of play of the match the event page leads with, read with the
 * page so the trail is there before any script. A failed read leaves the
 * trail out: the score itself is in the snapshot.
 */
export async function loadLeadTrail(
  snapshot: LiveSnapshot,
): Promise<{ matchId: string; trail: TrailData } | undefined> {
  const lead = liveMatches(snapshot)[0];
  if (!lead?.points) return undefined;
  const caller = await getServerCaller();
  const watch = await caller.public.live
    .matchScoring({ matchId: lead.id })
    .catch(() => undefined);
  if (!watch?.changed) return undefined;
  return {
    matchId: lead.id,
    trail: {
      points: watch.points.map((point) => ({ winner: point.winner })),
      set: watch.score.sets[watch.score.setIndex] ?? watch.score.sets.at(-1),
    },
  };
}

export interface EventExtrasData {
  readonly access?: LiveEntryAccess;
  readonly prizes?: LivePrizes;
  readonly results?: LiveFinalResults;
}

/**
 * Entry access, prize money and final placings of an event, read together.
 * Each is optional on the page: a read that fails shows nothing rather than
 * a guess (no "open to everyone", no prize, no placing is ever assumed).
 */
export const loadEventExtras = cache(
  async (slug: string): Promise<EventExtrasData> => {
    const caller = await getServerCaller();
    const [access, prizes, results] = await Promise.all([
      caller.public.live.entryAccess({ slug }).catch(() => undefined),
      caller.public.live.prizes({ slug }).catch(() => undefined),
      caller.public.live.finalResults({ slug }).catch(() => undefined),
    ]);
    return {
      ...(access ? { access } : {}),
      ...(prizes ? { prizes } : {}),
      ...(results?.changed
        ? {
            results: {
              phase: results.phase,
              resultsVersion: results.resultsVersion,
              ...(results.confirmedAt
                ? { confirmedAt: results.confirmedAt }
                : {}),
              divisions: results.divisions,
            },
          }
        : {}),
    };
  },
);
