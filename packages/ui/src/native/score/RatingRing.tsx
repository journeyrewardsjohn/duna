import {
  RATING_RING_GEOMETRY,
  RATING_RING_TIMING,
  ratingChipText as coreChipText,
  ratingRingArcPath,
  ratingRingLabel,
  ratingRingLayout,
  ratingRingModel,
  ratingRingMotion,
  ratingRingTitle,
  type RatingChip,
  type RatingRingModel,
  type RatingRingRise,
} from "@duna/tideline-core";
import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { ProBadgeShield } from "../identity/ProBadge";
import { tokenEasing } from "../motion/easing";
import { useHaptics } from "../motion/haptics";
import { useReducedMotion } from "../motion/reduced-motion";
import { runWithWatchdog } from "../motion/watchdog";
import { PowderBurst } from "../outcome/PowderBurst";
import { useTheme } from "../theme/ThemeProvider";
import type { NativeColorRole } from "../tokens";
import { Text } from "../type/Text";

/** Named sizes, as on the web: profile hero 260, card 120, inline 40 pt. */
export type RatingRingSize = "hero" | "card" | "inline" | number;

const NAMED_SIZES = { hero: 260, card: 120, inline: 40 } as const;
/** The arc Rises to its value (900 ms). */
export const RATING_RING_RISE_MS = RATING_RING_TIMING.rise;

export interface RatingRingProps {
  /** The Duna Rating, or `null` while provisional. */
  readonly value: number | null;
  /** Change since the previous rating (positive is up). */
  readonly delta?: number | null;
  /** Accuracy band, 0 to 3 filled segments. */
  readonly reliability: number;
  /** Matches still needed before the rating shows; > 0 is provisional. */
  readonly matchesLeft?: number;
  /** Confirmed results behind the rating, said with the accuracy. */
  readonly confirmedResults?: number;
  /** The next goal; defaults to the next whole level. */
  readonly goal?: number;
  readonly size?: RatingRingSize;
  /** What the number is. "Duna Rating" is always two words. */
  readonly label?: string;
  readonly locale?: string;
  /** Motion on first show. Default on; reduced motion shows the end state. */
  readonly animate?: boolean;
  /** "level" (default): Rise from the start of the level; "change": from the old value. */
  readonly rise?: RatingRingRise;
  /** A whole level this person has not been shown yet (the server's moment). */
  readonly levelUp?: number | null;
  /** Hold the celebration (a full-screen moment is over the app). */
  readonly paused?: boolean;
  /** The celebration started (or its still showed): record it as seen. */
  readonly onLevelUpShown?: () => void;
  readonly onLevelUpDone?: () => void;
  /** The accuracy caption under the dial; default where there is room. */
  readonly caption?: boolean;
  readonly testID?: string;
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The chip's words, the same as the web ring. Pure. */
export const ratingChipText = coreChipText;

function chipTones(chip: RatingChip): {
  readonly fill: NativeColorRole;
  readonly ink: NativeColorRole;
} {
  if (
    chip.kind === "level-up" ||
    chip.kind === "top" ||
    chip.kind === "reached"
  )
    return { fill: "sun-wash", ink: "sun-ink" };
  return { fill: "surface-sunken", ink: "text-2" };
}

/** The resolved model and layout for a ring, shared with tests. Pure. */
export function ratingRingView(
  props: Pick<
    RatingRingProps,
    | "value"
    | "delta"
    | "reliability"
    | "matchesLeft"
    | "goal"
    | "label"
    | "confirmedResults"
    | "levelUp"
    | "rise"
  > & { readonly px: number; readonly locale: string },
): {
  readonly model: RatingRingModel;
  readonly layout: ReturnType<typeof ratingRingLayout>;
  readonly accessibilityLabel: string;
} {
  const model = ratingRingModel({
    value: props.value,
    delta: props.delta,
    reliability: props.reliability,
    matchesLeft: props.matchesLeft,
    confirmedResults: props.confirmedResults,
    goal: props.goal,
    levelUp: props.levelUp,
    rise: props.rise,
    locale: props.locale,
  });
  return {
    model,
    layout: ratingRingLayout(props.px),
    accessibilityLabel: ratingRingLabel(model, {
      label: props.label ?? "Duna Rating",
      locale: props.locale,
    }),
  };
}

type Phase = "wait" | "fill" | "rally" | "cross" | "done";

/**
 * The two-ring Duna Rating for React Native, drawn exactly as the web ring
 * (`@duna/tideline-core`). The outer arc is progress through the current
 * whole level toward the next one, with the goal tick at the next level; the
 * inner band is the rating's accuracy. The chip says how far to go; from 6.0
 * the Pro badge sits on its own line above the label (badge, label, number,
 * chip at every size).
 *
 * Motion (Rise, Rally, Cross): the arc Rises from the start of the level (or
 * the old value with `rise="change"`) and the accuracy segments fill in
 * sequence. An unseen level (`levelUp`) is celebrated once: the old level
 * fills, the ring Rallies with Golden hour powder and one success haptic,
 * the number counts up, the chip reads "Level N reached" ("You're a Pro" at
 * 6), then the ring Crosses into the new level with the arc from 0. Reduced
 * motion shows the end state. Every animation runs under a watchdog, so
 * motion never gates the number. One image to VoiceOver, with the sentence.
 */
export function RatingRing({
  value,
  delta,
  reliability,
  matchesLeft,
  confirmedResults,
  goal,
  size = "card",
  label = "Duna Rating",
  locale = "en-US",
  animate = true,
  rise = "level",
  levelUp,
  paused = false,
  onLevelUpShown,
  onLevelUpDone,
  caption,
  testID,
}: RatingRingProps) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const reduceMotion = useReducedMotion();
  const px = typeof size === "number" ? size : NAMED_SIZES[size];
  const { model, layout, accessibilityLabel } = ratingRingView({
    value,
    delta,
    reliability,
    matchesLeft,
    confirmedResults,
    goal,
    label,
    levelUp,
    rise,
    px,
    locale,
  });
  const motion = ratingRingMotion(model, {
    animate,
    reducedMotion: reduceMotion,
  });
  const { track, band, tick, viewBox } = RATING_RING_GEOMETRY;
  const center = viewBox / 2;
  const arcStroke = layout.arcStroke ?? track.stroke;
  const circumference = 2 * Math.PI * track.radius;
  const celebration = model.celebration;
  const celebrating = motion.kind === "level-up";
  const [phase, setPhase] = useState<Phase>(celebrating ? "wait" : "done");
  const [counted, setCounted] = useState<number | null>(null);

  const start =
    motion.kind === "rise"
      ? motion.from
      : celebrating
        ? (celebration?.fillFrom ?? 0)
        : model.progress.fraction;
  const arc = useRef(new Animated.Value(start)).current;
  const leaving = useRef(new Animated.Value(0)).current;
  const halo = useRef(new Animated.Value(0)).current;
  const chipIn = useRef(
    new Animated.Value(motion.kind === "still" ? 1 : 0),
  ).current;
  const bands = useRef(
    [0, 1, 2].map(() => new Animated.Value(motion.kind === "rise" ? 0 : 1)),
  ).current;
  const count = useRef(new Animated.Value(0)).current;
  const callbacks = useRef({ onLevelUpShown, onLevelUpDone });
  callbacks.current = { onLevelUpShown, onLevelUpDone };
  const shown = useRef(false);

  // First view or a change: Rise, the band in sequence, the chip lands.
  useEffect(() => {
    if (motion.kind !== "rise") {
      if (motion.kind === "still") {
        arc.setValue(model.progress.fraction);
        chipIn.setValue(1);
        bands.forEach((value) => value.setValue(1));
      }
      return;
    }
    const t = RATING_RING_TIMING;
    arc.setValue(motion.from);
    chipIn.setValue(0);
    bands.forEach((value) => value.setValue(0));
    const easing = tokenEasing("out");
    const all = Animated.parallel([
      Animated.timing(arc, {
        toValue: model.progress.fraction,
        duration: t.rise,
        easing,
        // strokeDashoffset is not a native-driver property.
        useNativeDriver: false,
      }),
      ...bands.map((value, index) =>
        Animated.timing(value, {
          toValue: 1,
          duration: t.bandDraw,
          delay: t.bandDelay + index * t.bandStep,
          easing,
          useNativeDriver: false,
        }),
      ),
      Animated.timing(chipIn, {
        toValue: 1,
        duration: 600,
        delay: t.chipDelay,
        easing,
        useNativeDriver: true,
      }),
    ]);
    return runWithWatchdog(all, {
      timeline: t.bandDelay + 2 * t.bandStep + t.bandDraw + t.chipDelay,
      settle: () => {
        arc.setValue(model.progress.fraction);
        chipIn.setValue(1);
        bands.forEach((value) => value.setValue(1));
      },
    });
    // Once per value: a new value Rises again.
  }, [motion.kind, model.progress.fraction]);

  // A still celebration (reduced motion) is still shown: record it, once.
  useEffect(() => {
    if (!celebration || celebrating || shown.current) return;
    shown.current = true;
    haptics.confirmed(2);
    callbacks.current.onLevelUpShown?.();
    callbacks.current.onLevelUpDone?.();
  }, [celebration, celebrating, haptics]);

  // The level-up, once it may play.
  const beats = motion.kind === "level-up" ? motion.beats : null;
  const go = celebrating && !paused;
  useEffect(() => {
    if (!go || !beats || phase !== "wait" || !celebration) return;
    if (!shown.current) {
      shown.current = true;
      callbacks.current.onLevelUpShown?.();
    }
    const t = RATING_RING_TIMING;
    const easing = tokenEasing("out");
    const final = model.progress.fraction;
    const from = celebration.countFrom;
    const to = value ?? from;
    const listener = count.addListener(({ value: progress }) =>
      setCounted(from + (to - from) * progress),
    );
    setPhase("fill");
    count.setValue(0);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const cancels: Array<() => void> = [];
    cancels.push(
      runWithWatchdog(
        Animated.parallel([
          Animated.timing(arc, {
            toValue: 1,
            duration: t.levelFill,
            easing,
            useNativeDriver: false,
          }),
          Animated.timing(count, {
            toValue: 1,
            duration: t.count,
            easing,
            useNativeDriver: false,
          }),
        ]),
        {
          timeline: t.count,
          settle: () => {
            arc.setValue(1);
            count.setValue(1);
          },
        },
      ),
    );
    timers.push(
      setTimeout(() => {
        setPhase("rally");
        haptics.confirmed(2);
        halo.setValue(0);
        chipIn.setValue(0);
        cancels.push(
          runWithWatchdog(
            Animated.parallel([
              Animated.timing(halo, {
                toValue: 1,
                duration: t.rally * 1.6,
                easing,
                useNativeDriver: false,
              }),
              Animated.timing(chipIn, {
                toValue: 1,
                duration: 600,
                easing,
                useNativeDriver: true,
              }),
            ]),
            {
              timeline: t.rally * 1.6,
              settle: () => {
                halo.setValue(1);
                chipIn.setValue(1);
              },
            },
          ),
        );
      }, beats.rally),
    );
    timers.push(
      setTimeout(() => {
        setPhase("cross");
        leaving.setValue(1);
        arc.setValue(0);
        cancels.push(
          runWithWatchdog(
            Animated.parallel([
              Animated.timing(leaving, {
                toValue: 0,
                duration: t.cross,
                easing: tokenEasing("exit"),
                useNativeDriver: false,
              }),
              Animated.timing(arc, {
                toValue: final,
                duration: t.rise,
                delay: t.cross / 2,
                easing,
                useNativeDriver: false,
              }),
            ]),
            {
              timeline: t.rise + t.cross / 2,
              settle: () => {
                leaving.setValue(0);
                arc.setValue(final);
              },
              onFinish: () => {
                setPhase("done");
                callbacks.current.onLevelUpDone?.();
              },
            },
          ),
        );
      }, beats.cross),
    );
    return () => {
      timers.forEach(clearTimeout);
      cancels.forEach((cancel) => cancel());
      count.removeListener(listener);
    };
    // The beats are fixed for a ring; `go` starts them once.
  }, [go]);

  const numberFormat = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const beforeRally = celebrating && (phase === "wait" || phase === "fill");
  const number =
    celebrating && phase !== "done" && phase !== "cross"
      ? numberFormat.format(
          phase === "wait"
            ? (celebration?.countFrom ?? value ?? 0)
            : (counted ?? celebration?.countFrom ?? 0),
        )
      : (model.label.number ?? "—");
  const chip = beforeRally ? null : model.label.chip;
  const chipStyle = chip ? chipTones(chip) : null;
  const numberSize = (layout.numberScale ?? 0.25) * px;
  const showBadge = model.pro && !(celebration?.pro && beforeRally);
  const title = ratingRingTitle({ pro: showBadge }, label, layout);
  const badgeHeight =
    layout.band === "full" ? 22 : layout.band === "medium" ? 16 : 12;
  const showCaption =
    (caption ?? layout.showCaption) && model.state !== "provisional";
  const riseIn = {
    opacity: chipIn,
    transform: [
      {
        translateY: chipIn.interpolate({
          inputRange: [0, 1],
          outputRange: [8, 0],
        }),
      },
    ],
  };

  const chipNode =
    chip && chipStyle ? (
      <Animated.View
        style={[
          styles.chip,
          { backgroundColor: colors[chipStyle.fill] },
          riseIn,
        ]}
      >
        <Text
          numberOfLines={1}
          tabular
          tone={chipStyle.ink}
          variant="micro"
          weight={600}
        >
          {ratingChipText(chip)}
        </Text>
      </Animated.View>
    ) : null;

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="image"
      accessible
      style={styles.root}
      testID={testID}
    >
      <View style={styles.stack}>
        <View style={{ width: px, height: px }}>
          {celebration && !beforeRally ? (
            <PowderBurst
              amount="burst"
              size={Math.round(px * 2.2)}
              still={!celebrating}
              tone="golden"
            />
          ) : null}
          <Svg
            height={px}
            style={{ opacity: model.opacity }}
            viewBox={`0 0 ${viewBox} ${viewBox}`}
            width={px}
          >
            <Circle
              cx={center}
              cy={center}
              fill="none"
              r={track.radius}
              stroke={
                model.dotted ? colors["text-3"] : colors["surface-sunken"]
              }
              strokeDasharray={model.dotted ? "1 9" : undefined}
              strokeLinecap={model.dotted ? "round" : "butt"}
              strokeWidth={arcStroke}
            />
            {phase === "cross" ? (
              <AnimatedCircle
                cx={center}
                cy={center}
                fill="none"
                opacity={leaving}
                r={track.radius}
                stroke={colors.action}
                strokeWidth={arcStroke}
              />
            ) : null}
            {model.progress.fraction > 0 || celebrating ? (
              <AnimatedCircle
                cx={center}
                cy={center}
                fill="none"
                r={track.radius}
                stroke={colors.action}
                strokeDasharray={`${circumference} ${circumference}`}
                strokeDashoffset={arc.interpolate({
                  inputRange: [0, 1],
                  outputRange: [circumference, 0],
                })}
                strokeLinecap="butt"
                strokeWidth={arcStroke}
                transform={`rotate(-90 ${center} ${center})`}
              />
            ) : null}
            {phase === "rally" ? (
              <AnimatedCircle
                cx={center}
                cy={center}
                fill="none"
                opacity={halo.interpolate({
                  inputRange: [0, 0.2, 1],
                  outputRange: [0, 0.55, 0],
                })}
                r={halo.interpolate({
                  inputRange: [0, 1],
                  outputRange: [track.radius, track.radius * 1.22],
                })}
                stroke={colors.sun}
                strokeWidth={arcStroke}
              />
            ) : null}
            {layout.showBand
              ? model.band.map((segment, index) => {
                  const d = ratingRingArcPath(
                    segment.startDeg,
                    segment.endDeg,
                    band.radius,
                  );
                  const length =
                    (segment.sweepDeg / 360) * 2 * Math.PI * band.radius;
                  return [
                    <Path
                      d={d}
                      fill="none"
                      key={`base-${index}`}
                      stroke={colors["surface-sunken"]}
                      strokeWidth={band.stroke}
                    />,
                    segment.filled ? (
                      <AnimatedPath
                        d={d}
                        fill="none"
                        key={`fill-${index}`}
                        stroke={colors.sun}
                        strokeDasharray={`${length} ${length}`}
                        strokeDashoffset={bands[index]!.interpolate({
                          inputRange: [0, 1],
                          outputRange: [length, 0],
                        })}
                        strokeWidth={band.stroke}
                      />
                    ) : null,
                  ];
                })
              : null}
            {layout.showTick && model.goal !== null ? (
              <Line
                stroke={colors["line-strong"]}
                strokeWidth={tick.stroke}
                x1={center}
                x2={center}
                y1={tick.y1}
                y2={tick.y2}
              />
            ) : null}
          </Svg>
          {layout.showNumber ? (
            <View pointerEvents="none" style={styles.inside}>
              {/* One order at every size: badge, label, number, chip. */}
              {showBadge ? (
                <Animated.View
                  style={celebration?.pro && phase === "rally" ? riseIn : null}
                >
                  <ProBadgeShield height={badgeHeight} />
                </Animated.View>
              ) : null}
              {title ? (
                <Text numberOfLines={1} tone="text-2" variant="phone-meta">
                  {title}
                </Text>
              ) : null}
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                style={{ fontSize: numberSize, lineHeight: numberSize * 1.1 }}
                tabular
                variant="figure"
                weight={600}
              >
                {number}
              </Text>
              {layout.showChip && !layout.chipBelow ? chipNode : null}
            </View>
          ) : null}
        </View>
        {layout.showNumber && layout.showChip && layout.chipBelow
          ? chipNode
          : null}
        {showCaption ? (
          <Text style={styles.caption} tone="text-2" variant="phone-meta">
            {model.accuracy.text}
          </Text>
        ) : null}
      </View>
      {!layout.showNumber ? (
        <View style={styles.beside}>
          <Text tabular variant="figure-sm" weight={600}>
            {number}
          </Text>
          {chipNode}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: "row", alignItems: "center", gap: 8 },
  stack: { alignItems: "center", gap: 6 },
  inside: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  beside: { gap: 4 },
  caption: { textAlign: "center" },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: "center",
  },
});
