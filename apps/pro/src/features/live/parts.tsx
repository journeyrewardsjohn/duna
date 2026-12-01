/**
 * Small parts the Pro event-day screens share: the row a screen draws on its
 * own dark surface (Back and one action), filter chips, a reason field and
 * a team's initials marks.
 */
import { StatusBar } from "expo-status-bar";
import { Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { Avatar } from "../../shared/Avatar";
import { DunaTextInput } from "../session/duna-text";

const PRESSED = { opacity: 0.72 } as const;

export function SurfaceTopRow({
  backLabel,
  onBack,
  action,
}: {
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly action?: {
    readonly label: string;
    readonly icon: GlyphName;
    readonly onPress: () => void;
    readonly testID?: string;
  };
}) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  return (
    <View style={styles.top}>
      <StatusBar style="light" />
      <Pressable
        accessibilityLabel={`Back to ${backLabel}`}
        accessibilityRole="button"
        hitSlop={8}
        onPress={onBack}
        style={({ pressed }) => [styles.back, pressed ? PRESSED : null]}
        testID="live-back"
      >
        <Icon color={colors["on-sf"]} name="chevron-left" size="control" />
        <Text
          maxFontSizeMultiplier={1.6}
          style={{ color: colors["on-sf"] }}
          variant="phone-body"
          weight={600}
        >
          {backLabel}
        </Text>
      </Pressable>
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

export interface ChipOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly count?: number;
}

/** A row of choices; the chosen one is outlined in ink. One selection haptic. */
export function ChoiceChips<T extends string>({
  options,
  value,
  onChange,
  label,
  testID,
}: {
  readonly options: readonly ChipOption<T>[];
  readonly value: T | null;
  readonly onChange: (value: T) => void;
  readonly label: string;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="tablist"
      style={[styles.chips, { gap: tokens.space["2"] }]}
      testID={testID}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            accessibilityLabel={
              option.count === undefined
                ? option.label
                : `${option.label}, ${option.count}`
            }
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={option.value}
            onPress={() => {
              if (!selected) haptics.selection();
              onChange(option.value);
            }}
            style={({ pressed }) => [
              styles.chip,
              {
                borderRadius: tokens.radius.pill,
                borderColor: selected ? colors.action : colors.line,
                borderWidth: selected ? 1.5 : 1,
                backgroundColor: selected ? colors.surface : "transparent",
              },
              pressed ? PRESSED : null,
            ]}
            testID={testID ? `${testID}-${option.value}` : undefined}
          >
            <Text variant="phone-meta" weight={600}>
              {option.label}
            </Text>
            {option.count === undefined ? null : (
              <Text tabular tone="text-2" variant="phone-meta" weight={600}>
                {String(option.count)}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Why: every change to the day carries a reason (it goes in the audit log). */
export function ReasonField({
  value,
  onChange,
  suggestions,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly suggestions: readonly string[];
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Text variant="phone-meta" weight={600}>
        Why
      </Text>
      <DunaTextInput
        accessibilityLabel="Reason"
        maxLength={500}
        onChangeText={onChange}
        placeholder="A few words for the record"
        style={[
          styles.input,
          {
            borderRadius: tokens.radius.lg,
            borderColor: colors.line,
            backgroundColor: colors.surface,
            paddingHorizontal: tokens.space["3"],
          },
        ]}
        testID="live-reason"
        value={value}
      />
      <View style={[styles.chips, { gap: tokens.space["2"] }]}>
        {suggestions.map((suggestion) => (
          <Pressable
            accessibilityRole="button"
            key={suggestion}
            onPress={() => {
              haptics.selection();
              onChange(suggestion);
            }}
            style={[
              styles.chip,
              {
                borderRadius: tokens.radius.pill,
                borderColor: colors.line,
                borderWidth: 1,
              },
            ]}
          >
            <Text tone="text-2" variant="phone-meta">
              {suggestion}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    (words[0]?.[0] ?? "") + (words.length > 1 ? (words.at(-1)?.[0] ?? "") : "")
  ).toUpperCase();
}

/** A team ("Mara Lewis / Theo Park") as overlapping initials marks. */
export function TeamMarks({
  name,
  size = 30,
  ground,
}: {
  readonly name: string;
  readonly size?: number;
  readonly ground: string;
}) {
  const people = name
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 3);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.marks}
    >
      {people.map((person, index) => (
        <View
          key={`${person}-${index}`}
          style={{
            marginLeft: index === 0 ? 0 : -Math.round(size * 0.26),
            borderRadius: size,
            borderWidth: 2,
            borderColor: ground,
          }}
        >
          <Avatar id={person} initials={initials(person)} size={size} />
        </View>
      ))}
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
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    marginLeft: -6,
    paddingRight: 8,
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
  chips: { flexDirection: "row", flexWrap: "wrap" },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
  },
  input: { minHeight: 48, borderWidth: 1 },
  marks: { flexDirection: "row", alignItems: "center" },
});
