/**
 * Drawn door marks (M-P7) for the Connect and Improve hubs, replacing the
 * generic line icons in grey squares (owner feedback 28 Nov: "I don't like
 * using stock icons"). Every mark is built from the brand's own shapes on a
 * brand ground: the net line and the Crest's arcs. Messages: the arcs
 * travelling out from the net, voices across the court. Ask Duna: the Crest
 * itself. Wallet: two club cards carrying the net stripe. Account: a person
 * standing on the line. Film: the court framed, recording. Health: readiness
 * rising off the line. Training: a drill on a court.
 *
 * Each layer enters once on the Rise curve, staggered like Rally, through
 * `runWithWatchdog`, so motion never gates the screen; reduced motion shows
 * the mark at rest. The marks decorate (VoiceOver reads the door's words).
 */
import { useEffect, useMemo, type ReactNode } from "react";
import { Animated, StyleSheet, View } from "react-native";
import Svg, { Circle, Line, Path, Rect } from "react-native-svg";
import {
  CrestLayers,
  rallyDelay,
  runWithWatchdog,
  tokenEasing,
  useReducedMotion,
  useTheme,
  verbTiming,
} from "@duna/ui/native";

export type DoorKind =
  "messages" | "ai" | "wallet" | "account" | "film" | "health" | "training";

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

const BOX = 44;

/** One drawn layer that grows from `origin` as its value goes 0 → 1. */
function Layer({
  value,
  origin = "50% 50%",
  axis = "both",
  children,
}: {
  readonly value: Animated.Value;
  readonly origin?: string;
  readonly axis?: "x" | "y" | "both";
  readonly children: ReactNode;
}) {
  const scale = value.interpolate({
    inputRange: [0, 1],
    outputRange: [axis === "both" ? 0.6 : 0, 1],
  });
  const transform =
    axis === "x"
      ? [{ scaleX: scale }]
      : axis === "y"
        ? [{ scaleY: scale }]
        : [{ scale }];
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { opacity: value, transform, transformOrigin: origin },
      ]}
    >
      <Svg height="100%" viewBox={`0 0 ${BOX} ${BOX}`} width="100%">
        {children}
      </Svg>
    </Animated.View>
  );
}

const arc = (cx: number, cy: number, r: number, opening: "right" | "up") =>
  opening === "right"
    ? `M${cx} ${cy - r} A${r} ${r} 0 0 1 ${cx} ${cy + r}`
    : `M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}`;

/** A door's mark: its drawing on its brand ground, `size` points square. */
export function DoorArt({
  kind,
  size = BOX,
  lead = 0,
}: {
  readonly kind: DoorKind;
  readonly size?: number;
  /** Milliseconds before the first layer enters (to follow the screen's Rally). */
  readonly lead?: number;
}) {
  const { colors, scheme, tokens } = useTheme();
  const night = tokens.brand["night-court"];
  const salt = tokens.brand.salt;
  const dune = tokens.brand.dune;
  const hardwood = tokens.brand.hardwood;
  const tide = tokens.ramp["tideblue-600"];
  const values = useEntrance(4, lead) as [
    Animated.Value,
    Animated.Value,
    Animated.Value,
    Animated.Value,
  ];
  const [a, b, c, d] = values;

  let ground: string;
  let drawing: ReactNode;
  switch (kind) {
    case "messages":
      ground = tide;
      drawing = (
        <>
          <Layer axis="y" value={a}>
            <Rect fill={salt} height={20} rx={1} width={3} x={10} y={12} />
          </Layer>
          {[7, 12, 17].map((r, index) => (
            <Layer axis="x" key={r} origin="29% 50%" value={[b, c, d][index]!}>
              <Path
                d={arc(13, 22, r, "right")}
                fill="none"
                stroke={index === 2 ? dune : salt}
                strokeLinecap="round"
                strokeWidth={2.75}
              />
            </Layer>
          ))}
        </>
      );
      break;
    case "ai":
      ground = dune;
      drawing = (
        <View style={styles.centre}>
          <CrestLayers color={night} crests={[d, c, b]} height={26} net={a} />
        </View>
      );
      break;
    case "wallet":
      ground = hardwood;
      drawing = (
        <>
          <Layer value={a}>
            <Rect
              fill={night}
              height={15}
              opacity={0.45}
              rx={3}
              transform="rotate(-12 21 20)"
              width={22}
              x={9}
              y={12}
            />
          </Layer>
          <Layer value={b}>
            <Rect fill={salt} height={16} rx={3} width={23} x={13} y={17} />
            <Rect fill={night} height={2.75} width={23} x={13} y={21.5} />
          </Layer>
          <Layer value={c}>
            <Circle cx={31} cy={28.5} fill={night} r={1.8} />
          </Layer>
        </>
      );
      break;
    case "account":
      ground = salt;
      drawing = (
        <>
          <Layer axis="x" value={a}>
            <Rect fill={night} height={2.75} rx={1} width={26} x={9} y={32} />
          </Layer>
          <Layer origin="50% 72%" value={b}>
            <Path d="M13 32 A9 9 0 0 1 31 32 Z" fill={night} />
          </Layer>
          <Layer value={c}>
            <Circle cx={22} cy={16.5} fill={night} r={5.75} />
          </Layer>
        </>
      );
      break;
    case "film":
      // On the dark ground a Night Court tile would vanish: the lifted court tone.
      ground = scheme === "dark" ? colors["mesh-night-court-b"] : night;
      drawing = (
        <>
          <Layer value={a}>
            <Rect
              fill="none"
              height={20}
              rx={2.5}
              stroke={dune}
              strokeWidth={2}
              width={28}
              x={8}
              y={12}
            />
          </Layer>
          <Layer axis="x" value={b}>
            <Rect fill={salt} height={2.5} width={28} x={8} y={20.75} />
          </Layer>
          <Layer value={c}>
            <Circle cx={30.5} cy={16.5} fill={hardwood} r={2.5} />
          </Layer>
        </>
      );
      break;
    case "health":
      ground = hardwood;
      drawing = (
        <>
          <Layer axis="x" value={a}>
            <Rect fill={night} height={2.75} rx={1} width={30} x={7} y={30} />
          </Layer>
          {[5, 9.5, 14].map((r, index) => (
            <Layer axis="y" key={r} origin="50% 70%" value={[b, c, d][index]!}>
              <Path
                d={arc(22, 30, r, "up")}
                fill="none"
                stroke={index === 0 ? salt : night}
                strokeLinecap="round"
                strokeWidth={2.5}
              />
            </Layer>
          ))}
        </>
      );
      break;
    case "training":
      ground = tide;
      drawing = (
        <>
          <Layer value={a}>
            <Rect
              fill="none"
              height={26}
              stroke={salt}
              strokeWidth={1.75}
              width={22}
              x={11}
              y={9}
            />
          </Layer>
          <Layer axis="x" value={b}>
            <Rect fill={salt} height={2.75} width={30} x={7} y={20.6} />
          </Layer>
          <Layer value={c}>
            <Line
              stroke={dune}
              strokeDasharray="2 3"
              strokeWidth={1.75}
              x1={17}
              x2={27}
              y1={15}
              y2={29}
            />
          </Layer>
          <Layer value={d}>
            <Circle cx={17} cy={15} fill={dune} r={3} />
            <Circle cx={27} cy={29} fill={salt} r={3} />
          </Layer>
        </>
      );
      break;
  }

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.disc,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.32),
          backgroundColor: ground,
        },
      ]}
      testID={`door-art-${kind}`}
    >
      <View style={{ width: size, height: size }}>{drawing}</View>
    </View>
  );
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

const styles = StyleSheet.create({
  disc: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  centre: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
