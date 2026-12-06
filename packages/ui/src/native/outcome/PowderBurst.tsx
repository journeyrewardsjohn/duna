/**
 * PowderBurst: a celebration, the colour dust thrown at the end of a colour
 * run, in Duna's gradients (docs/design/celebrations.md). Soft puffs (an
 * SVG radial gradient each, drawn at their full size and scaled up from
 * small) bloom out of the centre, drift, lift a little and dissipate; fine
 * dust flies with them and settles. Everything runs on the native driver
 * through `runWithWatchdog`; it is decorative, never touchable, and never
 * gates the content it sits behind. Once, never looped. Reduced motion: one
 * still frame of the cloud at its fullest, softened, and no dust.
 *
 * No new dependency: `react-native-svg` (already a peer of this package) and
 * `Animated`. Place it inside the view it celebrates; it centres itself.
 */
import { useEffect, useMemo, useRef } from "react";
import {
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, { Circle, Defs, RadialGradient, Stop } from "react-native-svg";
import {
  planPowder,
  POWDER_TIMING,
  POWDER_TONES,
  puffAtProgress,
  puffPath,
  speckAt,
  type PowderTone,
} from "../../tideline/outcome/celebration-core";
import { useReducedMotion } from "../motion/reduced-motion";
import { runWithWatchdog, settleValues } from "../motion/watchdog";
import { useTheme } from "../theme/ThemeProvider";
import type { NativeTokens } from "../tokens";

/** The size the burst is planned at (a cloud about 300 pt across at scale 1). */
const PLANNED = 300;
const SPECK_SAMPLES = 8;
/**
 * The widest a puff's gradient is drawn, pt. A full-screen bloom's puffs
 * are hundreds of points across; each is drawn no larger than this and
 * scaled up by its transform (a soft gradient loses nothing), so the layers
 * the compositor holds stay small.
 */
export const POWDER_ART_CAP = 168;

/** How much powder a moment throws (docs/product/moments.md: `size`). */
export type PowderAmount = "puff" | "burst" | "bloom";

/**
 * The most views one burst may animate, puffs and specks together. Every
 * one is a single `Animated.timing` on the native driver (opacity and
 * transform only), so the cost per frame is this many composited layers on
 * the UI thread and no JavaScript; a test holds every amount under it.
 */
export const POWDER_PARTICLE_CAP = 64;

/**
 * What each amount throws: soft puffs, fine specks and the square it fills
 * (pt). `lift` (an upset, a comeback, a deciding set) is the larger throw
 * of the same amount.
 */
export const POWDER_AMOUNTS: Record<
  PowderAmount,
  {
    readonly puffs: number;
    readonly specks: number;
    readonly size: number;
    readonly lifted: {
      readonly puffs: number;
      readonly specks: number;
      readonly size: number;
    };
  }
> = {
  puff: {
    puffs: 5,
    specks: 8,
    size: 160,
    lifted: { puffs: 7, specks: 12, size: 190 },
  },
  burst: {
    puffs: 12,
    specks: 34,
    size: 300,
    lifted: { puffs: 14, specks: 40, size: 340 },
  },
  bloom: {
    puffs: 16,
    specks: 44,
    size: 380,
    lifted: { puffs: 18, specks: 46, size: 420 },
  },
};

/** Puffs, specks and size for an amount, never over the cap. Pure. */
export function powderBudget(amount: PowderAmount = "burst", lift = false) {
  const base = POWDER_AMOUNTS[amount];
  const { puffs, specks, size } = lift ? base.lifted : base;
  const cappedPuffs = Math.min(puffs, POWDER_PARTICLE_CAP);
  return {
    puffs: cappedPuffs,
    specks: Math.max(0, Math.min(specks, POWDER_PARTICLE_CAP - cappedPuffs)),
    size,
  } as const;
}

export interface PowderBurstProps {
  /** Which gradient the powder is thrown in. Default Golden hour. */
  readonly tone?: PowderTone;
  /** Colours that replace the tone (a club's own). Solar is refused. */
  readonly colours?: readonly string[];
  /** How much powder: a puff, a burst (the default) or a bloom. */
  readonly amount?: PowderAmount;
  /** The larger throw of the same amount. */
  readonly lift?: boolean;
  /** The square the cloud fills, pt. Default: the amount's own (300). */
  readonly size?: number;
  /** Wait this long first (to land on a beat), ms. */
  readonly delay?: number;
  /** False: nothing is drawn (a page that shows a result later). Default true. */
  readonly play?: boolean;
  /** Changing it throws again. */
  readonly trigger?: unknown;
  readonly seed?: number;
  /** Draw the reduced-motion still regardless (galleries). */
  readonly still?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/** The tone's colours from the theme, or the caller's, never Solar. */
export function powderColours(
  tokens: NativeTokens,
  tone: PowderTone,
  colours?: readonly string[],
): string[] {
  const custom = (colours ?? []).filter(
    (colour) => colour && !/f2542d/i.test(colour),
  );
  if (custom.length > 0) return custom;
  return POWDER_TONES[tone].map((name) => {
    if (name.startsWith("brand-")) {
      const key = name.slice("brand-".length) as keyof NativeTokens["brand"];
      return tokens.brand[key] ?? tokens.brand.dune;
    }
    return (tokens.ramp as Record<string, string>)[name] ?? tokens.brand.dune;
  });
}

export function PowderBurst({
  tone = "golden",
  colours,
  amount = "burst",
  lift = false,
  size: sizeProp,
  delay = 0,
  play = true,
  trigger,
  seed = 11,
  still = false,
  style,
  testID,
}: PowderBurstProps) {
  const { tokens } = useTheme();
  const reduceMotion = useReducedMotion();
  const quiet = still || reduceMotion;
  const moving = play && !quiet;
  const budget = powderBudget(amount, lift);
  const size = sizeProp ?? budget.size;
  const scale = size / PLANNED;
  const palette = useMemo(
    () => powderColours(tokens, tone, colours),
    [tokens, tone, (colours ?? []).join(",")],
  );
  const plan = useMemo(
    () =>
      planPowder({
        puffs: budget.puffs,
        specks: budget.specks,
        scale,
        tones: palette.length,
        seed,
      }),
    [budget.puffs, budget.specks, palette.length, scale, seed],
  );
  const values = useRef<{ puffs: Animated.Value[]; specks: Animated.Value[] }>({
    puffs: [],
    specks: [],
  }).current;
  if (values.puffs.length !== plan.puffs.length)
    values.puffs = plan.puffs.map(() => new Animated.Value(0));
  if (values.specks.length !== plan.specks.length)
    values.specks = plan.specks.map(() => new Animated.Value(0));

  useEffect(() => {
    const all = [...values.puffs, ...values.specks].map(
      (value) => [value, 1] as const,
    );
    if (!moving) {
      settleValues(all)();
      return;
    }
    for (const value of [...values.puffs, ...values.specks]) value.setValue(0);
    let timeline = 0;
    const parts: Animated.CompositeAnimation[] = [];
    plan.puffs.forEach((puff, index) => {
      parts.push(
        Animated.timing(values.puffs[index]!, {
          toValue: 1,
          duration: puff.life,
          delay: delay + puff.delay,
          // Linear in time: the sampled path carries the easing.
          easing: (t: number) => t,
          useNativeDriver: true,
        }),
      );
      timeline = Math.max(timeline, delay + puff.delay + puff.life);
    });
    plan.specks.forEach((speck, index) => {
      parts.push(
        Animated.timing(values.specks[index]!, {
          toValue: 1,
          duration: speck.life,
          delay: delay + speck.delay,
          easing: (t: number) => t,
          useNativeDriver: true,
        }),
      );
      timeline = Math.max(timeline, delay + speck.delay + speck.life);
    });
    return runWithWatchdog(Animated.parallel(parts), {
      timeline,
      settle: settleValues(all),
    });
  }, [delay, moving, plan, trigger, values]);

  if (!play) return null;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        styles.box,
        {
          width: size,
          height: size,
          marginLeft: -size / 2,
          marginTop: -size / 2,
        },
        style,
      ]}
      testID={testID}
    >
      {plan.puffs.map((puff, index) => {
        const colour = palette[puff.tone]!;
        // Drawn at `drawn`, shown at `puff.to`: `grown` is the difference.
        const drawn = Math.min(puff.to, POWDER_ART_CAP / 2);
        const grown = puff.to / drawn;
        const box = drawn * 2;
        const gradientId = `powder-${seed}-${index}`;
        const art = (
          <Svg height={box} width={box}>
            <Defs>
              <RadialGradient cx="50%" cy="50%" id={gradientId} r="50%">
                <Stop offset="0" stopColor={colour} stopOpacity={1} />
                <Stop offset="0.22" stopColor={colour} stopOpacity={1} />
                <Stop offset="1" stopColor={colour} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle
              cx={drawn}
              cy={drawn}
              fill={`url(#${gradientId})`}
              r={drawn}
            />
          </Svg>
        );
        const placed = {
          left: size / 2 - drawn,
          top: size / 2 - drawn,
          width: box,
          height: box,
        };
        if (quiet) {
          const point = puffAtProgress(puff, POWDER_TIMING.stillAt);
          return (
            <View
              key={index}
              style={[
                styles.puff,
                placed,
                {
                  opacity: point.alpha * 0.7,
                  transform: [
                    { translateX: point.x },
                    { translateY: point.y },
                    { scale: point.radius / drawn },
                  ],
                },
              ]}
              testID={testID ? `${testID}-puff` : undefined}
            >
              {art}
            </View>
          );
        }
        const path = puffPath(puff);
        const value = values.puffs[index]!;
        const along = (output: readonly number[]) =>
          value.interpolate({
            inputRange: [...path.input],
            outputRange: [...output],
            extrapolate: "clamp",
          });
        return (
          <Animated.View
            key={index}
            style={[
              styles.puff,
              placed,
              {
                opacity: along(path.opacity),
                transform: [
                  { translateX: along(path.x) },
                  { translateY: along(path.y) },
                  // Drawn at full size; scaled from its small start.
                  {
                    scale: along(
                      path.scale.map((s) => (s * puff.from * grown) / puff.to),
                    ),
                  },
                ],
              },
            ]}
            testID={testID ? `${testID}-puff` : undefined}
          >
            {art}
          </Animated.View>
        );
      })}
      {quiet
        ? null
        : plan.specks.map((speck, index) => {
            const input: number[] = [];
            const x: number[] = [];
            const y: number[] = [];
            const opacity: number[] = [];
            for (let step = 0; step <= SPECK_SAMPLES; step += 1) {
              const k = step / SPECK_SAMPLES;
              const point = speckAt(speck, speck.delay + k * speck.life, scale);
              input.push(k);
              x.push(point?.x ?? 0);
              y.push(point?.y ?? 0);
              opacity.push(point?.alpha ?? 0);
            }
            const value = values.specks[index]!;
            const along = (output: number[]) =>
              value.interpolate({
                inputRange: input,
                outputRange: output,
                extrapolate: "clamp",
              });
            const d = speck.radius * 2;
            return (
              <Animated.View
                key={`s${index}`}
                style={[
                  styles.speck,
                  {
                    left: size / 2 - speck.radius,
                    top: size / 2 - speck.radius,
                    width: d,
                    height: d,
                    borderRadius: speck.radius,
                    backgroundColor: palette[speck.tone],
                    opacity: along(opacity),
                    transform: [
                      { translateX: along(x) },
                      { translateY: along(y) },
                    ],
                  },
                ]}
                testID={testID ? `${testID}-speck` : undefined}
              />
            );
          })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: "absolute", left: "50%", top: "50%", overflow: "visible" },
  puff: { position: "absolute" },
  speck: { position: "absolute" },
});
