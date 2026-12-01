/**
 * The calendar's parts on the Duna Design System: the view switch, one
 * calendar row (time rail, kind, title, place and people, the forecast as a
 * mark with words), the month grid and a roster's initials. Colours are the
 * theme's roles only; nothing here is live, so nothing is Solar.
 */
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { personInitials } from "./calendar-format";
import {
  dayCountWords,
  longDate,
  type CalendarRow,
  type MonthCell,
} from "./calendar-model";

const PRESSED = { transform: [{ scale: 0.98 }], opacity: 0.86 } as const;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** One choice of a few, as a segmented control. Stacks at the largest text sizes. */
export function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
  testID,
}: {
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly testID: string;
}) {
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const stacked = useWindowDimensions().fontScale >= 1.6;
  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="radiogroup"
      style={[
        styles.segments,
        stacked ? styles.segmentsStacked : null,
        {
          backgroundColor: colors["surface-sunken"],
          borderRadius: tokens.radius.lg,
        },
      ]}
      testID={testID}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, selected }}
            key={option.value}
            onPress={() => {
              if (!selected) haptics.selection();
              onChange(option.value);
            }}
            style={[
              styles.segment,
              stacked ? styles.segmentStacked : null,
              {
                borderRadius: tokens.radius.md,
                backgroundColor: selected ? colors.surface : "transparent",
              },
            ]}
            testID={`${testID}-${option.value}`}
          >
            <Text
              style={styles.center}
              variant="phone-meta"
              weight={selected ? 600 : 500}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Up to five initials of a roster, then "+3". Read as a count. */
export function RosterInitials({
  names,
}: {
  readonly names: readonly string[];
}) {
  const { colors } = useTheme();
  if (names.length === 0) return null;
  return (
    <View
      accessibilityLabel={`${names.length} on the roster`}
      accessible
      style={styles.initials}
    >
      {names.slice(0, 5).map((name, index) => (
        <View
          key={`${name}-${index}`}
          style={[
            styles.initial,
            {
              backgroundColor: colors["surface-sunken"],
              borderColor: colors.surface,
            },
          ]}
        >
          <Text
            maxFontSizeMultiplier={1.3}
            tone="text-2"
            variant="micro"
            weight={600}
          >
            {personInitials(name)}
          </Text>
        </View>
      ))}
      {names.length > 5 ? (
        <Text tabular tone="text-2" variant="phone-meta" weight={600}>
          {`+${names.length - 5}`}
        </Text>
      ) : null}
    </View>
  );
}

/** One thing on the calendar: 56 pt or taller, the time rail on the left. */
export function EntryRow({
  row,
  forecast,
  roster,
  onPress,
}: {
  readonly row: CalendarRow;
  readonly forecast?: {
    readonly glyph: Parameters<typeof Icon>[0]["name"] | null;
    readonly words: string;
  } | null;
  readonly roster: readonly string[];
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={
        row.opens === "session" ? "Opens the session" : "Opens the details"
      }
      accessibilityLabel={row.spoken}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.row,
        {
          paddingVertical: tokens.space["3"],
          paddingHorizontal: tokens.space["3"],
          borderRadius: tokens.radius.lg,
          backgroundColor: row.blocked
            ? colors["surface-sunken"]
            : colors.surface,
          borderColor: colors.line,
        },
        pressed ? PRESSED : null,
      ]}
      testID={`calendar-entry-${row.id}`}
    >
      <View style={styles.rail}>
        <Text tabular variant="phone-meta" weight={600}>
          {row.start}
        </Text>
        <Text tabular tone="text-2" variant="phone-meta">
          {row.end}
        </Text>
      </View>
      <View style={styles.rowText}>
        <View style={styles.kind}>
          <Icon name={row.icon} size="chip" tone="text-2" />
          <Text
            style={styles.shrink}
            tone="text-2"
            variant="phone-meta"
            weight={600}
          >
            {row.kind}
          </Text>
        </View>
        <Text
          tone={row.blocked ? "text-2" : "text"}
          variant="phone-body"
          weight={600}
        >
          {row.title}
        </Text>
        {row.meta ? (
          <Text tone="text-2" variant="phone-meta">
            {row.meta}
          </Text>
        ) : null}
        {forecast ? (
          <View style={styles.kind}>
            {forecast.glyph ? (
              <Icon name={forecast.glyph} size="chip" tone="text-2" />
            ) : null}
            <Text tabular tone="text-2" variant="phone-meta">
              {forecast.words}
            </Text>
          </View>
        ) : null}
        {row.blocked ? null : <RosterInitials names={roster} />}
      </View>
      <Icon name="chevron-right" size="inline" tone="text-3" />
    </Pressable>
  );
}

/** A month as weeks of days; each day says how much is on it. */
export function MonthGrid({
  weeks,
  counts,
  selected,
  today,
  onSelect,
}: {
  readonly weeks: readonly (readonly MonthCell[])[];
  readonly counts: ReadonlyMap<string, number>;
  readonly selected: string;
  readonly today: string;
  readonly onSelect: (date: string) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View
      accessibilityLabel="Month"
      accessibilityRole="radiogroup"
      style={{ gap: tokens.space["1"] }}
      testID="calendar-month"
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.week}
      >
        {WEEKDAYS.map((name) => (
          <View key={name} style={styles.weekday}>
            <Text maxFontSizeMultiplier={1.4} tone="text-3" variant="micro">
              {name}
            </Text>
          </View>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]!.date} style={styles.week}>
          {week.map((cell) => {
            const count = counts.get(cell.date) ?? 0;
            const active = cell.date === selected;
            return (
              <Pressable
                accessibilityLabel={`${longDate(cell.date)}${
                  cell.date === today ? ", today" : ""
                }, ${dayCountWords(count)}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: active, selected: active }}
                key={cell.date}
                onPress={() => {
                  if (!active) haptics.selection();
                  onSelect(cell.date);
                }}
                style={({ pressed }) => [
                  styles.cell,
                  {
                    borderRadius: tokens.radius.md,
                    backgroundColor: active ? colors.action : "transparent",
                    borderColor:
                      cell.date === today && !active
                        ? colors["line-strong"]
                        : "transparent",
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
                testID={`calendar-month-${cell.date}`}
              >
                <Text
                  maxFontSizeMultiplier={1.4}
                  tabular
                  tone={active ? "on-action" : cell.inMonth ? "text" : "text-3"}
                  variant="phone-meta"
                  weight={600}
                >
                  {String(cell.day)}
                </Text>
                <Text
                  maxFontSizeMultiplier={1.3}
                  tabular
                  tone={active ? "on-action" : "text-2"}
                  variant="micro"
                >
                  {count === 0 ? "—" : String(count)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  shrink: { flexShrink: 1 },
  segments: { flexDirection: "row", padding: 4, gap: 4 },
  segmentsStacked: { flexDirection: "column" },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  segmentStacked: { flex: 0 },
  initials: { flexDirection: "row", alignItems: "center", gap: 6 },
  initial: {
    minWidth: 28,
    minHeight: 28,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    minHeight: 56,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rail: { minWidth: 72, gap: 2 },
  rowText: { flex: 1, minWidth: 0, gap: 4 },
  kind: { flexDirection: "row", alignItems: "center", gap: 6 },
  week: { flexDirection: "row", gap: 2 },
  weekday: { flex: 1, alignItems: "center", paddingVertical: 2 },
  cell: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    paddingVertical: 4,
  },
});
