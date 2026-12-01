/**
 * Following a pro event or one of its matches (M-TOUR; the behaviour of the
 * screen this replaced). Following an event is stored with the account and
 * starts a Live Activity; following a match starts one for that match. The
 * phone remembers both, so the buttons read "Following" on the next open.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";
import { startDunaLiveActivity } from "../../../live-activities";
import { usePlayerRuntime } from "../../../runtime";
import { displayError } from "../../shared/display-error";
import { rememberLiveActivityToken } from "../../shared/live-activity-token";
import { knownTeam, type TourEvent, type TourMatch } from "./tour-model";

const MATCH_KEY = "duna.followed-pro-match";
const EVENTS_KEY = "duna.followed-pro-events";

export interface TourFollow {
  readonly followedMatchId?: string;
  readonly followingEvent: boolean;
  /** What the last follow did, or why it could not. */
  readonly notice?: {
    readonly kind: "done" | "problem";
    readonly text: string;
  };
  /** Present where a match can be followed (iOS, not finished). */
  readonly canFollowMatch: (match: TourMatch) => boolean;
  readonly followMatch: (match: TourMatch) => Promise<void>;
  readonly followEvent: () => Promise<void>;
}

export function useTourFollow(event: TourEvent | undefined): TourFollow {
  const { client } = usePlayerRuntime();
  const [followedMatchId, setFollowedMatchId] = useState<string>();
  const [followedEventIds, setFollowedEventIds] = useState<readonly string[]>(
    [],
  );
  const [notice, setNotice] = useState<TourFollow["notice"]>();
  const eventId = event?.id;

  useEffect(() => {
    let active = true;
    void Promise.all([
      AsyncStorage.getItem(MATCH_KEY),
      AsyncStorage.getItem(EVENTS_KEY),
    ])
      .then(([matchId, eventIds]) => {
        if (!active) return;
        setFollowedMatchId(matchId ?? undefined);
        try {
          const parsed = eventIds ? (JSON.parse(eventIds) as unknown) : [];
          setFollowedEventIds(
            Array.isArray(parsed)
              ? parsed.filter(
                  (value): value is string => typeof value === "string",
                )
              : [],
          );
        } catch {
          setFollowedEventIds([]);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!client || !eventId) return;
    let active = true;
    void client.player.professionalEventFollowState
      .query({ eventId })
      .then((state) => {
        if (!active || !state.available) return;
        setFollowedEventIds((current) =>
          state.following
            ? [...new Set([...current, eventId])]
            : current.filter((candidate) => candidate !== eventId),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, eventId]);

  const followMatch = useCallback(
    async (match: TourMatch) => {
      try {
        const latestSet = match.sets.at(-1);
        await startDunaLiveActivity(
          {
            subjectId: match.id,
            kind: "match",
            title: event?.name ?? "Pro Tour",
            subtitle: event?.location ?? "Pro Tour",
            status:
              match.status === "live"
                ? "Live"
                : match.status === "completed"
                  ? "Final"
                  : "Upcoming",
            teamA: match.teamA.label,
            teamB: match.teamB.label,
            scoreA: latestSet?.a ?? 0,
            scoreB: latestSet?.b ?? 0,
            setLabel: `Set ${Math.max(match.sets.length, 1)}`,
          },
          {
            onPushToken: (token) => {
              void rememberLiveActivityToken(token, client).catch(
                () => undefined,
              );
            },
          },
        );
        await AsyncStorage.setItem(MATCH_KEY, match.id);
        setFollowedMatchId(match.id);
        setNotice({
          kind: "done",
          text:
            match.status === "live"
              ? "This match's score is on your Lock Screen."
              : "This match will be on your Lock Screen when it starts.",
        });
      } catch (reason) {
        setNotice({ kind: "problem", text: displayError(reason) });
      }
    },
    [client, event?.location, event?.name],
  );

  const followEvent = useCallback(async () => {
    if (!event) return;
    try {
      if (client) {
        await client.player.setProfessionalEventFollow.mutate({
          eventId: event.id,
          following: true,
        });
      }
      const featured =
        event.matches.find((match) => match.status === "live") ??
        event.matches.find((match) => match.status === "scheduled") ??
        event.matches.at(-1);
      const latestSet = featured?.sets.at(-1);
      await startDunaLiveActivity(
        {
          subjectId: event.id,
          kind: "event",
          title: event.name,
          subtitle: event.location ?? "Pro Tour",
          status: event.live ? "Live" : "Following",
          teamA: featured?.teamA.label,
          teamB: featured?.teamB.label,
          scoreA: latestSet?.a ?? 0,
          scoreB: latestSet?.b ?? 0,
          setLabel: featured
            ? `Set ${Math.max(featured.sets.length, 1)}`
            : `${event.matches.length} matches`,
          liveMatchCount: event.matches.filter(
            (match) => match.status === "live",
          ).length,
        },
        {
          onPushToken: (token) => {
            void rememberLiveActivityToken(token, client).catch(
              () => undefined,
            );
          },
        },
      );
      const next = [...new Set([...followedEventIds, event.id])];
      await AsyncStorage.setItem(EVENTS_KEY, JSON.stringify(next));
      setFollowedEventIds(next);
      setNotice({
        kind: "done",
        text:
          Platform.OS === "ios"
            ? "This event's scores are on your Lock Screen."
            : "You're following this event.",
      });
    } catch (reason) {
      setNotice({ kind: "problem", text: displayError(reason) });
    }
  }, [client, event, followedEventIds]);

  return {
    ...(followedMatchId ? { followedMatchId } : {}),
    followingEvent: Boolean(eventId && followedEventIds.includes(eventId)),
    ...(notice ? { notice } : {}),
    // A match whose teams are not known yet has nothing to follow.
    canFollowMatch: (match) =>
      Platform.OS === "ios" &&
      match.status !== "completed" &&
      knownTeam(match.teamA) &&
      knownTeam(match.teamB),
    followMatch,
    followEvent,
  };
}
