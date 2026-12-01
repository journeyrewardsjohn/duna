/**
 * Reach (M-LIVE): the card at the top of Play, and in Find's results, when
 * the person has an event today or live. On a Night court surface, with the
 * saved answer when the phone has one ("Court 7, 10:40 AM"), so the court is
 * one glance from the app's first screen and one tap from the full day.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  Rise,
  StatusChip,
  Surface,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { loadDayCache } from "./day-cache";
import { dayAnswer, voiceOf } from "./day-model";
import { previewEvent, previewLiveDay } from "./preview-event-day";
import { liveEventReach, type LiveEventReach } from "./reach-model";

const PRESSED = { opacity: 0.9, transform: [{ scale: 0.985 }] } as const;

/** The person's event that is live or today, if any. */
export function useLiveEventReach(): LiveEventReach | null {
  const { dashboard, mode } = usePlayerRuntime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5 * 60_000);
    return () => clearInterval(timer);
  }, []);
  return useMemo(() => {
    if (mode === "preview")
      return {
        target: previewEvent.slug,
        title: previewEvent.title,
        venueName: "Manhattan Beach Pier",
        live: true,
        startsAt: new Date(now).toISOString(),
      };
    if (!dashboard) return null;
    return liveEventReach({
      bookings: dashboard.bookings,
      events: dashboard.events,
      playerId: dashboard.player.id,
      nowMs: now,
    });
  }, [dashboard, mode, now]);
}

/** The saved answer for the card: read from the phone, never fetched here. */
function useSavedAnswer(reach: Pick<LiveEventReach, "target" | "personId">) {
  const { mode } = usePlayerRuntime();
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const say = (
      day: Parameters<typeof dayAnswer>[0],
      self: boolean,
    ): string | null => {
      if (!day) return null;
      const answer = dayAnswer(day, voiceOf(day.person.name, self));
      if (answer.kind === "court")
        return [answer.courtName, answer.time].filter(Boolean).join(", ");
      if (answer.kind === "no-court")
        return answer.time ? `Next match ${answer.time}` : "Next match to come";
      return answer.kind === "done" ? answer.headline : null;
    };
    if (mode === "preview") {
      setLine(say(previewLiveDay("normal", Date.now()).day, true));
      return;
    }
    void loadDayCache(
      AsyncStorage,
      reach.target,
      reach.personId,
      Date.now(),
    ).then((saved) => {
      if (active) setLine(say(saved?.day, !reach.personId));
    });
    return () => {
      active = false;
    };
  }, [mode, reach.target, reach.personId]);
  return line;
}

export function LiveEventCard({
  reach,
  testID = "live-event-card",
}: {
  readonly reach: Pick<
    LiveEventReach,
    "target" | "title" | "live" | "personId" | "personName"
  > & { readonly venueName?: string };
  readonly testID?: string;
}) {
  const shell = useShell();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const saved = useSavedAnswer(reach);
  const who = reach.personName
    ? `${reach.personName.split(/\s+/)[0]}'s day`
    : "Your day";
  const headline = saved ?? (reach.live ? "Open your day" : "Today");
  return (
    <Rise>
      <Pressable
        accessibilityHint="Opens the event day: the court, the time and what happens next"
        accessibilityLabel={`${reach.title}. ${reach.live ? "Live now" : "Today"}. ${headline}.`}
        accessibilityRole="button"
        onPress={() => {
          haptics.confirmed(0);
          shell.open("eventDay", {
            targetId: reach.target,
            ...(reach.personId ? { personId: reach.personId } : {}),
          });
        }}
        style={({ pressed }) => (pressed ? PRESSED : null)}
        testID={testID}
      >
        <Surface
          radius="card"
          style={{ padding: tokens.space["4"], gap: tokens.space["2"] }}
          variant="night-court"
        >
          <View style={[styles.row, { gap: tokens.space["2"] }]}>
            <StatusChip size="sm" tone={reach.live ? "live" : "neutral"}>
              {reach.live ? "Live now" : "Today"}
            </StatusChip>
            <Text
              numberOfLines={1}
              style={[styles.flex, { color: colors["on-sf-muted"] }]}
              variant="phone-meta"
            >
              {[reach.title, reach.venueName].filter(Boolean).join(", ")}
            </Text>
          </View>
          <View style={[styles.row, { gap: tokens.space["3"] }]}>
            <View style={styles.flex}>
              <Text
                style={{ color: colors["on-sf"] }}
                tabular
                variant="heading-24"
                weight={500}
              >
                {headline}
              </Text>
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                {`${who}, the court map and what happens next`}
              </Text>
            </View>
            <Icon color={colors["on-sf"]} name="chevron-right" size="nav" />
          </View>
        </Surface>
      </Pressable>
    </Rise>
  );
}

/** Play: the card when there is an event today or live; nothing otherwise. */
export function PlayLiveEventCard() {
  const reach = useLiveEventReach();
  return reach ? <LiveEventCard reach={reach} /> : null;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  flex: { flex: 1, minWidth: 0 },
});
