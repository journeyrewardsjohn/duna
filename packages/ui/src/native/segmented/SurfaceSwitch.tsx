/**
 * SurfaceSwitch on native (Brand Book 2.0, section 8; the web twin is
 * `packages/ui/src/tideline/segmented/surface-switch.tsx`): Indoor or Beach
 * either side of the net, a hairline inside the track. The selection is a
 * crest with an even inset on every side, flat against the net (4) and round
 * on the outside (22); it mirrors and Crosses over the net to the other side (320 ms on the native
 * driver, no travel under reduced motion). A selection tick on change.
 *
 * One radio group of two. VoiceOver reads each option as a radio with its
 * state, and the group's increment / decrement actions move the choice
 * through the shared key model (`surfaceSwitchKey`).
 */
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  surfaceSide,
  surfaceSwitchKey,
} from "../../tideline/segmented/surface-switch-core";
import { Icon, type GlyphName } from "../icons/Icon";
import { tokenEasing } from "../motion/easing";
import { useHaptics } from "../motion/haptics";
import { useReducedMotion } from "../motion/reduced-motion";
import { verbTiming } from "../motion/timing";
import { runWithWatchdog, settleValues } from "../motion/watchdog";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "../type/Text";

export interface SurfaceSwitchOption<Value extends string = string> {
  readonly value: Value;
  readonly label: string;
  /** A glyph, 20 pt; `indoor` and `beach` by default for those values. */
  readonly icon?: GlyphName | null;
}

export interface SurfaceSwitchProps<Value extends string = string> {
  /** Exactly two options, start side first. */
  readonly options: readonly [
    SurfaceSwitchOption<Value>,
    SurfaceSwitchOption<Value>,
  ];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  /** Names the group ("Beach or indoor"). */
  readonly accessibilityLabel: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/** Track height, padding and the net's width, pt. */
export const SURFACE_SWITCH = {
  height: 52,
  pad: 4,
  net: 2,
} as const;

const DEFAULT_ICONS: Readonly<Record<string, GlyphName>> = {
  indoor: "indoor",
  beach: "beach",
};

export function SurfaceSwitch<Value extends string = string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  style,
  testID,
}: SurfaceSwitchProps<Value>) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const chosen = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const side = surfaceSide(chosen);
  const { pad } = SURFACE_SWITCH;
  // Each half keeps the same inset from the track's edge and from the net.
  const crestWidth = Math.max(0, width / 2 - 2 * pad);
  const travel = crestWidth + 2 * pad;
  const offset = useRef(new Animated.Value(chosen)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      offset.setValue(chosen);
      return;
    }
    if (reduceMotion) {
      offset.setValue(chosen);
      return;
    }
    const timing = verbTiming("cross", false);
    return runWithWatchdog(
      Animated.timing(offset, {
        toValue: chosen,
        duration: timing.duration,
        easing: tokenEasing("cross"),
        useNativeDriver: true,
      }),
      { timeline: timing.duration, settle: settleValues([[offset, chosen]]) },
    );
  }, [chosen, offset, reduceMotion]);

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.value === value) return;
    haptics.selection();
    onChange(option.value);
  };

  return (
    <View
      accessibilityActions={[
        { name: "increment", label: options[1].label },
        { name: "decrement", label: options[0].label },
      ]}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="radiogroup"
      onAccessibilityAction={(event) => {
        const next = surfaceSwitchKey(
          event.nativeEvent.actionName === "increment"
            ? "ArrowRight"
            : "ArrowLeft",
          chosen,
          options.length,
        );
        if (next !== null) choose(next);
      }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[
        styles.track,
        {
          borderRadius: tokens.radius.pill,
          backgroundColor: colors["surface-sunken"],
          borderColor: colors.line,
        },
        style,
      ]}
      testID={testID}
    >
      <View
        pointerEvents="none"
        style={[styles.net, { backgroundColor: colors["line-strong"] }]}
      />
      {width > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.crest,
            {
              width: crestWidth,
              backgroundColor: colors.action,
              ...(side === "start" ? CREST_START : CREST_END),
              transform: [
                {
                  translateX: offset.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, travel],
                  }),
                },
              ],
            },
          ]}
          testID={testID ? `${testID}-crest` : undefined}
        />
      ) : null}
      {options.map((option, index) => {
        const checked = index === chosen;
        const icon =
          option.icon === null
            ? null
            : (option.icon ?? DEFAULT_ICONS[option.value]);
        const ink = checked ? colors["on-action"] : colors["text-2"];
        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityRole="radio"
            accessibilityState={{ checked, selected: checked }}
            hitSlop={4}
            key={option.value}
            onPress={() => choose(index)}
            style={styles.option}
            testID={testID ? `${testID}-${option.value}` : undefined}
          >
            {icon ? <Icon color={ink} name={icon} size="control" /> : null}
            <Text
              maxFontSizeMultiplier={1.6}
              numberOfLines={1}
              style={{ color: ink }}
              variant="phone-body"
              weight={600}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Flat against the net, round on the outside. */
const CREST_START = {
  borderTopLeftRadius: 22,
  borderBottomLeftRadius: 22,
  borderTopRightRadius: 4,
  borderBottomRightRadius: 4,
} as const;
const CREST_END = {
  borderTopLeftRadius: 4,
  borderBottomLeftRadius: 4,
  borderTopRightRadius: 22,
  borderBottomRightRadius: 22,
} as const;

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    alignItems: "stretch",
    height: SURFACE_SWITCH.height,
    minWidth: 240,
    padding: SURFACE_SWITCH.pad,
    borderWidth: StyleSheet.hairlineWidth,
  },
  crest: {
    position: "absolute",
    top: SURFACE_SWITCH.pad,
    bottom: SURFACE_SWITCH.pad,
    left: SURFACE_SWITCH.pad,
  },
  net: {
    position: "absolute",
    top: SURFACE_SWITCH.pad * 2,
    bottom: SURFACE_SWITCH.pad * 2,
    borderRadius: 1,
    left: "50%",
    width: SURFACE_SWITCH.net,
    marginLeft: -SURFACE_SWITCH.net / 2,
  },
  option: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
});
