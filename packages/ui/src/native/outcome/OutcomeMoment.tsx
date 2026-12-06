/**
 * OutcomeMoment: the moment a result lands (the Duna Outcomes board). One
 * component for every outcome: the Duna mark builds on a Tideline surface
 * (the net stands up, the crests cross out of it inner first), then,
 * optionally, one rally of rings in Dune, one throw of sand that falls and
 * fades and never bounces, and a cross-fade from the surface to a second
 * ground. Its props are about the kind and the size of a moment, never about
 * what the moment is for.
 *
 * The rings are drawn around the mark, never inside it: each starts at a
 * circle that holds the whole mark, clear, fades in over the first fifth of
 * its run and grows as it fades out.
 *
 * Motion never gates content: everything runs through `runWithWatchdog`, the
 * children are readable and touchable from the first frame, and the only
 * timer (`onMarkBuilt`, for the caller's haptic) never shows or hides
 * anything. Reduced motion: the finished state with a 200 ms fade.
 */
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { MARK_RATIO, useMarkColor } from "../brand/marks";
import { CrestLayers } from "../loaders/crest-layers";
import { tokenEasing } from "../motion/easing";
import { useReducedMotion } from "../motion/reduced-motion";
import { verbTiming } from "../motion/timing";
import { runWithWatchdog, settleValues } from "../motion/watchdog";
import { isGlassGround, Surface, type SurfaceVariant } from "../site/Surface";
import { useTheme } from "../theme/ThemeProvider";
import type { PowderTone } from "../../tideline/outcome/celebration-core";
import { PowderBurst, type PowderAmount } from "./PowderBurst";
import { sandThrow } from "./sand";

/**
 * `won`: a celebration (one rally of rings and a throw of sand by default).
 * `done`: something completed (the mark builds, nothing more by default).
 */
export type OutcomeKind = "won" | "done";
/** `hero`: a whole screen's moment. `band`: the top of a page, smaller. */
export type OutcomeSize = "hero" | "band";

export interface OutcomeMomentProps {
  readonly kind: OutcomeKind;
  readonly size?: OutcomeSize;
  /** One rally of rings (three rings, 120 ms apart). Default: `won`. */
  readonly rings?: boolean;
  /** One throw of sand off the mark. Default: `won`. */
  readonly sand?: boolean;
  /**
   * A powder burst behind the mark on the rally's beat (`true` is Golden
   * hour). Celebrations only: a win, a medal, a team made, a membership.
   * Default none.
   */
  readonly powder?: boolean | PowderTone;
  /** How much powder: a puff, a burst (the default) or a bloom. */
  readonly powderAmount?: PowderAmount;
  /** The larger throw (an upset, a comeback, a deciding set). */
  readonly powderLift?: boolean;
  /** Colours that replace the tone (a club's own). */
  readonly powderColours?: readonly string[];
  /**
   * The surface the moment starts on. Default Night court. `none`: no
   * ground of its own (it sits on a `MomentGround` that fills the screen).
   */
  readonly ground?: SurfaceVariant | "none";
  /** A second ground the surface cross-fades to (a colour from the tokens). */
  readonly crossTo?: string;
  /** False: the finished state, nothing moves (a page that shows the result). */
  readonly play?: boolean;
  /** Changing it plays the moment again (a replay). */
  readonly trigger?: unknown;
  /** Fired once the mark is built (for the caller's haptic); never gates. */
  readonly onMarkBuilt?: () => void;
  /** Hide the mark (a sealed card stands where it would be). */
  readonly mark?: boolean;
  readonly radius?: "card" | "panel" | "none";
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  /** What sits above the mark (a Back row). */
  readonly top?: ReactNode;
  /** What sits on the ground under the mark. */
  readonly children?: ReactNode;
}

/** The board's timeline, in milliseconds from the start. */
export const OUTCOME_TIMING = {
  /** The net stands up (Rise). */
  net: 0,
  /** Each crest crosses out of the net, inner first. */
  crests: [440, 320, 200] as const,
  /** When the last crest has landed. */
  markBuilt: 760,
  /** The second ground starts to show, and how long it takes. */
  crossAt: 260,
  crossFor: 1100,
  /** The first ring, the gap between rings and how long a ring lasts. */
  ringsAt: 620,
  ringGap: 120,
  ringFor: 1300,
  /** The throw of sand leaves the mark. */
  sandAt: 620,
} as const;

/** How far the powder reaches, in mark heights, for each amount. */
const POWDER_REACH: Record<PowderAmount, number> = {
  puff: 2.2,
  burst: 4,
  bloom: 4.8,
};
const RING_COUNT = 3;
const SAND_GRAINS = 46;
const MARK_HEIGHT: Record<OutcomeSize, number> = { hero: 96, band: 56 };
const RING_STROKE = 1.5;

/**
 * A ring of the rally, as a fraction of its run: it starts already larger
 * than the mark (never drawn inside it), fades in to its peak over the
 * first fifth, then grows and fades out.
 */
export const RING_MOTION = {
  /** Where the fade-in ends, as a fraction of the ring's run. */
  fadeInUntil: 0.2,
  peakOpacity: 0.55,
  /** How far it grows from its starting size. */
  endScale: 2.6,
} as const;

/**
 * A ring's starting diameter for a mark this tall: the circle through the
 * mark's corners plus the stroke, so the whole mark sits inside it.
 */
export function ringStartDiameter(markHeight: number): number {
  return (
    Math.ceil(Math.hypot(markHeight * MARK_RATIO, markHeight)) + RING_STROKE * 2
  );
}

export function OutcomeMoment({
  kind,
  size = "hero",
  rings = kind === "won",
  sand = kind === "won",
  powder = false,
  powderAmount = "burst",
  powderLift = false,
  powderColours,
  ground = "night-court",
  crossTo,
  play = true,
  trigger,
  onMarkBuilt,
  mark = true,
  radius = "none",
  style,
  testID,
  top,
  children,
}: OutcomeMomentProps) {
  const { tokens } = useTheme();
  const reduceMotion = useReducedMotion();
  const moving = play && !reduceMotion;
  const height = MARK_HEIGHT[size];
  const scale = height / MARK_HEIGHT.hero;
  // The first frame is already where the motion starts (built when at rest).
  const start = moving ? 0 : 1;
  const values = useRef({
    fade: new Animated.Value(play && reduceMotion ? 0 : 1),
    net: new Animated.Value(start),
    crests: [
      new Animated.Value(start),
      new Animated.Value(start),
      new Animated.Value(start),
    ] as const,
    cross: new Animated.Value(start),
    rings: Array.from({ length: RING_COUNT }, () => new Animated.Value(start)),
    sand: Array.from({ length: SAND_GRAINS }, () => new Animated.Value(start)),
  }).current;
  const grains = useMemo(
    () => (sand ? sandThrow(SAND_GRAINS, { scale }) : []),
    [sand, scale],
  );
  const markBuilt = useRef(onMarkBuilt);
  markBuilt.current = onMarkBuilt;

  useEffect(() => {
    const all: (readonly [Animated.Value, number])[] = [
      [values.fade, 1],
      [values.net, 1],
      ...values.crests.map((value) => [value, 1] as const),
      [values.cross, 1],
      ...values.rings.map((value) => [value, 1] as const),
      ...values.sand.map((value) => [value, 1] as const),
    ];
    if (!play) {
      settleValues(all)();
      return;
    }
    if (reduceMotion) {
      // The finished moment, faded in.
      settleValues(all)();
      values.fade.setValue(0);
      markBuilt.current?.();
      const fade = verbTiming("rise", true).duration;
      return runWithWatchdog(
        Animated.timing(values.fade, {
          toValue: 1,
          duration: fade,
          easing: tokenEasing("rise"),
          useNativeDriver: true,
        }),
        { timeline: fade, settle: settleValues([[values.fade, 1]]) },
      );
    }
    for (const [value] of all) value.setValue(0);
    values.fade.setValue(1);
    const rise = verbTiming("rise", false).duration;
    const cross = verbTiming("cross", false).duration;
    const parts: Animated.CompositeAnimation[] = [
      Animated.timing(values.net, {
        toValue: 1,
        duration: rise,
        delay: OUTCOME_TIMING.net,
        easing: tokenEasing("rise"),
        useNativeDriver: true,
      }),
      ...values.crests.map((value, index) =>
        Animated.timing(value, {
          toValue: 1,
          duration: cross,
          delay: OUTCOME_TIMING.crests[index],
          easing: tokenEasing("cross"),
          useNativeDriver: true,
        }),
      ),
    ];
    let timeline: number = OUTCOME_TIMING.markBuilt;
    if (crossTo) {
      parts.push(
        Animated.timing(values.cross, {
          toValue: 1,
          duration: OUTCOME_TIMING.crossFor,
          delay: OUTCOME_TIMING.crossAt,
          easing: tokenEasing("rise"),
          useNativeDriver: true,
        }),
      );
      timeline = Math.max(
        timeline,
        OUTCOME_TIMING.crossAt + OUTCOME_TIMING.crossFor,
      );
    }
    if (rings) {
      values.rings.forEach((value, index) => {
        const delay = OUTCOME_TIMING.ringsAt + index * OUTCOME_TIMING.ringGap;
        parts.push(
          Animated.timing(value, {
            toValue: 1,
            duration: OUTCOME_TIMING.ringFor,
            delay,
            easing: tokenEasing("rise"),
            useNativeDriver: true,
          }),
        );
        timeline = Math.max(timeline, delay + OUTCOME_TIMING.ringFor);
      });
    }
    grains.forEach((grain, index) => {
      const delay = OUTCOME_TIMING.sandAt + grain.delay;
      parts.push(
        Animated.timing(values.sand[index]!, {
          toValue: 1,
          duration: grain.life,
          delay,
          // Linear in time: the path itself carries the gravity.
          easing: (t: number) => t,
          useNativeDriver: true,
        }),
      );
      timeline = Math.max(timeline, delay + grain.life);
    });
    const timer = setTimeout(
      () => markBuilt.current?.(),
      OUTCOME_TIMING.markBuilt,
    );
    const cancel = runWithWatchdog(Animated.parallel(parts), {
      timeline,
      settle: settleValues(all),
    });
    return () => {
      clearTimeout(timer);
      cancel();
    };
  }, [crossTo, grains, play, reduceMotion, rings, trigger, values]);

  // On the dark grounds the mark is Dune (brand book); on first light, ink.
  const lightMark = useMarkColor();
  const bare = ground === "none";
  const markColor =
    bare || isGlassGround(ground) ? tokens.brand.dune : lightMark;
  const ringColor = tokens.brand.dune;
  const sandTones = [
    tokens.brand.dune,
    tokens.ramp["dune-200"],
    tokens.brand.hardwood,
    tokens.brand.salt,
  ];
  const ring = ringStartDiameter(height);
  const ringBox = { width: ring, height: ring };

  const content = (
    <>
      {crossTo ? (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: crossTo, opacity: values.cross },
          ]}
          testID={testID ? `${testID}-cross` : undefined}
        />
      ) : null}
      <Animated.View style={[styles.content, { opacity: values.fade }]}>
        {top}
        {mark ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.markWrap, { height, width: height * MARK_RATIO }]}
            testID={testID ? `${testID}-mark` : undefined}
          >
            {powder ? (
              <PowderBurst
                amount={powderAmount}
                colours={powderColours}
                delay={OUTCOME_TIMING.ringsAt}
                lift={powderLift}
                play={play}
                size={Math.round(
                  height * POWDER_REACH[powderAmount] * (powderLift ? 1.12 : 1),
                )}
                testID={testID ? `${testID}-powder` : undefined}
                tone={powder === true ? "golden" : powder}
                trigger={trigger}
              />
            ) : null}
            {rings && moving
              ? values.rings.map((value, index) => (
                  <Animated.View
                    key={index}
                    pointerEvents="none"
                    style={[
                      styles.ring,
                      ringBox,
                      {
                        marginLeft: -ringBox.width / 2,
                        marginTop: -ringBox.height / 2,
                        borderColor: ringColor,
                        // Nothing shows before the ring's own start: at 0
                        // (its resting value, through its delay) it is clear.
                        opacity: value.interpolate({
                          inputRange: [0, RING_MOTION.fadeInUntil, 1],
                          outputRange: [0, RING_MOTION.peakOpacity, 0],
                          extrapolate: "clamp",
                        }),
                        transform: [
                          {
                            scale: value.interpolate({
                              inputRange: [0, 1],
                              outputRange: [1, RING_MOTION.endScale],
                              extrapolate: "clamp",
                            }),
                          },
                        ],
                      },
                    ]}
                    testID={testID ? `${testID}-ring` : undefined}
                  />
                ))
              : null}
            <CrestLayers
              color={markColor}
              crests={values.crests}
              height={height}
              net={values.net}
            />
            {moving
              ? grains.map((grain, index) => {
                  const value = values.sand[index]!;
                  return (
                    <Animated.View
                      key={index}
                      pointerEvents="none"
                      style={[
                        styles.grain,
                        {
                          left: height * MARK_RATIO * 0.18,
                          top: height * 0.2,
                          width: grain.size,
                          height: grain.size,
                          borderRadius: grain.size / 2,
                          backgroundColor: sandTones[grain.tone],
                          opacity: value.interpolate({
                            inputRange: [...grain.input],
                            outputRange: [...grain.opacity],
                            extrapolate: "clamp",
                          }),
                          transform: [
                            {
                              translateX: value.interpolate({
                                inputRange: [...grain.input],
                                outputRange: [...grain.x],
                                extrapolate: "clamp",
                              }),
                            },
                            {
                              translateY: value.interpolate({
                                inputRange: [...grain.input],
                                outputRange: [...grain.y],
                                extrapolate: "clamp",
                              }),
                            },
                          ],
                        },
                      ]}
                      testID={testID ? `${testID}-grain` : undefined}
                    />
                  );
                })
              : null}
          </View>
        ) : null}
        {children}
      </Animated.View>
    </>
  );
  if (bare) {
    return (
      <View style={style} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <Surface
      radius={radius}
      style={[styles.ground, style]}
      testID={testID}
      variant={ground}
    >
      {content}
    </Surface>
  );
}

const styles = StyleSheet.create({
  ground: { overflow: "hidden" },
  content: { alignItems: "stretch" },
  markWrap: { alignSelf: "center", overflow: "visible" },
  ring: {
    position: "absolute",
    left: "50%",
    top: "50%",
    borderWidth: RING_STROKE,
    borderRadius: 999,
  },
  grain: { position: "absolute" },
});
