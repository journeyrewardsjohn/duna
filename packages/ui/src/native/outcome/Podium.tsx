/**
 * PlaceMedal and Podium on native (docs/design/celebrations.md): the medal
 * (`Medal`, the web's own drawing: a disc with the Crest and the numeral on
 * a ribbon) in gold, silver and bronze for 1st to 3rd on a final result, a quiet ordinal from
 * 4th down and for anything not final. A medal is never drawn before a
 * result is final. The podium's steps rise once (Rise, staggered 3rd, 2nd,
 * 1st, through `runWithWatchdog`), the medals land and a powder burst may
 * bloom over 1st; reduced motion is the finished podium with a still cloud.
 * Silver, gold and bronze stand left to right, each naming its own place.
 */
import { useEffect, useRef } from "react";
import {
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  arrangePlacings,
  medalFor,
  ordinal,
  placeLabel,
  placeWords,
  type Medal,
  type Placing,
  type PowderTone,
} from "../../tideline/outcome/celebration-core";
import { tokenEasing } from "../motion/easing";
import { useReducedMotion } from "../motion/reduced-motion";
import { verbTiming } from "../motion/timing";
import { runWithWatchdog, settleValues } from "../motion/watchdog";
import { useTheme } from "../theme/ThemeProvider";
import type { NativeColors } from "../tokens";
import { Text } from "../type/Text";
import { Medal as MedalArt } from "./Medal";
import { PowderBurst, type PowderAmount } from "./PowderBurst";

export type MedalSize = "sm" | "md" | "lg" | "xl";
/** How wide the medal is, pt (it hangs 1.28 times as tall). */
const MEDAL: Record<MedalSize, number> = { sm: 30, md: 44, lg: 72, xl: 136 };

export function medalColours(colors: NativeColors, medal: Medal) {
  return {
    face: colors[`medal-${medal}`],
    deep: colors[`medal-${medal}-deep`],
    ink: colors["on-medal"],
  } as const;
}

export interface PlaceMedalProps {
  readonly place: number;
  /** A medal shows only on a final result; otherwise the quiet treatment. */
  readonly final: boolean;
  readonly size?: MedalSize;
  readonly tied?: boolean;
  /** The ribbon: the event's or club's colour. Default Night court. */
  readonly ribbon?: string | null;
  /** The band of light crosses the face once, on arrival. Default false. */
  readonly sheen?: boolean;
  /** Changing it sends the sheen across again. */
  readonly trigger?: unknown;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export function PlaceMedal({
  place,
  final,
  size = "md",
  tied = false,
  ribbon,
  sheen = false,
  trigger,
  style,
  testID,
}: PlaceMedalProps) {
  const { colors } = useTheme();
  const medal = final ? medalFor(place) : null;
  const words = `${tied ? "Tied " : ""}${placeWords(place, final)}`;
  if (!medal) {
    return (
      <View
        accessibilityLabel={words}
        accessibilityRole="image"
        accessible
        style={[
          styles.quiet,
          {
            minHeight: size === "sm" ? 28 : 36,
            borderColor: colors["line-strong"],
            borderStyle: final ? "solid" : "dashed",
          },
          style,
        ]}
        testID={testID}
      >
        <Text tabular tone="text-2" variant="label">
          {placeLabel({ place, tied })}
        </Text>
      </View>
    );
  }
  return (
    <View
      accessibilityLabel={words}
      accessibilityRole="image"
      accessible
      style={style}
      testID={testID}
    >
      <MedalArt
        place={place}
        ribbon={ribbon}
        sheen={sheen}
        trigger={trigger}
        width={MEDAL[size]}
      />
    </View>
  );
}

export interface PodiumProps {
  readonly placings: readonly Placing[];
  readonly final: boolean;
  readonly label: string;
  readonly provisionalNote?: string;
  /** Powder over 1st as the podium lands. Default true. */
  readonly celebrate?: boolean;
  readonly powderTone?: PowderTone;
  /** The medals' ribbon: the event's or club's colour. */
  readonly ribbon?: string | null;
  /** How much powder over 1st. Default a burst. */
  readonly powderAmount?: PowderAmount;
  /** False: the finished podium, nothing moves. */
  readonly play?: boolean;
  readonly trigger?: unknown;
  /** Fired when 1st's medal lands (for the caller's haptic); never gates. */
  readonly onLanded?: () => void;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/** The podium's beats, ms. */
export const PODIUM_TIMING = {
  steps: { 3: 0, 2: 120, 1: 240 } as Record<1 | 2 | 3, number>,
  powder: 640,
  landed: 760,
} as const;

const STEP_HEIGHT: Record<1 | 2 | 3, number> = { 1: 112, 2: 84, 3: 64 };

export function Podium({
  placings,
  final,
  label,
  provisionalNote = "Places are not final yet.",
  celebrate = true,
  powderTone = "salt",
  powderAmount = "burst",
  ribbon,
  play = true,
  trigger,
  onLanded,
  style,
  testID,
}: PodiumProps) {
  const { colors, tokens } = useTheme();
  const reduceMotion = useReducedMotion();
  const moving = play && !reduceMotion;
  const { podium, rows } = arrangePlacings(placings, final);
  const steps = useRef(
    [1, 2, 3].map(() => new Animated.Value(moving ? 0 : 1)),
  ).current;
  const landed = useRef(onLanded);
  landed.current = onLanded;

  useEffect(() => {
    const all = steps.map((value) => [value, 1] as const);
    if (!moving || podium.length === 0) {
      settleValues(all)();
      return;
    }
    for (const value of steps) value.setValue(0);
    const rise = verbTiming("rise", false).duration;
    const parts = ([1, 2, 3] as const).map((step) =>
      Animated.timing(steps[step - 1]!, {
        toValue: 1,
        duration: rise,
        delay: PODIUM_TIMING.steps[step],
        easing: tokenEasing("rise"),
        useNativeDriver: true,
      }),
    );
    const timer = setTimeout(() => landed.current?.(), PODIUM_TIMING.landed);
    const cancel = runWithWatchdog(Animated.parallel(parts), {
      timeline: PODIUM_TIMING.steps[1] + rise,
      settle: settleValues(all),
    });
    return () => {
      clearTimeout(timer);
      cancel();
    };
  }, [moving, trigger, podium.length]);

  return (
    <View
      accessibilityLabel={label}
      style={[styles.podium, { gap: tokens.space["4"] }, style]}
      testID={testID}
    >
      {podium.length > 0 ? (
        <View accessibilityRole="list" style={styles.steps}>
          {/* Silver, gold, bronze across; each says its own place. */}
          {podium.map((row) => {
            const step = Math.min(3, row.place) as 1 | 2 | 3;
            const value = steps[step - 1]!;
            return (
              <Animated.View
                key={`${row.place}-${row.name}`}
                style={[
                  styles.step,
                  {
                    opacity: value,
                    transform: [
                      {
                        translateY: value.interpolate({
                          inputRange: [0, 1],
                          outputRange: [24, 0],
                        }),
                      },
                    ],
                  },
                ]}
                testID={testID ? `${testID}-step-${row.place}` : undefined}
              >
                {celebrate && step === 1 ? (
                  <PowderBurst
                    amount={powderAmount}
                    delay={PODIUM_TIMING.powder}
                    play={play}
                    size={260}
                    style={{ top: "30%" }}
                    testID={testID ? `${testID}-powder` : undefined}
                    tone={powderTone}
                    trigger={trigger}
                  />
                ) : null}
                <PlaceMedal
                  final
                  place={row.place}
                  ribbon={ribbon}
                  sheen={play}
                  size={step === 1 ? "lg" : "md"}
                  tied={row.tied}
                  trigger={trigger}
                />
                <Text
                  numberOfLines={2}
                  style={styles.centre}
                  variant="label"
                  weight={600}
                >
                  {row.yours ? `${row.name} · You` : row.name}
                </Text>
                {row.detail ? (
                  <Text
                    numberOfLines={1}
                    style={styles.centre}
                    tone="text-2"
                    variant="meta"
                  >
                    {row.detail}
                  </Text>
                ) : null}
                <View
                  importantForAccessibility="no-hide-descendants"
                  style={[
                    styles.block,
                    {
                      height: STEP_HEIGHT[step],
                      borderColor: colors.line,
                      backgroundColor:
                        step === 1 ? colors["float-warm"] : colors.surface,
                      borderTopLeftRadius: tokens.radius.md,
                      borderTopRightRadius: tokens.radius.md,
                    },
                  ]}
                >
                  <Text tabular tone="text-2" variant="meta">
                    {ordinal(row.place)}
                  </Text>
                </View>
              </Animated.View>
            );
          })}
        </View>
      ) : null}
      {final ? null : (
        <Text tone="text-2" variant="phone-meta">
          {provisionalNote}
        </Text>
      )}
      {rows.length > 0 ? (
        <View accessibilityRole="list">
          {rows.map((row) => (
            <View
              key={`${row.place}-${row.name}`}
              style={[
                styles.row,
                { borderTopColor: colors.line, gap: tokens.space["3"] },
              ]}
            >
              <PlaceMedal
                final={final}
                place={row.place}
                ribbon={ribbon}
                size="sm"
                tied={row.tied}
              />
              <Text
                style={styles.rowName}
                variant="phone-body"
                weight={row.yours ? 600 : undefined}
              >
                {row.name}
              </Text>
              {row.detail ? (
                <Text tone="text-2" variant="phone-meta">
                  {row.detail}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  quiet: {
    minWidth: 48,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 999,
  },
  podium: { alignSelf: "stretch" },
  steps: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 8,
    paddingTop: 48,
  },
  step: { flex: 1, maxWidth: 160, alignItems: "center", gap: 4 },
  centre: { textAlign: "center" },
  block: {
    alignSelf: "stretch",
    alignItems: "center",
    paddingTop: 8,
    marginTop: 8,
    borderWidth: 1,
    borderBottomWidth: 0,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rowName: { flex: 1 },
});
