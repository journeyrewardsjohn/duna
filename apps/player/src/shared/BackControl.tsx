/**
 * The one way back in the Player app (M-NAV, owner feedback 30 Nov:
 * "breadcrumbs for navigating back on pages are not on brand or properly
 * implemented").
 *
 * - `BackControl`: a chevron and the name of the place it returns to
 *   ("Event day"), for every pushed screen and every step inside a sheet.
 * - `CloseControl`: the close mark, for every sheet and whole-window screen.
 *
 * Both are at least 44 pt, give one light haptic, name themselves to
 * VoiceOver ("Back to Event day", "Close"), hold their shape at the largest
 * Dynamic Type sizes, and read the theme (light and dark). `tone="surface"`
 * is for a dark brand surface or band (Night court, Tide, a washed photo).
 *
 * The shell draws `BackControl` for every route (`TabRoot`); a screen that
 * draws its own top reads `RouteChromeContext` and passes it here. Film and
 * Health adopt it the same way:
 *
 *   <BackControl to={chrome.backLabel} onPress={chrome.onBack} />
 *   <CloseControl onPress={onClose} />
 */
import { Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  Text,
  ThemeOverride,
  useHaptics,
  useTheme,
} from "@duna/ui/native";

import { backLabel } from "./back-label";

export { backLabel };
export type NavTone = "ground" | "surface";

const PRESSED = { opacity: 0.6 } as const;

interface Shared {
  readonly onPress: () => void;
  /** `surface`: on a dark brand surface. `ground` (default): on the page. */
  readonly tone?: NavTone;
  /**
   * A screen drawn for one palette only (a legacy sheet that is always
   * light) pins the control to it.
   */
  readonly appearance?: "light" | "dark";
  readonly testID?: string;
}

function BackBody({
  to,
  onPress,
  tone = "ground",
  testID,
}: Shared & { readonly to: string }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const ink = tone === "surface" ? colors["on-sf"] : colors.text;
  return (
    <Pressable
      accessibilityLabel={backLabel(to)}
      accessibilityRole="button"
      hitSlop={{ top: 6, bottom: 6, left: 8, right: 12 }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [styles.back, pressed ? PRESSED : null]}
      testID={testID ?? "nav-back"}
    >
      <Icon color={ink} name="chevron-left" size="control" />
      <Text
        maxFontSizeMultiplier={1.5}
        numberOfLines={1}
        style={[styles.label, { color: ink }]}
        variant="phone-body"
        weight={600}
      >
        {to}
      </Text>
    </Pressable>
  );
}

/** Back to a named place: a chevron and the place's name. */
export function BackControl(props: Shared & { readonly to: string }) {
  return props.appearance ? (
    <ThemeOverride theme={props.appearance}>
      <BackBody {...props} />
    </ThemeOverride>
  ) : (
    <BackBody {...props} />
  );
}

function CloseBody({
  label = "Close",
  onPress,
  tone = "ground",
  testID,
}: Shared & { readonly label?: string }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const onSurface = tone === "surface";
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={6}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.close,
        onSurface
          ? {
              backgroundColor: colors["glass-fill"],
              borderColor: colors["glass-edge"],
              borderWidth: StyleSheet.hairlineWidth,
            }
          : { backgroundColor: colors["surface-sunken"] },
        pressed ? PRESSED : null,
      ]}
      testID={testID ?? "nav-close"}
    >
      <Icon
        color={onSurface ? colors["on-sf"] : colors.text}
        name="close"
        size="control"
      />
    </Pressable>
  );
}

/** The close mark of a sheet or a whole-window screen. */
export function CloseControl(props: Shared & { readonly label?: string }) {
  return props.appearance ? (
    <ThemeOverride theme={props.appearance}>
      <CloseBody {...props} />
    </ThemeOverride>
  ) : (
    <CloseBody {...props} />
  );
}

/**
 * The top row of a sheet: its title, with Back to a step inside the sheet
 * on the left when there is one, and the close mark on the right.
 */
export function SheetTopRow({
  title,
  onClose,
  closeLabel,
  back,
  tone,
  appearance,
}: {
  readonly title?: string;
  readonly onClose?: () => void;
  readonly closeLabel?: string;
  readonly back?: { readonly to: string; readonly onPress: () => void };
  readonly tone?: NavTone;
  readonly appearance?: "light" | "dark";
}) {
  const row = (
    <View style={styles.sheetRow}>
      {back ? (
        <BackControl onPress={back.onPress} to={back.to} tone={tone} />
      ) : title ? (
        <SheetTitle title={title} tone={tone} />
      ) : (
        <View />
      )}
      {onClose ? (
        <CloseControl label={closeLabel} onPress={onClose} tone={tone} />
      ) : null}
    </View>
  );
  return appearance ? (
    <ThemeOverride theme={appearance}>{row}</ThemeOverride>
  ) : (
    row
  );
}

function SheetTitle({
  title,
  tone,
}: {
  readonly title: string;
  readonly tone?: NavTone;
}) {
  const { colors } = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={[
        styles.label,
        tone === "surface" ? { color: colors["on-sf"] } : null,
      ]}
      variant="phone-heading"
    >
      {title}
    </Text>
  );
}

const styles = StyleSheet.create({
  back: {
    minHeight: 44,
    minWidth: 44,
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 2,
    // The chevron's own side bearing: its stroke sits on the content edge.
    marginLeft: -6,
    maxWidth: "100%",
  },
  label: { flexShrink: 1 },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
});
