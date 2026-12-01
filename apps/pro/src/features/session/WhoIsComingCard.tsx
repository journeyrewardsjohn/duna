/**
 * "Who's coming" on a session (it replaced the Arrivals card): here, on the
 * way with minutes, no signal, not sharing, sorted by arrival. A large
 * group leads with one line ("14 of 20 here, 3 on the way, next in about 5
 * min") and the people still to come; everyone else is a tap away.
 *
 * The coach can put the summary on the Lock Screen (a Live Activity). It is
 * updated when the number here or the next arrival changes and at most
 * about once a minute, from the server while the app is closed (calendar
 * sessions) and from here while it is open. Players share a bucket of
 * minutes, never a position; the coach's own trip to a calendar session is
 * the earlier opt-in and is unchanged.
 */
import type { WhoIsComing } from "@duna/api";
import { report } from "@duna/observability";
import * as Location from "expo-location";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { summarizeArrivals } from "@duna/core";
import { Icon, Rise, Text, useHaptics, useTheme } from "@duna/ui/native";
import {
  startCoachArrivalBackgroundUpdates,
  stopCoachArrivalBackgroundUpdates,
} from "../../../arrival-location-task";
import { startDunaProLiveActivity } from "../../../live-activities";
import { useProRuntime } from "../../../runtime";
import { Card, SectionHead } from "../../app/ui";
import { ActionButton, PersonRow } from "./parts";
import {
  comingActivity,
  comingActivityDue,
  comingLabel,
  comingNote,
  comingPreview,
  comingTone,
  comingTrailing,
  type ActivitySent,
} from "./who-model";

const OPENS_BEFORE_MS = 60 * 60_000;
const CLOSES_AFTER_MS = 30 * 60_000;

type Activity = NonNullable<
  Awaited<ReturnType<typeof startDunaProLiveActivity>>
>;

/** The preview build's example (nobody's location is read). */
function exampleBoard(input: {
  readonly target: WhoIsComing["target"];
  readonly title: string;
  readonly startsAt: string;
  readonly venueName?: string;
}): WhoIsComing {
  const people = (
    [
      ["Maya Rivera", "here", undefined, true],
      ["Alex Chen", "here", undefined, false],
      ["Mara L.", "on-the-way", 5, false],
      ["Drew Park", "on-the-way", 15, false],
      ["Sam Okafor", "no-signal", undefined, false],
      ["Jo Lindqvist", "not-sharing", undefined, false],
    ] as const
  ).map(([displayName, state, etaMinutes, checkedIn], index) => ({
    personId: `10000000-0000-4000-8000-${String(700 + index).padStart(12, "0")}`,
    displayName,
    isJunior: displayName.endsWith("."),
    state,
    ...(etaMinutes ? { etaMinutes } : {}),
    checkedIn,
  }));
  return {
    target: input.target,
    title: input.title,
    startsAt: input.startsAt,
    endsAt: new Date(Date.parse(input.startsAt) + 90 * 60_000).toISOString(),
    ...(input.venueName ? { placeName: input.venueName } : {}),
    summary: summarizeArrivals(people),
    people,
    asOf: new Date().toISOString(),
  };
}

export function WhoIsComingCard({
  target: givenTarget,
  title,
  startsAt,
  venueName,
}: {
  readonly target: WhoIsComing["target"];
  readonly title: string;
  readonly startsAt: string;
  readonly venueName?: string;
}) {
  const { client, mode } = useProRuntime();
  const { tokens } = useTheme();
  const haptics = useHaptics();
  // A stable target: the parent passes a new object on every render.
  const target = useMemo(
    () => ({ kind: givenTarget.kind, id: givenTarget.id }),
    [givenTarget.id, givenTarget.kind],
  );
  const live = mode === "live" && Boolean(client);
  const example = useMemo(
    () => exampleBoard({ target, title, startsAt, venueName }),
    [startsAt, target, title, venueName],
  );
  const [board, setBoard] = useState<WhoIsComing | null>(live ? null : example);
  const [failure, setFailure] = useState<string | null>(null);
  const [everyone, setEveryone] = useState(false);
  const [onLockScreen, setOnLockScreen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const activity = useRef<Activity | undefined>(undefined);
  const sent = useRef<ActivitySent | undefined>(undefined);
  const watcher = useRef<Location.LocationSubscription | undefined>(undefined);
  const consentedAt = useRef<string | undefined>(undefined);
  const calendar = target.kind === "session";
  const start = Date.parse(startsAt);
  const inWindow = useCallback(() => {
    const now = Date.now();
    return now >= start - OPENS_BEFORE_MS && now < start + CLOSES_AFTER_MS;
  }, [start]);

  const pushActivity = useCallback(async (next: WhoIsComing) => {
    if (!activity.current) return;
    const due = comingActivityDue(sent.current, next, Date.now());
    if (!due) return;
    sent.current = due;
    await activity.current
      .update({ ...comingActivity(next), updatedAt: new Date().toISOString() })
      .catch(() => undefined);
  }, []);

  const refresh = useCallback(async () => {
    if (!live || !client) return;
    try {
      const next = await client.operator.arrival.whoIsComing.query({
        target,
        at: new Date().toISOString(),
      });
      setBoard(next);
      setFailure(null);
      await pushActivity(next);
    } catch (error) {
      setFailure(report(error, { event: "pro.arrival.who_failed" }));
    }
  }, [client, live, pushActivity, target]);

  const endActivity = useCallback(() => {
    const current = activity.current;
    activity.current = undefined;
    sent.current = undefined;
    setOnLockScreen(false);
    if (current) void current.end("immediate").catch(() => undefined);
  }, []);

  const stopSharing = useCallback(async () => {
    watcher.current?.remove();
    watcher.current = undefined;
    setSharing(false);
    await stopCoachArrivalBackgroundUpdates(target.id).catch(() => undefined);
    if (client && live && calendar) {
      await client.operator.stopCoachSessionArrival
        .mutate({ sessionId: target.id })
        .catch(() => undefined);
    }
  }, [calendar, client, live, target.id]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 30_000);
    // The window closes on its own, even if nobody presses Stop.
    const closing = setInterval(() => {
      if (inWindow()) return;
      endActivity();
      void stopSharing();
    }, 60_000);
    return () => {
      clearInterval(timer);
      clearInterval(closing);
      watcher.current?.remove();
      watcher.current = undefined;
    };
  }, [endActivity, inWindow, refresh, stopSharing]);

  const toggleLockScreen = async () => {
    if (onLockScreen) {
      haptics.selection();
      endActivity();
      return;
    }
    if (!board) return;
    if (Platform.OS !== "ios") {
      setMessage("The Lock Screen summary is on iPhone and iPad.");
      return;
    }
    setBusy(true);
    try {
      const started = await startDunaProLiveActivity(
        comingActivity(board),
        (token) => {
          if (!client || !live || !calendar) return;
          void client.operator.registerCoachLiveActivity
            .mutate({
              sessionId: target.id,
              activityId: token.activityId,
              pushToken: token.pushToken,
              environment: __DEV__ ? "sandbox" : "production",
            })
            .then(() =>
              client.operator.arrival.refreshActivity.mutate({
                target,
                at: new Date().toISOString(),
              }),
            )
            .catch(() => undefined);
        },
      );
      if (!started) {
        setMessage(
          "Live Activities are off for Duna Pro. Turn them on in Settings to see who's coming on the Lock Screen.",
        );
        return;
      }
      activity.current = started;
      sent.current = {
        here: board.summary.here,
        nextMinutes: board.summary.nextMinutes,
        sentAt: Date.now(),
      };
      setOnLockScreen(true);
      haptics.confirmed(1);
      setMessage(
        calendar
          ? "On your Lock Screen until the session starts. It changes when someone arrives."
          : "On your Lock Screen. It updates while Duna Pro is open.",
      );
    } finally {
      setBusy(false);
    }
  };

  const publish = async (location: Location.LocationObject) => {
    if (!inWindow() || !client || !consentedAt.current) return;
    await client.operator.publishCoachSessionArrival.mutate({
      sessionId: target.id,
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      accuracyMeters:
        location.coords.accuracy === null
          ? undefined
          : Math.max(0, location.coords.accuracy),
      consentedAt: consentedAt.current,
    });
  };

  /** The coach's own trip, for players of a calendar session (opt-in). */
  const shareMine = async () => {
    if (!inWindow()) {
      setMessage(
        Date.now() < start
          ? "You can share your own ETA from 60 minutes before the session."
          : "This session's arrival window has closed.",
      );
      return;
    }
    if (!live || !client) {
      setMessage("The preview shows who's coming without using location.");
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setMessage("Location stays off. You still see who's coming.");
        return;
      }
      const consent = new Date().toISOString();
      consentedAt.current = consent;
      await publish(
        await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }),
      );
      const background = await Location.requestBackgroundPermissionsAsync();
      const started = background.granted
        ? await startCoachArrivalBackgroundUpdates({
            sessionId: target.id,
            startsAt,
            consentedAt: consent,
          }).catch(() => false)
        : false;
      watcher.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 300,
          timeInterval: 60_000,
        },
        (location) => void publish(location).catch(() => undefined),
      );
      setSharing(true);
      setMessage(
        started
          ? "Players see your ETA until 30 minutes after the start. They never see a map."
          : "Players see your ETA while Duna Pro is open.",
      );
    } catch (error) {
      setFailure(report(error, { event: "pro.arrival.share_failed" }));
    } finally {
      setBusy(false);
    }
  };

  const preview = board ? comingPreview(board) : undefined;
  const rows = board && (everyone || !preview) ? board.people : preview?.rows;

  return (
    <View style={{ gap: tokens.space["2"] }} testID="session-who-is-coming">
      <SectionHead title="Who's coming" />
      <Card>
        <Rise trigger={board?.summary.line ?? "loading"}>
          <View
            accessibilityLabel={
              board
                ? `Who's coming. ${board.summary.line}`
                : "Loading who's coming"
            }
            accessibilityLiveRegion="polite"
            accessible
            style={styles.head}
          >
            <Icon name="directions" size="nav" tone="text-2" />
            <View style={styles.flex}>
              <Text
                testID="who-summary"
                variant={board?.summary.large ? "phone-heading" : "phone-body"}
                weight={600}
              >
                {board ? board.summary.line : "Loading who's coming"}
              </Text>
              {board &&
              (board.summary.noSignal > 0 || board.summary.notSharing > 0) ? (
                <Text tone="text-2" variant="phone-meta">
                  {[
                    board.summary.noSignal > 0
                      ? `${board.summary.noSignal} with no signal yet`
                      : null,
                    board.summary.notSharing > 0
                      ? `${board.summary.notSharing} not sharing`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              ) : null}
            </View>
          </View>
        </Rise>
        {failure ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="danger"
            variant="phone-meta"
          >
            {`Who's coming could not be refreshed. Reference ${failure}.`}
          </Text>
        ) : null}
        {(rows ?? []).map((person) => (
          <View
            accessibilityLabel={comingLabel(person)}
            accessible
            key={person.personId}
          >
            <PersonRow
              dim={person.state === "not-sharing"}
              junior={person.isJunior}
              name={person.displayName}
              note={comingNote(person)}
              trailing={
                <Text
                  tabular
                  tone={comingTone(person)}
                  variant="phone-body"
                  weight={600}
                >
                  {comingTrailing(person)}
                </Text>
              }
            />
          </View>
        ))}
        {board && preview && preview.hidden > 0 ? (
          <ActionButton
            label={
              everyone ? "Show fewer" : `Show everyone (${board.people.length})`
            }
            onPress={() => {
              haptics.selection();
              setEveryone((current) => !current);
            }}
            testID="who-everyone"
          />
        ) : null}
        {board && board.people.length === 0 ? (
          <Text tone="text-2" variant="phone-meta">
            Nobody is signed up yet.
          </Text>
        ) : null}
        <ActionButton
          busy={busy}
          hint="Shows how many are here and the next arrival, updated when it changes"
          icon={onLockScreen ? "close" : "watch"}
          label={
            onLockScreen
              ? "Take it off the Lock Screen"
              : "Put who's coming on the Lock Screen"
          }
          onPress={() => void toggleLockScreen()}
          testID="who-lock-screen"
        />
        {calendar ? (
          <ActionButton
            busy={busy}
            hint="Shares about how many minutes away you are with this session's players, from an hour before to 30 minutes after the start"
            icon={sharing ? "close" : "directions"}
            label={
              sharing ? "Stop sharing my ETA" : "Share my own ETA with players"
            }
            onPress={() => void (sharing ? stopSharing() : shareMine())}
            testID="who-share-mine"
          />
        ) : null}
        <Text tone="text-3" variant="phone-meta">
          Players who share send about how many minutes away they are in the
          hour before, never where they are. It is deleted when the session
          ends.
        </Text>
        {message ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="text-2"
            variant="phone-meta"
          >
            {message}
          </Text>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", gap: 12, alignItems: "center" },
  flex: { flex: 1, gap: 2 },
});
