/**
 * Small parts the event-day screens share: the Back row a screen draws on
 * its own surface, team avatars, and the words for where a player is.
 */
import { StatusBar } from "expo-status-bar";
import { useContext, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  StatusChip,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
  type StatusTone,
} from "@duna/ui/native";
import { RouteChromeContext } from "../../app/ShellContext";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { clockText, courtNumber } from "./day-model";
import type { PlayerStatus } from "./types";
import { BackControl } from "../../shared/BackControl";

const PRESSED = { opacity: 0.72 } as const;

/**
 * Back (and one action) on the screen's own dark surface. Absent side by
 * side, where the pane has nothing to go back to. Sets the status bar light
 * while this surface is what the bar sits over.
 */
export function SurfaceTopRow({
  action,
}: {
  readonly action?: {
    readonly label: string;
    readonly icon: GlyphName;
    readonly onPress: () => void;
    readonly testID?: string;
  };
}) {
  const chrome = useContext(RouteChromeContext);
  const haptics = useHaptics();
  const { colors } = useTheme();
  if (!chrome.onBack && !action)
    return chrome.ownsStatusBar ? <StatusBar style="light" /> : null;
  return (
    <View style={styles.top}>
      {chrome.ownsStatusBar ? <StatusBar style="light" /> : null}
      {chrome.onBack ? (
        <BackControl
          onPress={chrome.onBack}
          testID="event-back"
          to={chrome.backLabel}
          tone="surface"
        />
      ) : (
        <View />
      )}
      {action ? (
        <Pressable
          accessibilityLabel={action.label}
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            haptics.selection();
            action.onPress();
          }}
          style={({ pressed }) => [
            styles.action,
            {
              backgroundColor: colors["glass-fill"],
              borderColor: colors["glass-edge"],
            },
            pressed ? PRESSED : null,
          ]}
          testID={action.testID}
        >
          <Icon color={colors["on-sf"]} name={action.icon} size="inline" />
          <Text
            maxFontSizeMultiplier={1.4}
            style={{ color: colors["on-sf"] }}
            variant="phone-meta"
            weight={600}
          >
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * A match row that opens the match (M-NAV): every row of a day, a schedule
 * and a bracket path is one. `label` is what VoiceOver reads for the row.
 */
export function MatchLink({
  label,
  onOpen,
  testID,
  children,
}: {
  readonly label: string;
  readonly onOpen: () => void;
  readonly testID?: string;
  readonly children: ReactNode;
}) {
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint="Opens the match"
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onOpen();
      }}
      style={({ pressed }) => (pressed ? PRESSED : null)}
      testID={testID}
    >
      {children}
    </Pressable>
  );
}

/** The players of a team name ("Mara Lewis / Theo Park"), as people. */
export function teamPeople(name: string): string[] {
  return name
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
}

/** A team as overlapping initials marks; the viewer's own carries the ring. */
export function TeamAvatars({
  name,
  size = 34,
  ring = false,
  ground,
}: {
  readonly name: string;
  readonly size?: number;
  readonly ring?: boolean;
  /** The colour behind the marks (their separating edge). */
  readonly ground: string;
}) {
  const people = teamPeople(name).slice(0, 3);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.avatars}
    >
      {people.map((person, index) => (
        <View
          key={`${person}-${index}`}
          style={{
            marginLeft: index === 0 ? 0 : -Math.round(size * 0.24),
            borderRadius: size,
            borderWidth: 2,
            borderColor: ground,
          }}
        >
          <PersonAvatar name={person} ring={ring} size={size} />
        </View>
      ))}
    </View>
  );
}

/** Where a player is, as the search result and the player page say it. */
export function statusWords(
  status: PlayerStatus,
  timezone: string,
): { readonly tone: StatusTone; readonly text: string } {
  const court = status.court ? String(status.court.name) : undefined;
  const short = status.court
    ? typeof courtNumber(status.court.name) === "number"
      ? `Court ${courtNumber(status.court.name)}`
      : status.court.name
    : undefined;
  switch (status.kind) {
    case "live":
      return { tone: "live", text: short ?? "Playing now" };
    case "called":
      return { tone: "warn", text: short ? `Called, ${short}` : "Called" };
    case "next":
      return {
        tone: "neutral",
        text:
          [
            court,
            status.scheduledAt
              ? clockText(status.scheduledAt, timezone)
              : undefined,
          ]
            .filter(Boolean)
            .join(", ") || "Up next",
      };
    case "waiting":
      return { tone: "neutral", text: "Waiting for a court" };
    case "done":
      return {
        tone: "neutral",
        text: status.place ? `Finished, place ${status.place}` : "Finished",
      };
    default:
      return { tone: "neutral", text: "No match yet" };
  }
}

export function StatusWords({
  status,
  timezone,
}: {
  readonly status: PlayerStatus;
  readonly timezone: string;
}) {
  const words = statusWords(status, timezone);
  return <StatusChip tone={words.tone}>{words.text}</StatusChip>;
}

/** A section on the reading ground: its heading and what follows. */
export function Section({
  title,
  note,
  children,
  testID,
}: {
  readonly title: string;
  readonly note?: string;
  readonly children: ReactNode;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["3"] }} testID={testID}>
      <View style={{ gap: tokens.space["1"] }}>
        <Text accessibilityRole="header" variant="phone-heading">
          {title}
        </Text>
        {note ? (
          <Text tone="text-2" variant="phone-meta">
            {note}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  avatars: { flexDirection: "row", alignItems: "center" },
});
