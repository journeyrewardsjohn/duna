/**
 * Small parts the Pickup host flow and booking management share (M-TOUR):
 * choices, toggles, rows of people, summary lines, a text field and the
 * note for something that did not go through. The sheet they sit in is
 * `sheet.tsx`. Everything reads the theme; nothing here knows a colour.
 */
import type { ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  Switch,
  View,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import {
  Icon,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { isDunaRatingPro } from "@duna/core";
import { ProBadge } from "@duna/ui/native/identity";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { useLargeText } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import { Notice } from "../score/parts";

const PRESSED: ViewStyle = { opacity: 0.72 };

/** A group's label: plain words over what it names. */
export function Label({ children }: { readonly children: string }) {
  return (
    <Text
      accessibilityRole="header"
      tone="text-2"
      variant="phone-meta"
      weight={600}
    >
      {children}
    </Text>
  );
}

/** One of a few choices, each with a sentence about what it means. */
export function ChoiceCard({
  title,
  body,
  selected,
  onPress,
}: {
  readonly title: string;
  readonly body: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={`${title}. ${body}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        if (selected) return;
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.choice,
        {
          borderRadius: tokens.radius.lg,
          padding: tokens.space["3"],
          gap: tokens.space["3"],
          backgroundColor: selected ? colors["action-soft"] : colors.surface,
          borderColor: selected ? colors.action : colors.line,
          borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
        },
        pressed ? PRESSED : null,
      ]}
    >
      <View style={[styles.fill, { gap: 2 }]}>
        <Text variant="phone-body" weight={600}>
          {title}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {body}
        </Text>
      </View>
      {selected ? <Icon name="check" size="control" /> : null}
    </Pressable>
  );
}

/** A wrapping row of pill choices; one is chosen. */
export function ChoiceChips<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: {
  readonly label: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  /** Nothing chosen (a custom time) leaves every chip unchecked. */
  readonly value: T | undefined;
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Label>{label}</Label>
      <View
        accessibilityRole="radiogroup"
        style={[styles.wrap, { gap: tokens.space["2"] }]}
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              key={String(option.value)}
              onPress={() => {
                if (selected) return;
                haptics.selection();
                onChange(option.value);
              }}
              style={({ pressed }) => [
                styles.chip,
                {
                  borderRadius: tokens.radius.pill,
                  paddingHorizontal: tokens.space["4"],
                  backgroundColor: selected ? colors.action : colors.surface,
                  borderColor: selected ? colors.action : colors["line-strong"],
                  opacity: disabled && !selected ? 0.45 : 1,
                },
                pressed ? PRESSED : null,
              ]}
            >
              <Text
                style={{ color: selected ? colors["on-action"] : colors.text }}
                tabular
                variant="phone-body"
                weight={600}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A setting that is on or off, with the sentence that says what it does. */
export function ToggleRow({
  title,
  body,
  value,
  onChange,
}: {
  readonly title: string;
  readonly body: string;
  readonly value: boolean;
  readonly onChange: (next: boolean) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View style={[styles.toggle, { gap: tokens.space["3"] }]}>
      <View style={[styles.fill, { gap: 2 }]}>
        <Text variant="phone-body" weight={600}>
          {title}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {body}
        </Text>
      </View>
      <Switch
        accessibilityHint={body}
        accessibilityLabel={title}
        onValueChange={(next) => {
          haptics.selection();
          onChange(next);
        }}
        trackColor={{ false: colors["line-strong"], true: colors.action }}
        value={value}
      />
    </View>
  );
}

/** A small outlined action in a row: Invite, Remove, Edit. 48 pt to touch. */
export function RowAction({
  label,
  accessibilityLabel,
  onPress,
  icon,
  tone = "text",
  selected,
  disabled = false,
  testID,
}: {
  readonly label: string;
  readonly accessibilityLabel?: string;
  readonly onPress: () => void;
  readonly icon?: GlyphName;
  readonly tone?: "text" | "danger";
  /** A two-way choice (Here / No-show) that is currently the answer. */
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ink = selected ? colors["on-action"] : colors[tone];
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{
        disabled,
        ...(selected === undefined ? {} : { selected }),
      }}
      disabled={disabled}
      hitSlop={4}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.rowAction,
        {
          borderRadius: tokens.radius.pill,
          paddingHorizontal: tokens.space["3"],
          backgroundColor: selected ? colors.action : colors.surface,
          borderColor: selected ? colors.action : colors["line-strong"],
          opacity: disabled ? 0.45 : 1,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {icon ? <Icon color={ink} name={icon} size="inline" /> : null}
      <Text
        maxFontSizeMultiplier={1.6}
        numberOfLines={1}
        style={{ color: ink }}
        variant="phone-meta"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A person in a list: their mark, name, one line, and what can be done. */
export function PersonRow({
  name,
  photoUrl,
  meta,
  note,
  badge,
  rating,
  trailing,
}: {
  readonly name: string;
  /** Their Duna Rating: the Pro badge shows beside the name from 6.0. */
  readonly rating?: number | null;
  readonly photoUrl?: string;
  readonly meta?: string;
  readonly note?: string;
  readonly badge?: {
    readonly icon: GlyphName;
    readonly tone: "positive" | "action" | "warning";
  };
  readonly trailing?: ReactNode;
}) {
  const { tokens } = useTheme();
  const large = useLargeText();
  return (
    <View
      style={[
        large ? styles.stack : styles.person,
        { gap: tokens.space["3"], paddingVertical: tokens.space["2"] },
      ]}
    >
      <View
        accessibilityLabel={[
          name,
          isDunaRatingPro(rating) ? "Pro" : null,
          meta,
          note,
        ]
          .filter(Boolean)
          .join(". ")}
        accessible
        style={[
          styles.person,
          large ? null : styles.fill,
          { gap: tokens.space["3"] },
        ]}
      >
        <PersonAvatar badge={badge} name={name} photoUrl={photoUrl} size={44} />
        <View style={[styles.fill, { gap: 2 }]}>
          <View style={[styles.nameLine, { gap: tokens.space["1"] }]}>
            <Text
              numberOfLines={2}
              style={styles.shrink}
              variant="phone-body"
              weight={600}
            >
              {name}
            </Text>
            <ProBadge rating={rating} />
          </View>
          {meta ? (
            <Text tone="text-2" variant="phone-meta">
              {meta}
            </Text>
          ) : null}
          {note ? (
            <Text numberOfLines={2} tone="text-2" variant="phone-meta">
              {note}
            </Text>
          ) : null}
        </View>
      </View>
      {trailing ? (
        <View style={[styles.person, { gap: tokens.space["2"] }]}>
          {trailing}
        </View>
      ) : null}
    </View>
  );
}

/** A fact in a summary: what it is, then its value. Stacks at large text. */
export function DetailLine({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}) {
  const { tokens } = useTheme();
  const large = useLargeText();
  return (
    <View
      accessibilityLabel={`${label}: ${value}`}
      accessible
      style={[
        large ? styles.stack : styles.detail,
        { gap: large ? 2 : tokens.space["3"] },
      ]}
    >
      <Text
        style={large ? null : styles.detailLabel}
        tone="text-2"
        variant="phone-meta"
      >
        {label}
      </Text>
      <Text
        style={large ? null : styles.detailValue}
        tabular
        variant="phone-body"
        weight={600}
      >
        {value}
      </Text>
    </View>
  );
}

/** A labelled text field: the label is its name to a screen reader too. */
export function TextField({
  label,
  hint,
  style,
  multiline,
  ...props
}: TextInputProps & { readonly label: string; readonly hint?: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["1"] }}>
      <Text tone="text-2" variant="phone-meta" weight={600}>
        {label}
      </Text>
      <DunaTextInput
        accessibilityHint={hint}
        accessibilityLabel={label}
        multiline={multiline}
        {...props}
        style={[
          styles.input,
          {
            backgroundColor: colors.surface,
            borderColor: colors["border-control"],
            borderRadius: tokens.radius.md,
            minHeight: multiline ? 96 : 48,
          },
          multiline ? styles.inputTop : null,
          style,
        ]}
      />
      {hint ? (
        <Text tone="text-2" variant="phone-meta">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** Why something did not go through, with the reference support can use. */
export function ErrorNote({
  message,
  reference,
}: {
  readonly message: string;
  readonly reference?: string;
}) {
  return (
    <Notice title={message} tone="danger">
      {reference ? `Reference ${reference}` : undefined}
    </Notice>
  );
}

/** A hairline between rows of one card. */
export function Hairline() {
  const { colors } = useTheme();
  return (
    <View
      style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line }}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  nameLine: { flexDirection: "row", alignItems: "center" },
  choice: { flexDirection: "row", alignItems: "center", minHeight: 56 },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  chip: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  toggle: { flexDirection: "row", alignItems: "center", minHeight: 56 },
  rowAction: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
  },
  person: { flexDirection: "row", alignItems: "center" },
  stack: { flexDirection: "column", alignItems: "stretch" },
  detail: { flexDirection: "row", alignItems: "flex-start" },
  detailLabel: { width: 112 },
  detailValue: { flex: 1 },
  input: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  inputTop: { textAlignVertical: "top" },
});
