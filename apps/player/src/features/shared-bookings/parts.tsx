/**
 * Small parts the shared-booking screens share (SPLIT): the action button
 * (56 pt when it is the one primary action, 48 pt otherwise, single flight,
 * a haptic on press), the confirm-first prompt, the "How it works" sheet
 * that renders Duna's own rule words, and the refusal note that always
 * carries a way forward.
 */
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { sharedBookingRules, type RuleSection } from "@duna/core";
import {
  ButtonLoader,
  Icon,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { AdaptiveSheet } from "@duna/ui/native/layout";
import { SheetHeader } from "../booking/court/sheets";

export function SharedAction({
  label,
  onPress,
  kind = "primary",
  busy = false,
  disabled = false,
  icon,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly kind?: "primary" | "secondary" | "quiet";
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly icon?: GlyphName;
  readonly accessibilityLabel?: string;
  readonly accessibilityHint?: string;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const primary = kind === "primary";
  const ink = primary
    ? disabled
      ? colors["text-disabled"]
      : colors["on-action"]
    : colors.text;
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.action,
        {
          minHeight: primary ? 56 : 48,
          borderRadius: tokens.radius.pill,
          paddingHorizontal: tokens.space["4"],
          gap: tokens.space["2"],
          backgroundColor: primary
            ? disabled
              ? colors["action-disabled"]
              : colors.action
            : kind === "secondary"
              ? colors.surface
              : "transparent",
          borderColor:
            kind === "secondary" ? colors["line-strong"] : "transparent",
          opacity: pressed ? 0.8 : 1,
        },
      ]}
      testID={testID}
    >
      {busy ? (
        <ButtonLoader color={ink} />
      ) : (
        <>
          {icon ? <Icon color={ink} name={icon} size="control" /> : null}
          <Text
            maxFontSizeMultiplier={2}
            style={[styles.actionText, { color: ink }]}
            variant="phone-body"
            weight={600}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

/** A person confirms first. Resolves true only on the confirming button. */
export function confirmFirst(input: {
  readonly title: string;
  readonly message: string;
  readonly confirm: string;
  readonly destructive?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      input.title,
      input.message,
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        {
          text: input.confirm,
          style: input.destructive ? "destructive" : "default",
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** The server's refusal, in its words, with the way forward beside it. */
export function Refusal({
  message,
  reference,
  action,
}: {
  readonly message: string;
  readonly reference?: string;
  readonly action?: { readonly label: string; readonly onPress: () => void };
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={{
        backgroundColor: colors["warning-wash"],
        borderRadius: tokens.radius.lg,
        padding: tokens.space["3"],
        gap: tokens.space["2"],
      }}
    >
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <Icon name="alert" size="inline" tone="warning" />
        <View style={styles.fill}>
          <Text variant="phone-meta" weight={600}>
            {message}
          </Text>
          {reference ? (
            <Text tone="text-2" variant="phone-meta">
              {`Reference ${reference}`}
            </Text>
          ) : null}
        </View>
      </View>
      {action ? (
        <SharedAction
          kind="secondary"
          label={action.label}
          onPress={action.onPress}
        />
      ) : null}
    </View>
  );
}

/** A quiet text link, 48 pt to touch. */
export function QuietLink({
  label,
  onPress,
  icon = "info",
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly icon?: GlyphName;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.link,
        { gap: tokens.space["2"], opacity: pressed ? 0.6 : 1 },
      ]}
      testID={testID}
    >
      <Icon name={icon} size="inline" tone="text-2" />
      <Text
        style={styles.underline}
        tone="text-2"
        variant="phone-meta"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const RULE_TITLES: Readonly<Record<RuleSection["id"], string>> = {
  "shared-payment": "How shared payment works",
  reminders: "Reminders",
  "failed-charge": "If a charge fails",
  cancelling: "Cancelling",
  "join-requests": "How join requests work",
  "open-matches": "How open matches work",
};

/**
 * "How shared payment works" / "How open matches work": Duna's rules, in the
 * words `sharedBookingRules()` gives every surface. No rule is written here.
 */
export function RulesSheet({
  sections,
  visible,
  onClose,
}: {
  readonly sections: readonly RuleSection["id"][];
  readonly visible: boolean;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  const rules = sharedBookingRules().filter((section) =>
    sections.includes(section.id),
  );
  const title = RULE_TITLES[sections[0] ?? "shared-payment"];
  return (
    <AdaptiveSheet
      accessibilityLabel={title}
      kind="dialog"
      onClose={onClose}
      testID="shared-rules-sheet"
      visible={visible}
    >
      <SheetHeader onClose={onClose} title={title} />
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["4"],
          paddingBottom: tokens.space["8"],
          gap: tokens.space["5"],
        }}
      >
        {rules.map((section) => (
          <View key={section.id} style={{ gap: tokens.space["4"] }}>
            {rules.length > 1 ? (
              <Text accessibilityRole="header" variant="phone-heading">
                {section.title}
              </Text>
            ) : null}
            {section.questions.map((entry) => (
              <View
                key={entry.question}
                style={{
                  gap: tokens.space["1"],
                  paddingBottom: tokens.space["4"],
                  borderBottomColor: colors.line,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                }}
              >
                <Text
                  accessibilityRole="header"
                  variant="phone-body"
                  weight={600}
                >
                  {entry.question}
                </Text>
                <Text tone="text-2" variant="phone-body">
                  {entry.answer}
                </Text>
              </View>
            ))}
          </View>
        ))}
        <SharedAction kind="secondary" label="Got it" onPress={onClose} />
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "flex-start" },
  action: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  actionText: { textAlign: "center", flexShrink: 1 },
  link: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    alignSelf: "flex-start",
  },
  underline: { textDecorationLine: "underline" },
});
