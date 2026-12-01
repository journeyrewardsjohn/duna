/**
 * Reach (M-LIVE): the card on Today when the club has an event live or
 * today. One tap to Courts. A glass pane on Today's Night court band, with
 * the event's name and whether it is live. It shows no money.
 */
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  Rise,
  StatusChip,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useProRuntime } from "../../../runtime";
import { BandGlass } from "../../app/Band";
import { useShell } from "../../app/ShellContext";
import { clubEventsToday, type ClubEventReach } from "./desk-model";
import { previewDeskEvent } from "./preview-desk";

const PRESSED = { opacity: 0.9, transform: [{ scale: 0.985 }] } as const;

export function useClubEventsToday(): readonly ClubEventReach[] {
  const { mode, workspace } = useProRuntime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5 * 60_000);
    return () => clearInterval(timer);
  }, []);
  return useMemo(() => {
    if (mode === "preview")
      return [
        {
          sessionId: previewDeskEvent.id,
          title: previewDeskEvent.title,
          live: true,
        },
      ];
    return clubEventsToday(workspace?.sessions ?? [], now);
  }, [mode, now, workspace?.sessions]);
}

export function TodayLiveCard() {
  const events = useClubEventsToday();
  const shell = useShell();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const event = events[0];
  if (!event) return null;
  const more = events.length - 1;
  return (
    <Rise>
      <Pressable
        accessibilityHint="Opens Courts for this event"
        accessibilityLabel={`${event.title}. ${event.live ? "Live now" : "Today"}. Run the courts.`}
        accessibilityRole="button"
        onPress={() => {
          haptics.confirmed(0);
          shell.open("events", { entryId: event.sessionId });
        }}
        style={({ pressed }) => (pressed ? PRESSED : null)}
        testID="today-live-card"
      >
        <BandGlass
          style={{
            paddingVertical: tokens.space["4"],
            paddingHorizontal: tokens.space["4"],
            gap: tokens.space["2"],
          }}
        >
          <View style={[styles.row, { gap: tokens.space["2"] }]}>
            <StatusChip size="sm" tone={event.live ? "live" : "neutral"}>
              {event.live ? "Live now" : "Today"}
            </StatusChip>
            <Text
              numberOfLines={1}
              style={[styles.flex, { color: colors["on-sf-muted"] }]}
              variant="phone-meta"
            >
              {more > 0 ? `${event.title} and ${more} more` : event.title}
            </Text>
          </View>
          <View style={[styles.row, { gap: tokens.space["3"] }]}>
            <View style={styles.flex}>
              <Text
                style={{ color: colors["on-sf"] }}
                variant="heading-24"
                weight={500}
              >
                Run the courts
              </Text>
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                Assign, call teams, delay and score from the sand
              </Text>
            </View>
            <Icon color={colors["on-sf"]} name="chevron-right" size="nav" />
          </View>
        </BandGlass>
      </Pressable>
    </Rise>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  flex: { flex: 1, minWidth: 0 },
});
