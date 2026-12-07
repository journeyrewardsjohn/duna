/**
 * The Duna Rating onboarding's parts, all on the Night court ground: the
 * frame that lays a question out by size and posture, glass choice cards,
 * the Dune action, glass chips, round steppers and a glass field. Every
 * tap gives a haptic; every target is at least 48 pt (actions 56).
 */
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import {
  Icon,
  Text,
  textStyleFor,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { useLayout } from "@duna/ui/native/layout";
import { DunaTextInput } from "../score/duna-text";
import type { ReactNode } from "react";

const PRESSED: ViewStyle = { opacity: 0.86, transform: [{ scale: 0.98 }] };

/** The widest a question's column grows on a large window. */
const COLUMN_CAP = 600;

/**
 * How a question sits in the window:
 * - `column`: one centred column (iPhone, the closed Duo, a narrow iPad
 *   window);
 * - `split`: the question beside its answers (the open Duo, split at the
 *   fold so nothing straddles it; a wide iPad window);
 * - `tabletop`: the Duo propped half-open, the question on the top pane and
 *   the answers on the bottom one.
 */
export type FlowArrangement =
  | { readonly kind: "column"; readonly width: number }
  | {
      readonly kind: "split";
      readonly stageWidth: number;
      readonly gap: number;
    }
  | {
      readonly kind: "tabletop";
      readonly topHeight: number;
      readonly gap: number;
    };

export function useFlowArrangement(): FlowArrangement {
  const layout = useLayout();
  const { width } = layout.window;
  if (layout.mode === "tabletop" && layout.fold) {
    return {
      kind: "tabletop",
      topHeight: layout.fold.rect.y,
      gap: layout.fold.rect.height,
    };
  }
  if (layout.fold?.axis === "vertical" && layout.paneCount >= 2) {
    const start = layout.fold.rect.x;
    const gap = layout.fold.active ? layout.fold.rect.width : 0;
    return {
      kind: "split",
      stageWidth: layout.fold.active
        ? start
        : start + layout.fold.rect.width / 2,
      gap,
    };
  }
  if (layout.widthClass === "expanded" && width >= 2 * COLUMN_CAP) {
    return { kind: "split", stageWidth: Math.round(width * 0.42), gap: 0 };
  }
  return { kind: "column", width: Math.min(width, COLUMN_CAP) };
}

/** The one action that moves the flow on: Dune on Night court, 56 pt. */
export function ActionButton({
  label,
  onPress,
  kind = "primary",
  icon,
  busy = false,
  disabled = false,
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  /** `primary` is the view's one filled button; `quiet` is outlined. */
  readonly kind?: "primary" | "quiet" | "text";
  readonly icon?: GlyphName;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const primary = kind === "primary";
  const ink = primary ? tokens.brand["night-court"] : colors["on-sf"];
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: disabled || busy }}
      disabled={disabled || busy}
      hitSlop={4}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.action,
        {
          minHeight: primary ? 56 : 48,
          borderRadius: tokens.radius.pill,
          backgroundColor: primary ? tokens.brand.dune : "transparent",
          borderColor: kind === "quiet" ? colors["glass-edge"] : "transparent",
          opacity: disabled ? 0.45 : busy ? 0.72 : 1,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {icon ? <Icon color={ink} name={icon} size="control" /> : null}
      <Text
        maxFontSizeMultiplier={2}
        style={{ color: ink }}
        variant="phone-body"
        weight={600}
      >
        {busy ? `${label}…` : label}
      </Text>
    </Pressable>
  );
}

/** A big glass answer (radio or checkbox) with a Dune tick when chosen. */
export function ChoiceCard({
  title,
  text,
  meta,
  selected,
  onPress,
  role = "radio",
  compact = false,
  testID,
}: {
  readonly title: string;
  readonly text?: string;
  readonly meta?: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly role?: "radio" | "checkbox";
  readonly compact?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={text}
      accessibilityLabel={meta ? `${title}, ${meta}` : title}
      accessibilityRole={role}
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.choice,
        {
          minHeight: compact ? 64 : 84,
          padding: compact ? tokens.space["3"] : tokens.space["4"],
          borderRadius: compact ? tokens.radius.field : tokens.radius.card,
          backgroundColor: selected
            ? colors["glass-edge"]
            : colors["glass-fill"],
          borderColor: selected ? tokens.brand.dune : colors["glass-edge"],
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth * 2,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      <View style={[styles.fill, { gap: 2 }]}>
        <Text
          style={{ color: colors["on-sf"] }}
          variant={compact ? "phone-body" : "phone-heading"}
          weight={600}
        >
          {title}
        </Text>
        {text ? (
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
            {text}
          </Text>
        ) : null}
        {meta ? (
          <Text style={{ color: colors["on-sf-muted"] }} variant="micro">
            {meta}
          </Text>
        ) : null}
      </View>
      <View
        style={[
          styles.tick,
          {
            width: compact ? 24 : 28,
            height: compact ? 24 : 28,
            borderRadius: 14,
            backgroundColor: selected ? tokens.brand.dune : "transparent",
            borderColor: selected ? tokens.brand.dune : colors["glass-edge"],
          },
        ]}
      >
        {selected ? (
          <Icon
            color={tokens.brand["night-court"]}
            name="check"
            size={compact ? "chip" : "inline"}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

/** A glass pill: a quick answer ("5"), "Me", "Beach". Dune when chosen. */
export function Chip({
  label,
  selected,
  onPress,
  accessibilityLabel,
  role = "button",
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly accessibilityLabel?: string;
  readonly role?: "button" | "radio" | "tab";
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole={role}
      accessibilityState={
        role === "button" ? { selected } : { checked: selected, selected }
      }
      hitSlop={2}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.chip,
        {
          borderRadius: tokens.radius.pill,
          backgroundColor: selected ? tokens.brand.dune : colors["glass-fill"],
          borderColor: selected ? tokens.brand.dune : colors["glass-edge"],
        },
        pressed ? PRESSED : null,
      ]}
    >
      <Text
        maxFontSizeMultiplier={1.8}
        style={{
          color: selected ? tokens.brand["night-court"] : colors["on-sf"],
        }}
        tabular
        variant="phone-body"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A 56 pt round glass button (−, +). */
export function RoundButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  readonly icon: GlyphName;
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
}) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.round,
        {
          backgroundColor: colors["glass-fill"],
          borderColor: colors["glass-edge"],
          opacity: disabled ? 0.4 : 1,
        },
        pressed ? PRESSED : null,
      ]}
    >
      <Icon color={colors["on-sf"]} name={icon} size="nav" />
    </Pressable>
  );
}

/** A glass text field, 56 pt, with its label above it. */
export function GlassField({
  label,
  hideLabel = false,
  style,
  leading,
  multiline,
  ...props
}: Omit<TextInputProps, "style"> & {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly leading?: GlyphName;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View style={[{ gap: tokens.space["2"] }, style]}>
      {hideLabel ? null : (
        <Text
          style={{ color: colors["on-sf-muted"] }}
          variant="phone-meta"
          weight={600}
        >
          {label}
        </Text>
      )}
      <View
        style={[
          styles.field,
          {
            minHeight: multiline ? 112 : 56,
            borderRadius: tokens.radius.field,
            backgroundColor: colors["glass-fill"],
            borderColor: colors["glass-edge"],
            paddingHorizontal: tokens.space["4"],
            gap: tokens.space["2"],
          },
        ]}
      >
        {leading ? (
          <Icon color={colors["on-sf-muted"]} name={leading} size="control" />
        ) : null}
        <DunaTextInput
          accessibilityLabel={label}
          keyboardAppearance="dark"
          multiline={multiline}
          placeholderTextColor={colors["on-sf-muted"]}
          selectionColor={tokens.brand.dune}
          style={[
            textStyleFor("phone-body", { color: colors["on-sf"] }),
            styles.input,
            {
              paddingVertical: multiline ? tokens.space["3"] : 0,
              textAlignVertical: multiline ? "top" : "center",
            },
          ]}
          {...props}
        />
      </View>
    </View>
  );
}

/** A short line with a small icon: a note, a result, a warning. */
export function Note({
  icon = "info",
  children,
  tone = "muted",
  live = false,
}: {
  readonly icon?: GlyphName;
  readonly children: ReactNode;
  readonly tone?: "muted" | "strong";
  /** Announced when it appears (a lookup's answer, an error). */
  readonly live?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const color = tone === "strong" ? colors["on-sf"] : colors["on-sf-muted"];
  return (
    <View
      accessibilityLiveRegion={live ? "polite" : undefined}
      style={[styles.note, { gap: tokens.space["2"] }]}
    >
      <View style={styles.noteIcon}>
        <Icon
          color={tone === "strong" ? tokens.brand.dune : color}
          name={icon}
          size="inline"
        />
      </View>
      <Text style={[styles.fill, { color }]} variant="phone-meta">
        {children}
      </Text>
    </View>
  );
}

/** Where the person is: one dot per question, Dune up to the current one. */
export function ProgressDots({
  count,
  current,
}: {
  readonly count: number;
  /** 0-based index of the question showing. */
  readonly current: number;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityLabel={`Question ${current + 1} of ${count}`}
      accessibilityRole="progressbar"
      accessible
      style={styles.dots}
    >
      {Array.from({ length: count }, (_, index) => (
        <View
          key={index}
          style={[
            styles.dot,
            {
              width: index === current ? 22 : 8,
              backgroundColor:
                index <= current ? tokens.brand.dune : colors["glass-edge"],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 24,
    borderWidth: 1,
  },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  tick: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
  },
  chip: {
    minHeight: 48,
    minWidth: 56,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  round: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
  },
  input: { flex: 1, minHeight: 48 },
  note: { flexDirection: "row", alignItems: "flex-start" },
  noteIcon: { paddingTop: 1 },
  dots: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { height: 8, borderRadius: 4 },
});

/**
 * A translucent pane over the flow's Night court surface (the same fill and
 * edge as the glass fields). The flow's `Surface` is the ground it sits on.
 */
export function GlassPanel({
  children,
  compact = false,
  style,
}: {
  readonly children: ReactNode;
  readonly compact?: boolean;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={[
        {
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors["glass-edge"],
          backgroundColor: colors["glass-fill"],
          borderRadius: compact ? tokens.radius.field : tokens.radius.card,
          padding: compact ? tokens.space["3"] : tokens.space["5"],
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
