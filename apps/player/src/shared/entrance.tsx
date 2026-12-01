/**
 * Entrances shared by the Player's bands and drawings (M-P7): values that
 * go 0 → 1 once, staggered like Rally on the Rise curve, and the Crest drawn
 * large and quiet behind a band. Every timing runs under the watchdog, so
 * motion never gates a screen; reduced motion shows the end state.
 */
import { useEffect, useMemo } from "react";
import { Animated, View } from "react-native";
import {
  CrestLayers,
  rallyDelay,
  runWithWatchdog,
  tokenEasing,
  useReducedMotion,
  verbTiming,
} from "@duna/ui/native";

/**
 * `count` values that each go 0 → 1 once, staggered like Rally, on the Rise
 * curve, after `lead` ms. Reduced motion: they start at 1. Every timing runs
 * under the watchdog, so a native driver that never reports still settles.
 */
export function useEntrance(count: number, lead = 0): Animated.Value[] {
  const reduceMotion = useReducedMotion();
  const values = useMemo(
    () =>
      Array.from(
        { length: count },
        () => new Animated.Value(reduceMotion ? 1 : 0),
      ),
    // Created once; a later change of preference settles them below.
    [count],
  );
  useEffect(() => {
    if (reduceMotion) {
      for (const value of values) value.setValue(1);
      return;
    }
    const timing = verbTiming("rise", false);
    const cancels = values.map((value, index) => {
      const delay = lead + rallyDelay(index, false);
      return runWithWatchdog(
        Animated.timing(value, {
          toValue: 1,
          duration: timing.duration,
          delay,
          easing: tokenEasing("rise"),
          useNativeDriver: true,
        }),
        {
          timeline: delay + timing.duration,
          settle: () => value.setValue(1),
        },
      );
    });
    return () => {
      for (const cancel of cancels) cancel();
    };
  }, [lead, reduceMotion, values]);
  return values;
}

/**
 * The Crest, large and quiet, behind a hub's brand band: the net stands up,
 * then the crests grow out of it. Decorative only.
 */
export function CrestBackdrop({
  height,
  color,
  opacity = 0.16,
}: {
  readonly height: number;
  readonly color: string;
  readonly opacity?: number;
}) {
  const [net, inner, middle, outer] = useEntrance(4, 80) as [
    Animated.Value,
    Animated.Value,
    Animated.Value,
    Animated.Value,
  ];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ opacity }}
    >
      <CrestLayers
        color={color}
        crests={[outer, middle, inner]}
        height={height}
        net={net}
      />
    </View>
  );
}
