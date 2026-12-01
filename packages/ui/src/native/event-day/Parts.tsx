import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  numberRollText,
  type NumberRollTextOptions,
  type StatusTone,
  type SyncNoteOptions,
  type SyncState,
  syncNote,
} from "../../tideline/event-day/event-day-core";
import { Icon } from "../icons/Icon";
import { useReducedMotion } from "../motion/reduced-motion";
import { Rise } from "../motion/Rise";
import { ScoreNumerals } from "../motion/score";
import { useTheme } from "../theme/ThemeProvider";
import type { NativeColorRole } from "../tokens";
import type { NumeralsProps } from "../type/Numerals";
import { Text } from "../type/Text";

const chipColors: Record<
  StatusTone,
  { fill: NativeColorRole; ink: NativeColorRole }
> = {
  neutral: { fill: "surface-sunken", ink: "text-2" },
  live: { fill: "live-wash", ink: "live-ink" },
  ok: { fill: "positive-wash", ink: "positive" },
  warn: { fill: "warning-wash", ink: "warning" },
};

export interface StatusChipProps {
  readonly tone?: StatusTone;
  readonly size?: "md" | "sm";
  /** The state in words. Never a bare dot or a colour. */
  readonly children: string;
  readonly style?: StyleProp<ViewStyle>;
}

/** A state in words, as a pill. Only the live tone (the only Solar) carries a dot. */
export function StatusChip({
  tone = "neutral",
  size = "md",
  children,
  style,
}: StatusChipProps) {
  const { colors, tokens } = useTheme();
  const look = chipColors[tone];
  return (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: 6,
          minHeight: size === "sm" ? 22 : 26,
          paddingHorizontal: size === "sm" ? tokens.space["2"] : 10,
          borderRadius: tokens.radius.pill,
          backgroundColor: colors[look.fill],
        },
        style,
      ]}
    >
      {tone === "live" ? (
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: colors.live,
          }}
          testID="status-live-dot"
        />
      ) : null}
      <Text tone={look.ink} variant="micro" weight={500}>
        {children}
      </Text>
    </View>
  );
}

/** The words for a part's state, said in place. Nothing for ready, loading, changed. */
export function SyncStatus({
  state,
  ...options
}: SyncNoteOptions & { readonly state: SyncState }) {
  const note = syncNote(state, options);
  useEffect(() => {
    if (note?.urgent) AccessibilityInfo.announceForAccessibility(note.text);
  }, [note?.urgent, note?.text]);
  if (!note) return null;
  return <StatusChip tone={note.tone}>{note.text}</StatusChip>;
}

export interface NumberRollProps
  extends NumberRollTextOptions, Omit<NumeralsProps, "children"> {
  readonly value: number | string;
  /** Tells screen readers each change (a live score, a court that moved). */
  readonly announce?: boolean;
}

/**
 * A number that changes in place: the changed digits Rise from the baseline
 * (`ScoreNumerals`). Screen readers get the number with its words.
 */
export function NumberRoll({
  value,
  format = String,
  label,
  unit,
  announce = false,
  ...numerals
}: NumberRollProps) {
  const spoken = numberRollText(value, { format, label, unit });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (announce) AccessibilityInfo.announceForAccessibility(spoken);
  }, [announce, spoken]);
  return (
    <View accessibilityLabel={spoken} accessible>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <ScoreNumerals value={format(value)} {...numerals} />
      </View>
    </View>
  );
}

/**
 * The growing line: fresh data is on its way and the old value stays
 * readable. It grows from the left and repeats; under reduced motion it
 * rests as a quiet rule. It keeps its 2 pt whether active or not.
 */
export function UpdatingLine({
  active = true,
  label = "Updating",
}: {
  readonly active?: boolean;
  readonly label?: string;
}) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active || reduceMotion) return;
    const timer = setInterval(() => setTick((value) => value + 1), 1400);
    return () => clearInterval(timer);
  }, [active, reduceMotion]);
  return (
    <View
      accessibilityLabel={active ? label : undefined}
      accessibilityRole={active ? "progressbar" : undefined}
      accessible={active}
      style={{ height: 2, overflow: "hidden" }}
      testID="updating-line"
    >
      {active ? (
        reduceMotion ? (
          <View
            style={{
              flex: 1,
              opacity: 0.35,
              backgroundColor: colors["text-3"],
            }}
          />
        ) : (
          <Rise from="left" mode="grow" style={{ flex: 1 }} trigger={tick}>
            <View style={{ flex: 1, backgroundColor: colors["text-3"] }} />
          </Rise>
        )
      ) : null}
    </View>
  );
}

export interface TimelineRowProps {
  readonly time: string;
  readonly title: string;
  readonly detail?: string;
  /** A `StatusChip`. */
  readonly status?: ReactNode;
  readonly state?: "done" | "now" | "upcoming";
  /** Draws no rule under the last row. */
  readonly last?: boolean;
}

/** One entry of a day: time, what, where and its state in words. */
export function TimelineRow({
  time,
  title,
  detail,
  status,
  state = "upcoming",
  last = false,
}: TimelineRowProps) {
  const { colors, tokens } = useTheme();
  const tone: NativeColorRole = state === "done" ? "text-3" : "text";
  const now = state === "now";
  // At the largest text sizes a row is a column: nothing is squeezed.
  const stacked = useWindowDimensions().fontScale >= 1.6;
  return (
    <View
      accessibilityState={{ selected: now }}
      style={{
        flexDirection: stacked ? "column" : "row",
        alignItems: stacked ? "flex-start" : "center",
        gap: tokens.space["3"],
        paddingVertical: 14,
        paddingHorizontal: now ? tokens.space["3"] : 0,
        marginHorizontal: now ? -tokens.space["3"] : 0,
        borderRadius: now ? 18 : 0,
        backgroundColor: now ? colors["surface-subtle"] : "transparent",
        borderBottomWidth: now || last ? 0 : 1,
        borderBottomColor: colors.line,
      }}
    >
      <Text
        style={stacked ? undefined : { width: 62 }}
        tabular
        tone={tone}
        variant="heading-18"
        weight={500}
      >
        {time}
      </Text>
      <View style={stacked ? undefined : { flex: 1, minWidth: 0 }}>
        <Text tone={tone} variant="label" weight={now ? 500 : 400}>
          {title}
        </Text>
        {detail ? (
          <Text tone={state === "done" ? "text-3" : "text-2"} variant="meta">
            {detail}
          </Text>
        ) : null}
      </View>
      {status}
    </View>
  );
}

export interface PathBranchProps {
  /** "If they win at 11:30". */
  readonly condition: string;
  readonly outcome: string;
  readonly detail?: string;
  /** What follows. Only what the format guarantees. */
  readonly then?: string;
  /** Outlines the branch the viewer is hoping for. */
  readonly lead?: boolean;
}

/** One way the day can go: a condition, what it leads to, what follows. */
export function PathBranch({
  condition,
  outcome,
  detail,
  then,
  lead = false,
}: PathBranchProps) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessible
      style={{
        gap: 6,
        padding: tokens.space["4"],
        borderRadius: tokens.radius["2xl"],
        backgroundColor: lead ? colors.surface : colors["surface-subtle"],
        borderWidth: lead ? 1.5 : 0,
        borderColor: colors.action,
      }}
    >
      <Text tone="text-2" variant="micro">
        {condition}
      </Text>
      <Text variant="label" weight={600}>
        {outcome}
      </Text>
      {detail ? <Text variant="body">{detail}</Text> : null}
      {then ? (
        <View
          style={{
            flexDirection: "row",
            gap: tokens.space["2"],
            paddingTop: tokens.space["2"],
            marginTop: tokens.space["1"],
            borderTopWidth: 1,
            borderTopColor: colors.line,
          }}
        >
          <Icon name="chevron-right" size="inline" tone="text-2" />
          <Text style={{ flex: 1 }} tone="text-2" variant="meta">
            {then}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
