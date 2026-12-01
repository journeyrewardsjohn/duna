import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Animated,
  Pressable,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  FLOATING_COLLAPSE_AT,
  FLOATING_MIN_TARGET,
  floatingLabelCollapsed,
} from "../../tideline/event-day/event-day-core";
import { tokenEasing } from "../motion/easing";
import { useHaptics } from "../motion/haptics";
import { useReducedMotion } from "../motion/reduced-motion";
import { verbTiming } from "../motion/timing";
import { runWithWatchdog, settleValues } from "../motion/watchdog";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "../type/Text";

/**
 * Follows a scroll view for `FloatingAction`: pass `onScroll` to the list
 * (with `scrollEventThrottle={16}`) and `collapsed` to the action.
 */
export function useFloatingCollapse(threshold: number = FLOATING_COLLAPSE_AT) {
  const [collapsed, setCollapsed] = useState(false);
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const next = floatingLabelCollapsed(
        event.nativeEvent.contentOffset.y,
        undefined,
        threshold,
      );
      setCollapsed((current) => (current === next ? current : next));
    },
    [threshold],
  );
  return { collapsed, onScroll };
}

/**
 * Slides a floating part off the foot of the screen while `away`. The part
 * is unreachable the moment it is away and reachable the moment it is back:
 * the motion runs through the watchdog and never gates either.
 */
function useStepAside(away: boolean) {
  const reduceMotion = useReducedMotion();
  const progress = useRef(new Animated.Value(away ? 0 : 1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timing = verbTiming("cross", reduceMotion);
    const animation = Animated.timing(progress, {
      toValue: away ? 0 : 1,
      duration: timing.duration,
      easing: tokenEasing("cross"),
      useNativeDriver: true,
    });
    return runWithWatchdog(animation, {
      timeline: timing.duration,
      settle: settleValues([[progress, away ? 0 : 1]]),
    });
  }, [away, progress, reduceMotion]);
  return {
    opacity: progress,
    transform: reduceMotion
      ? []
      : [
          {
            translateY: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [120, 0],
            }),
          },
        ],
  };
}

interface FloatingPlacement {
  /** The bottom safe-area inset (pass `useSafeAreaInsets().bottom`). */
  readonly bottomInset?: number;
  /** Steps aside (under a sheet, behind the keyboard): hidden and unreachable. */
  readonly concealed?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export interface FloatingActionProps extends FloatingPlacement {
  /** What the action does: the accessible name, shown until the page scrolls. */
  readonly label: string;
  readonly icon: ReactNode;
  readonly onPress: () => void;
  /** `primary` is the screen's one dark button; `quiet` is the small round one. */
  readonly variant?: "primary" | "quiet";
  /** From `useFloatingCollapse`: true once the page has scrolled. */
  readonly collapsed?: boolean;
  /** Lifts the button above a `FloatingBar` that is showing. */
  readonly aboveBar?: boolean;
}

/**
 * The one action a screen floats. The label collapses once the list scrolls
 * and returns at the top; the target is never under 44 pt; it sits above the
 * home indicator and steps aside when concealed. A light haptic on press.
 */
export function FloatingAction({
  label,
  icon,
  onPress,
  variant = "primary",
  collapsed = false,
  aboveBar = false,
  bottomInset = 0,
  concealed = false,
  style,
  testID,
}: FloatingActionProps) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const aside = useStepAside(concealed);
  const quiet = variant === "quiet";
  const showLabel = !quiet && !collapsed;
  const size = quiet ? 48 : 58;
  return (
    <Animated.View
      pointerEvents={concealed ? "none" : "box-none"}
      style={[
        {
          position: "absolute",
          right: tokens.space["4"],
          bottom: bottomInset + (aboveBar ? 96 : tokens.space["4"]),
        },
        aside,
        style,
      ]}
    >
      <Pressable
        accessibilityElementsHidden={concealed}
        accessibilityLabel={label}
        accessibilityRole="button"
        importantForAccessibility={concealed ? "no-hide-descendants" : "auto"}
        onPress={() => {
          haptics.confirmed(0);
          onPress();
        }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
          minWidth: Math.max(size, FLOATING_MIN_TARGET),
          minHeight: Math.max(size, FLOATING_MIN_TARGET),
          paddingHorizontal: showLabel ? 20 : 0,
          borderRadius: tokens.radius.pill,
          backgroundColor: quiet
            ? colors["float-fill"]
            : pressed
              ? colors["action-hover"]
              : colors.action,
          shadowColor: tokens.brand["night-court"],
          shadowOpacity: quiet ? 0.2 : 0.35,
          shadowRadius: quiet ? 14 : 18,
          shadowOffset: { width: 0, height: quiet ? 8 : 12 },
          elevation: 8,
        })}
        testID={testID}
      >
        {icon}
        {showLabel ? (
          <Text tone="on-action" variant="phone-body" weight={500}>
            {label}
          </Text>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

export interface FloatingBarProps extends FloatingPlacement {
  /** What was chosen: "Sat 30 Nov, 7:00 PM". */
  readonly title: string;
  /** One line under it: "Court 3 · 60 min". */
  readonly detail?: string;
  /** The one action's label and handler. */
  readonly action: { readonly label: string; readonly onPress: () => void };
  /** False keeps the bar away until there is something to act on. */
  readonly open?: boolean;
}

/**
 * The booking bar: a card that floats at the foot of the screen once a
 * choice is made, with what was chosen and the one action (a medium haptic:
 * it commits). Above the home indicator; steps aside when concealed.
 */
export function FloatingBar({
  title,
  detail,
  action,
  open = true,
  bottomInset = 0,
  concealed = false,
  style,
  testID,
}: FloatingBarProps) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const away = concealed || !open;
  const aside = useStepAside(away);
  return (
    <Animated.View
      accessibilityElementsHidden={away}
      accessibilityLabel="Your selection"
      importantForAccessibility={away ? "no-hide-descendants" : "auto"}
      pointerEvents={away ? "none" : "auto"}
      style={[
        {
          position: "absolute",
          left: tokens.space["3"],
          right: tokens.space["3"],
          bottom: bottomInset + tokens.space["3"],
          flexDirection: "row",
          alignItems: "center",
          gap: tokens.space["3"],
          minHeight: 68,
          paddingVertical: 10,
          paddingRight: 10,
          paddingLeft: tokens.space["5"],
          borderRadius: tokens.radius.panel,
          backgroundColor: colors["surface-raised"],
          shadowColor: tokens.brand["night-court"],
          shadowOpacity: 0.22,
          shadowRadius: 30,
          shadowOffset: { width: 0, height: 16 },
          elevation: 12,
        },
        aside,
        style,
      ]}
      testID={testID}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} variant="label" weight={600}>
          {title}
        </Text>
        {detail ? (
          <Text numberOfLines={1} tone="text-2" variant="meta">
            {detail}
          </Text>
        ) : null}
      </View>
      <Pressable
        accessibilityLabel={action.label}
        accessibilityRole="button"
        onPress={() => {
          haptics.confirmed(1);
          action.onPress();
        }}
        style={({ pressed }) => ({
          alignItems: "center",
          justifyContent: "center",
          minHeight: tokens.size.target,
          paddingHorizontal: 22,
          borderRadius: tokens.radius.pill,
          backgroundColor: pressed ? colors["action-hover"] : colors.action,
        })}
      >
        <Text tone="on-action" variant="label" weight={600}>
          {action.label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

export interface NoticePillProps extends FloatingPlacement {
  readonly children: string;
  readonly icon?: ReactNode;
  /** `live` shows the live dot: only for play in progress. */
  readonly tone?: "neutral" | "live";
  /** Floats above the foot of the screen; false puts it in the layout. */
  readonly floating?: boolean;
  readonly aboveBar?: boolean;
}

/** A short fact that floats for a while: one line, always words, announced politely. */
export function NoticePill({
  children,
  icon,
  tone = "neutral",
  floating = true,
  aboveBar = false,
  bottomInset = 0,
  concealed = false,
  style,
  testID,
}: NoticePillProps) {
  const { colors, tokens } = useTheme();
  if (concealed) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="text"
      accessible
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "center",
          gap: tokens.space["2"],
          minHeight: 32,
          maxWidth: "90%",
          paddingHorizontal: 14,
          borderRadius: tokens.radius.pill,
          backgroundColor: colors["float-fill"],
          borderWidth: 1,
          borderColor: colors.line,
        },
        floating
          ? { position: "absolute", bottom: bottomInset + (aboveBar ? 96 : 86) }
          : null,
        style,
      ]}
      testID={testID}
    >
      {tone === "live" ? (
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: colors.live,
          }}
          testID="notice-live-dot"
        />
      ) : (
        icon
      )}
      <Text numberOfLines={1} variant="meta" weight={500}>
        {children}
      </Text>
    </View>
  );
}
