import "server-only";

import { cache } from "react";
import { load, type Loaded } from "@/components/club/load";
import { pageViewer } from "@/components/club/viewer";
import { getServerCaller } from "@/lib/api";
import type { LiveDay, LivePlayerDay, LiveSnapshot } from "./live-model";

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
