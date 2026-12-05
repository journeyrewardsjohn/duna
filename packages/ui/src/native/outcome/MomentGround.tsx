/**
 * MomentGround: the ground a big moment takes the whole screen on (the Duna
 * Outcomes board). It starts on Night court and crosses once to where the
 * moment lands: Golden hour for a win, silver and bronze grounds for those
 * medals, the club's own colour for a membership, Tide for a loss. Soft
 * radial lights over a base colour, the same drawing as `Surface`.
 *
 * `MomentSun` is the light that rises behind a medal. Both are decorative,
 * run on the native driver through `runWithWatchdog`, play once and never
 * gate what is on them. Reduced motion: the ground it lands on, at once,
 * with the sun already up (a still gradient wash).
 */
import { useEffect, useRef, type ReactNode } from "react";
import {
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { tokenEasing } from "../motion/easing";
import { useReducedMotion } from "../motion/reduced-motion";
import { runWithWatchdog, settleValues } from "../motion/watchdog";
import { Surface } from "../site/Surface";
import { useTheme } from "../theme/ThemeProvider";
import type { NativeTokens } from "../tokens";
import { OUTCOME_TIMING } from "./OutcomeMoment";

/** Where a moment lands. `night` stays on Night court. */
export type MomentGroundTone =
  "night" | "golden" | "tide" | "silver" | "bronze" | "club";

type Light = readonly [
  colour: string,
  opacity: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
];
interface GroundSpec {
  readonly base: string;
  readonly lights: readonly Light[];
}

const channels = (hex: string) =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
const linear = (value: number) =>
  value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);

/** Relative luminance of `#rrggbb` (WCAG). */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(linear);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** The most a ground's base may reflect: white text keeps 5.5:1 or more. */
export const GROUND_MAX_LUMINANCE = 0.14;

/**
 * A club's colour, deep enough for white text: mixed toward `deep` (Night
 * court) a step at a time until it is. Anything that is not `#rrggbb` gives
 * `deep` itself. Pure.
 */
export function deepGround(colour: string | undefined, deep: string): string {
  if (!colour || !/^#[0-9a-f]{6}$/i.test(colour)) return deep;
  const from = channels(colour);
  const to = channels(deep);
  for (let mix = 0; mix <= 1; mix += 0.05) {
    const hex = `#${from
      .map((value, index) =>
        Math.round((value + (to[index]! - value) * mix) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
    if (luminance(hex) <= GROUND_MAX_LUMINANCE) return hex;
  }
  return deep;
}

/** The grounds `Surface` has no variant for. Token colours only. */
export function groundSpec(
  tone: "silver" | "bronze" | "club",
  tokens: NativeTokens,
  colors: Record<string, string>,
  clubColour?: string,
): GroundSpec {
  const night = tokens.brand["night-court"];
  if (tone === "silver") {
    return {
      base: tokens.ramp["ink-600"],
      lights: [
        [tokens.ramp["ink-0"], 0.42, 0.2, 0.06, 0.7, 0.46],
        [colors["medal-silver"]!, 0.5, 0.96, 0.24, 0.6, 0.48],
        [tokens.ramp["graphite-900"], 0.9, 0.12, 1, 0.8, 0.46],
        [tokens.ramp["haze-300"], 0.5, 0.88, 0.92, 0.7, 0.46],
      ],
    };
  }
  if (tone === "bronze") {
    return {
      base: colors["medal-bronze-deep"]!,
      lights: [
        [tokens.brand.dune, 0.4, 0.2, 0.06, 0.7, 0.46],
        [colors["medal-bronze"]!, 0.6, 0.96, 0.24, 0.6, 0.48],
        [tokens.ramp["sand-900"], 0.95, 0.12, 1, 0.8, 0.46],
        [tokens.brand.hardwood, 0.6, 0.88, 0.92, 0.7, 0.46],
      ],
    };
  }
  const base = deepGround(clubColour, night);
  return {
    base,
    lights: [
      [tokens.brand.salt, 0.26, 0.2, 0.06, 0.7, 0.46],
      [
        clubColour && base !== night ? clubColour : night,
        0.5,
        0.96,
        0.24,
        0.6,
        0.48,
      ],
      [night, 0.8, 0.12, 1, 0.8, 0.46],
      [tokens.brand.dune, 0.22, 0.88, 0.92, 0.7, 0.46],
    ],
  };
}

function Lights({ spec }: { readonly spec: GroundSpec }) {
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: spec.base }]}>
      <Svg
        height="100%"
        pointerEvents="none"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
        viewBox="0 0 100 100"
        width="100%"
      >
        <Defs>
          {spec.lights.map(([colour, opacity], index) => (
            <RadialGradient
              cx="50%"
              cy="50%"
              id={`mg-${index}`}
              key={index}
              r="50%"
            >
              <Stop offset="0" stopColor={colour} stopOpacity={opacity} />
              <Stop offset="1" stopColor={colour} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {spec.lights.map(([, , cx, cy, rx, ry], index) => (
          <Rect
            fill={`url(#mg-${index})`}
            height={ry * 200}
            key={index}
            width={rx * 200}
            x={(cx - rx) * 100}
            y={(cy - ry) * 100}
          />
        ))}
      </Svg>
    </View>
  );
}

export interface MomentGroundProps {
  /** Where the ground lands. Default `night` (it stays on Night court). */
  readonly to?: MomentGroundTone;
  /** The club's colour, for `club`. */
  readonly clubColour?: string;
  /** False: the ground it lands on, nothing moves. */
  readonly play?: boolean;
  readonly trigger?: unknown;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  readonly children?: ReactNode;
}

export function MomentGround({
  to = "night",
  clubColour,
  play = true,
  trigger,
  style,
  testID,
  children,
}: MomentGroundProps) {
  const { colors, tokens } = useTheme();
  const reduceMotion = useReducedMotion();
  const moving = play && !reduceMotion && to !== "night";
  const cross = useRef(new Animated.Value(moving ? 0 : 1)).current;

  useEffect(() => {
    if (!moving) {
      cross.setValue(1);
      return;
    }
    cross.setValue(0);
    return runWithWatchdog(
      Animated.timing(cross, {
        toValue: 1,
        duration: OUTCOME_TIMING.crossFor,
        delay: OUTCOME_TIMING.crossAt,
        easing: tokenEasing("rise"),
        useNativeDriver: true,
      }),
      {
        timeline: OUTCOME_TIMING.crossAt + OUTCOME_TIMING.crossFor,
        settle: settleValues([[cross, 1]]),
      },
    );
  }, [cross, moving, trigger]);

  return (
    <Surface
      radius="none"
      style={[styles.ground, style]}
      testID={testID}
      variant="night-court"
    >
      {to === "night" ? null : (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { opacity: cross }]}
          testID={testID ? `${testID}-to-${to}` : undefined}
        >
          {to === "golden" || to === "tide" ? (
            <Surface
              radius="none"
              style={StyleSheet.absoluteFill}
              variant={to === "golden" ? "golden-hour" : "tide"}
            />
          ) : (
            <Lights
              spec={groundSpec(
                to,
                tokens,
                colors as unknown as Record<string, string>,
                clubColour,
              )}
            />
          )}
        </Animated.View>
      )}
      {children}
    </Surface>
  );
}

/** The sun's rise: when it starts, how long, how far (pt). */
export const SUN_TIMING = { at: 260, for: 1500, from: 130 } as const;

export interface MomentSunProps {
  /** Which light: gold (the default), silver or bronze. */
  readonly metal?: "gold" | "silver" | "bronze";
  /** The glow's diameter, pt. Default 320. */
  readonly size?: number;
  readonly play?: boolean;
  readonly trigger?: unknown;
  readonly testID?: string;
}

/**
 * The light that rises behind a medal. It centres itself on the view it is
 * placed in (which must not clip).
 */
export function MomentSun({
  metal = "gold",
  size = 320,
  play = true,
  trigger,
  testID,
}: MomentSunProps) {
  const { colors, tokens } = useTheme();
  const reduceMotion = useReducedMotion();
  const moving = play && !reduceMotion;
  const rise = useRef(new Animated.Value(moving ? 0 : 1)).current;

  useEffect(() => {
    if (!moving) {
      rise.setValue(1);
      return;
    }
    rise.setValue(0);
    return runWithWatchdog(
      Animated.timing(rise, {
        toValue: 1,
        duration: SUN_TIMING.for,
        delay: SUN_TIMING.at,
        easing: tokenEasing("rise"),
        useNativeDriver: true,
      }),
      {
        timeline: SUN_TIMING.at + SUN_TIMING.for,
        settle: settleValues([[rise, 1]]),
      },
    );
  }, [moving, rise, trigger]);

  const core =
    metal === "silver"
      ? tokens.ramp["ink-0"]
      : metal === "bronze"
        ? tokens.brand.dune
        : tokens.brand.salt;
  const halo = metal === "gold" ? tokens.brand.dune : colors[`medal-${metal}`];
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        styles.sun,
        {
          width: size,
          height: size,
          marginLeft: -size / 2,
          marginTop: -size / 2,
          opacity: rise,
          transform: [
            {
              translateY: rise.interpolate({
                inputRange: [0, 1],
                outputRange: [SUN_TIMING.from, 0],
              }),
            },
          ],
        },
      ]}
      testID={testID}
    >
      <Svg height={size} width={size}>
        <Defs>
          <RadialGradient cx="50%" cy="50%" id={`sun-${metal}`} r="50%">
            <Stop offset="0" stopColor={core} stopOpacity={0.95} />
            <Stop offset="0.3" stopColor={halo} stopOpacity={0.7} />
            <Stop offset="0.6" stopColor={halo} stopOpacity={0.26} />
            <Stop offset="1" stopColor={halo} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle
          cx={size / 2}
          cy={size / 2}
          fill={`url(#sun-${metal})`}
          r={size / 2}
        />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ground: { overflow: "hidden" },
  sun: { position: "absolute", left: "50%", top: "50%" },
});
