/**
 * Form parts for Pro's whole-window flows (Create, notes, Messages, Ask
 * Duna) on the Duna Design System: a labelled field, a section with one
 * heading, and a yes / no row with a line of explanation. Colours come from
 * the theme's roles; text sizes follow Dynamic Type.
 */
import { StyleSheet, Switch, View } from "react-native";
import { Text, useTheme } from "@duna/ui/native";
import type { ReactNode } from "react";
import type { TextInputProps } from "react-native";
import { DunaTextInput } from "../features/session/duna-text";

export function Field({
  label,
  hint,
  suffix,
  error,
  testID,
  ...input
}: {
  readonly label: string;
  /** One line under the field: what to type, in plain words. */
  readonly hint?: string;
  /** A unit after the value ("USD", "credits"). */
  readonly suffix?: string;
  readonly error?: string;
  readonly testID?: string;
} & Omit<TextInputProps, "style">) {
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Text variant="phone-meta" weight={600}>
        {label}
      </Text>
      <View style={styles.inputRow}>
        <DunaTextInput
          accessibilityHint={hint}
          accessibilityLabel={suffix ? `${label}, ${suffix}` : label}
          autoCapitalize="sentences"
          {...input}
          style={[styles.input, error ? { borderColor: colors.danger } : null]}
          testID={testID}
        />
        {suffix ? (
          <Text tone="text-2" variant="phone-meta" weight={600}>
            {suffix}
          </Text>
        ) : null}
      </View>
      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          tone="danger"
          variant="phone-meta"
        >
          {error}
        </Text>
      ) : hint ? (
        <Text tone="text-2" variant="phone-meta">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** A group of fields under one heading, on a card. */
export function FormSection({
  title,
  line,
  children,
  testID,
}: {
  readonly title: string;
  readonly line?: string;
  readonly children: ReactNode;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={{
        gap: tokens.space["4"],
        padding: tokens.space["4"],
        borderRadius: tokens.radius.xl,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: colors.line,
        backgroundColor: colors.surface,
      }}
      testID={testID}
    >
      <View style={{ gap: tokens.space["1"] }}>
        <Text accessibilityRole="header" variant="phone-heading">
          {title}
        </Text>
        {line ? (
          <Text tone="text-2" variant="phone-meta">
            {line}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** A yes / no with its consequence in a line. */
export function ToggleRow({
  title,
  line,
  value,
  onChange,
  testID,
}: {
  readonly title: string;
  readonly line?: string;
  readonly value: boolean;
  readonly onChange: (value: boolean) => void;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.toggle, { gap: tokens.space["3"] }]}>
      <View style={styles.grow}>
        <Text variant="phone-body" weight={600}>
          {title}
        </Text>
        {line ? (
          <Text tone="text-2" variant="phone-meta">
            {line}
          </Text>
        ) : null}
      </View>
      <Switch
        accessibilityHint={line}
        accessibilityLabel={title}
        onValueChange={onChange}
        testID={testID}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  toggle: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: 2 },
});
