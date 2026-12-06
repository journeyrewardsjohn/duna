/**
 * MembershipMoment on native (docs/design/celebrations.md): becoming a
 * member, in its own way. On the club's ground a line draws across, the
 * membership card rises over it, the member's name sets letter by letter,
 * the member number counts up and settles, and a powder burst in the club's
 * colours blooms behind the card and dissipates. Motion runs through
 * `runWithWatchdog`; the card's words are readable from the first frame for
 * VoiceOver (the letters are a visual layer). Reduced motion: the finished
 * card with a still cloud.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  COUNT_UP_MS,
  countUpValue,
  memberNumberText,
  type PowderTone,
} from "../../tideline/outcome/celebration-core";
import { tokenEasing } from "../motion/easing";
import { useReducedMotion } from "../motion/reduced-motion";
import { verbTiming } from "../motion/timing";
import { runWithWatchdog, settleValues } from "../motion/watchdog";
import { useTheme } from "../theme/ThemeProvider";
import { fontFace } from "../type/fonts";
import { Text } from "../type/Text";
import { PowderBurst, type PowderAmount } from "./PowderBurst";

export interface MembershipMomentProps {
  readonly clubName: string;
  /** The club's mark (a `CardClubMark` or monogram). */
  readonly clubMark?: ReactNode;
  /** The club's ground, deep enough for white text. Default Night court. */
  readonly clubColour?: string;
  /** First name + initial for a junior. */
  readonly memberName: string;
  /** Left out when the club gives no member number: no number is drawn. */
  readonly memberNumber?: number;
  readonly detail?: string;
  /** `false` for no powder. Default Golden hour. */
  readonly powder?: PowderTone | false;
  readonly powderColours?: readonly string[];
  /** How much powder. Default a burst. */
  readonly powderAmount?: PowderAmount;
  readonly play?: boolean;
  readonly trigger?: unknown;
  /** Fired when the card lands (for the caller's haptic); never gates. */
  readonly onLanded?: () => void;
  /**
   * No ground of its own: the card sits on a `MomentGround` that fills the
   * screen in the club's colour.
   */
  readonly bare?: boolean;
  readonly children?: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/** Jost for the name (a word, never a numeral). */
const BRAND_FACE = fontFace("brand", 500);

/** The moment's beats, ms (the web twin's). */
export const MEMBERSHIP_TIMING = {
  line: 0,
  card: 220,
  cardFor: 720,
  name: 520,
  letterStagger: 34,
  letterFor: 260,
  count: 640,
  powder: 760,
  landed: 940,
} as const;

export function MembershipMoment({
  clubName,
  clubMark,
  clubColour,
  memberName,
  memberNumber,
  detail,
  powder = "golden",
  powderColours,
  powderAmount = "burst",
  play = true,
  trigger,
  onLanded,
  bare = false,
  children,
  style,
  testID,
}: MembershipMomentProps) {
  const { colors, tokens } = useTheme();
  const reduceMotion = useReducedMotion();
  const moving = play && !reduceMotion;
  const letters = Array.from(memberName);
  const values = useRef({
    line: new Animated.Value(moving ? 0 : 1),
    card: new Animated.Value(moving ? 0 : 1),
    letters: [] as Animated.Value[],
  }).current;
  if (values.letters.length !== letters.length)
    values.letters = letters.map(() => new Animated.Value(moving ? 0 : 1));
  const numbered = memberNumber !== undefined;
  const number = memberNumber ?? 0;
  const [shown, setShown] = useState(moving ? countUpValue(number, 0) : number);
  const landed = useRef(onLanded);
  landed.current = onLanded;

  useEffect(() => {
    const all = [values.line, values.card, ...values.letters].map(
      (value) => [value, 1] as const,
    );
    if (!moving) {
      settleValues(all)();
      setShown(number);
      return;
    }
    for (const [value] of all) value.setValue(0);
    setShown(countUpValue(number, 0));
    const rise = verbTiming("rise", false).duration;
    const parts: Animated.CompositeAnimation[] = [
      Animated.timing(values.line, {
        toValue: 1,
        duration: rise,
        delay: MEMBERSHIP_TIMING.line,
        easing: tokenEasing("rise"),
        useNativeDriver: true,
      }),
      Animated.timing(values.card, {
        toValue: 1,
        duration: MEMBERSHIP_TIMING.cardFor,
        delay: MEMBERSHIP_TIMING.card,
        easing: tokenEasing("rise"),
        useNativeDriver: true,
      }),
      ...values.letters.map((value, index) =>
        Animated.timing(value, {
          toValue: 1,
          duration: MEMBERSHIP_TIMING.letterFor,
          delay:
            MEMBERSHIP_TIMING.name + index * MEMBERSHIP_TIMING.letterStagger,
          easing: tokenEasing("rise"),
          useNativeDriver: true,
        }),
      ),
    ];
    const timeline = Math.max(
      MEMBERSHIP_TIMING.card + MEMBERSHIP_TIMING.cardFor,
      MEMBERSHIP_TIMING.name +
        letters.length * MEMBERSHIP_TIMING.letterStagger +
        MEMBERSHIP_TIMING.letterFor,
    );
    // The number counts on a JS timer: it is text, and its final value is
    // what VoiceOver reads from the start.
    let tick: ReturnType<typeof setInterval> | undefined;
    const startCount = setTimeout(() => {
      if (!numbered) return;
      const begun = Date.now();
      tick = setInterval(() => {
        const elapsed = Date.now() - begun;
        setShown(countUpValue(number, elapsed));
        if (elapsed >= COUNT_UP_MS && tick) clearInterval(tick);
      }, 32);
    }, MEMBERSHIP_TIMING.count);
    const land = setTimeout(() => landed.current?.(), MEMBERSHIP_TIMING.landed);
    const cancel = runWithWatchdog(Animated.parallel(parts), {
      timeline,
      settle: settleValues(all),
    });
    return () => {
      clearTimeout(startCount);
      clearTimeout(land);
      if (tick) clearInterval(tick);
      cancel();
    };
  }, [number, numbered, moving, trigger, letters.length]);

  const ground = clubColour ?? tokens.brand["night-court"];
  return (
    <View
      style={[
        bare
          ? { alignItems: "stretch", gap: tokens.space["5"] }
          : [
              styles.ground,
              {
                backgroundColor: ground,
                borderRadius: tokens.radius.panel,
                padding: tokens.space["5"],
                gap: tokens.space["5"],
              },
            ],
        style,
      ]}
      testID={testID}
    >
      <View style={styles.stage}>
        {powder !== false ? (
          <PowderBurst
            amount={powderAmount}
            colours={powderColours}
            delay={MEMBERSHIP_TIMING.powder}
            play={play}
            size={powderAmount === "puff" ? 200 : 340}
            testID={testID ? `${testID}-powder` : undefined}
            tone={powder}
            trigger={trigger}
          />
        ) : null}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.line,
            {
              backgroundColor: colors["on-sf-muted"],
              transform: [{ scaleX: values.line }],
            },
          ]}
        />
        <Animated.View
          accessibilityLabel={`${clubName}. ${memberName}${numbered ? `. ${memberNumberText(number)}` : ""}${detail ? `. ${detail}` : ""}`}
          accessible
          style={[
            styles.card,
            {
              borderRadius: tokens.radius.card,
              borderColor: colors["glass-edge"],
              backgroundColor: colors["glass-solid"],
              padding: tokens.space["5"],
              opacity: values.card,
              transform: [
                {
                  translateY: values.card.interpolate({
                    inputRange: [0, 1],
                    outputRange: [56, 0],
                  }),
                },
              ],
            },
          ]}
          testID={testID ? `${testID}-card` : undefined}
        >
          <View style={[styles.club, { gap: tokens.space["2"] }]}>
            {clubMark}
            <Text
              style={{ color: colors["on-sf"] }}
              variant="label"
              weight={600}
            >
              {clubName}
            </Text>
          </View>
          <View style={styles.name}>
            {letters.map((letter, index) => {
              const value = values.letters[index]!;
              return (
                <Animated.Text
                  key={index}
                  style={{
                    color: colors["on-sf"],
                    fontSize: 28,
                    lineHeight: 32,
                    fontFamily: BRAND_FACE,
                    opacity: value,
                    transform: [
                      {
                        translateY: value.interpolate({
                          inputRange: [0, 1],
                          outputRange: [6, 0],
                        }),
                      },
                    ],
                  }}
                >
                  {letter === " " ? " " : letter}
                </Animated.Text>
              );
            })}
          </View>
          <View style={styles.foot}>
            {detail ? (
              <Text style={{ color: colors["on-sf-muted"] }} variant="meta">
                {detail}
              </Text>
            ) : (
              <View />
            )}
            {numbered ? (
              <Text
                family="mono"
                style={{ color: colors["on-sf"] }}
                tabular
                testID={testID ? `${testID}-number` : undefined}
                variant="figure-sm"
              >
                {memberNumberText(shown)}
              </Text>
            ) : null}
          </View>
        </Animated.View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  ground: { overflow: "hidden", alignItems: "stretch" },
  stage: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 360,
    paddingBottom: 16,
  },
  line: {
    position: "absolute",
    left: "-20%",
    right: "-20%",
    bottom: 0,
    height: 2,
  },
  card: {
    aspectRatio: 1.586,
    justifyContent: "space-between",
    borderWidth: 1,
  },
  club: { flexDirection: "row", alignItems: "center" },
  name: { flexDirection: "row", flexWrap: "wrap" },
  foot: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
});
