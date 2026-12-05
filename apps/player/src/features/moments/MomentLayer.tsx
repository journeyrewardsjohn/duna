/**
 * One moment, drawn (docs/design/celebrations.md, the Duna Outcomes board).
 *
 * `MomentScreen`: a burst or a bloom takes the whole screen. The ground
 * crosses from Night court to where the moment lands (Golden hour for a
 * win, silver and bronze for those medals, the club's colour for a
 * membership, Tide for a loss), the powder blooms across the whole screen
 * and the medal or the mark, the headline, one line and what was earned
 * arrive through it, centred, with the actions beneath: Share leads on a
 * win and is a quiet icon on a loss. A tap anywhere skips it. A loss and a
 * finished season get the same screen, quiet: no dust.
 *
 * `MomentCard`: a puff stays small, a card over the top of the app.
 *
 * Words first: the title is readable from the first frame and the powder is
 * decorative, never touchable. Reduced motion and Low Power Mode get the
 * still (the host forces it with `MotionPreference`). Which stage a moment
 * gets is decided in `moments-model.ts`.
 */
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  Icon,
  MembershipMoment,
  MomentGround,
  MomentSun,
  Numerals,
  OutcomeMoment,
  PlaceMedal,
  PowderBurst,
  Rise,
  Text,
  Title,
  TitleRegion,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../messages/parts";
import {
  bloomReach,
  momentGround,
  shareEntry,
  type Moment,
  type MomentPlan,
  type MomentPowder,
} from "./moments-model";

export interface MomentLayerProps {
  readonly moment: Moment;
  readonly plan: MomentPlan;
  /** The member's own name, for the club's card. */
  readonly memberName: string;
  /** The bloom has landed (the host's one haptic). */
  readonly onBloom: () => void;
  readonly onShare: () => void;
  readonly onNext: () => void;
  readonly onClose: () => void;
}

/** A club's colour leads its powder; Salt and Dune soften it. */
function useClubColours(powder: MomentPowder | null): string[] | undefined {
  const { tokens } = useTheme();
  return powder?.clubColour
    ? [powder.clubColour, tokens.brand.salt, tokens.brand.dune]
    : undefined;
}

/** When each stage's hero lands and its powder is thrown, ms. */
export const BLOOM_BEAT = {
  rally: 620,
  medal: 520,
  rating: 360,
  membership: 760,
} as const;

function Words({
  moment,
  plan,
  delay,
}: Pick<MomentLayerProps, "moment" | "plan"> & { readonly delay: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.words}>
      <Rise delay={delay}>
        {/\d/.test(moment.title) ? (
          // A numeral is never set in Jost: Geist carries a place or a rating.
          <Text
            accessibilityRole="header"
            style={[styles.centre, { color: colors["on-sf"] }]}
            testID="moment-title"
            variant="phone-title"
          >
            {moment.title}
          </Text>
        ) : (
          <Title size={34} style={styles.centre} testID="moment-title">
            {moment.title}
          </Title>
        )}
      </Rise>
      <Rise delay={delay + 120}>
        <Text
          style={[styles.centre, { color: colors["on-sf-muted"] }]}
          variant="phone-body"
        >
          {moment.detail}
        </Text>
      </Rise>
      {plan.reason ? (
        <Rise delay={delay + 240}>
          <View style={[styles.reason, { backgroundColor: colors["on-sf"] }]}>
            <Text
              style={{ color: colors["sf-night-court-base"] }}
              variant="label"
              weight={600}
            >
              {plan.reason}
            </Text>
          </View>
        </Rise>
      ) : null}
    </View>
  );
}

/** The earned marks and the club's published prize, beside the place. */
function Earned({
  plan,
  delay,
}: {
  readonly plan: MomentPlan;
  readonly delay: number;
}) {
  const { colors, tokens } = useTheme();
  const items = [
    ...(plan.medal?.marks ?? []),
    ...(plan.prize ? [`Prize: ${plan.prize}`] : []),
  ];
  if (items.length === 0) return null;
  return (
    <Rise delay={delay}>
      <View style={[styles.chips, { gap: tokens.space["2"] }]}>
        {items.map((item) => (
          <View
            key={item}
            style={[
              styles.chip,
              {
                borderColor: colors["glass-edge"],
                backgroundColor: colors["glass-fill"],
              },
            ]}
          >
            <Text style={{ color: colors["on-sf"] }} variant="label">
              {item}
            </Text>
          </View>
        ))}
      </View>
    </Rise>
  );
}

/** The screen's own buttons: a white pill leads, glass follows. */
function ScreenButton({
  label,
  icon,
  kind,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly icon?: GlyphName;
  readonly kind: "lead" | "glass" | "icon";
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const { colors } = useTheme();
  const lead = kind === "lead";
  const ink = lead ? colors["sf-night-court-base"] : colors["on-sf"];
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={kind === "icon" ? 4 : 0}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === "icon" ? styles.buttonIcon : styles.buttonWide,
        kind === "lead" ? styles.buttonLead : null,
        lead
          ? { backgroundColor: colors["on-sf"] }
          : {
              backgroundColor: colors["glass-fill"],
              borderColor: colors["glass-edge"],
              borderWidth: 1,
            },
        pressed ? styles.pressed : null,
      ]}
      testID={testID}
    >
      {icon ? <Icon color={ink} name={icon} size="control" /> : null}
      {kind === "icon" ? null : (
        <Text
          numberOfLines={1}
          style={{ color: ink }}
          variant="phone-body"
          weight={600}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/**
 * Share leads on a win, with what is next beside it; on a quiet moment what
 * is next leads and sharing is an icon. There is always one way on.
 */
function ScreenActions({
  plan,
  onShare,
  onNext,
  onClose,
}: Pick<MomentLayerProps, "plan" | "onShare" | "onNext" | "onClose">) {
  const entry = shareEntry(plan.share);
  const next = plan.next ? (
    <ScreenButton
      key="next"
      kind={entry === "primary" ? "glass" : "lead"}
      label={plan.next.label}
      onPress={onNext}
      testID="moment-next"
    />
  ) : (
    <ScreenButton
      key="done"
      kind={entry === "primary" ? "glass" : "lead"}
      label="Done"
      onPress={onClose}
      testID="moment-done"
    />
  );
  return (
    <View style={styles.actions}>
      {entry === "primary" ? (
        <ScreenButton
          icon="upload"
          kind="lead"
          label="Share"
          onPress={onShare}
          testID="moment-share"
        />
      ) : null}
      {next}
      {entry === "icon" ? (
        <ScreenButton
          icon="upload"
          kind="icon"
          label="Share"
          onPress={onShare}
          testID="moment-share-quiet"
        />
      ) : null}
    </View>
  );
}

/** Wide enough for a phone; an iPad keeps the same column, centred. */
const COLUMN = 460;

export function MomentScreen({
  moment,
  plan,
  memberName,
  onBloom,
  onShare,
  onNext,
  onClose,
}: MomentLayerProps) {
  const { colors, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const colours = useClubColours(plan.powder);
  const ground = momentGround(moment.kind, plan);
  const bloom = useRef(onBloom);
  bloom.current = onBloom;
  // The medal and the number land on their own beat (the mark and the
  // club's card report theirs).
  const lands = plan.stage === "medal" || plan.stage === "rating";
  const beat =
    plan.stage === "medal"
      ? BLOOM_BEAT.medal
      : plan.stage === "rating"
        ? BLOOM_BEAT.rating
        : plan.stage === "membership"
          ? BLOOM_BEAT.membership
          : BLOOM_BEAT.rally;
  useEffect(() => {
    if (!lands) return;
    const timer = setTimeout(() => bloom.current(), beat);
    return () => clearTimeout(timer);
  }, [beat, lands]);

  // Where the hero's centre is on the screen, pt from the top. Until it is
  // measured (well before the bloom's beat) it is a little above the middle.
  const [heroAt, setHeroAt] = useState(Math.round(window.height * 0.36));

  let hero: ReactNode;
  if (plan.stage === "membership") {
    hero = (
      <View style={styles.cardStage}>
        <MembershipMoment
          bare
          clubColour={plan.powder?.clubColour}
          clubName={moment.organization?.name ?? moment.title}
          memberName={memberName}
          onLanded={onBloom}
          powder={false}
          testID="moment-membership"
        />
      </View>
    );
  } else if (plan.stage === "medal" && plan.medal?.metal) {
    hero = (
      <View style={styles.medalStage}>
        <MomentSun metal={plan.medal.metal} testID="moment-sun" />
        <Rise delay={beat - 160} mode="lift">
          <PlaceMedal
            final
            place={plan.medal.place}
            ribbon={moment.organization?.colour}
            sheen
            size="xl"
            testID="moment-medal"
          />
        </Rise>
      </View>
    );
  } else if (plan.stage === "place") {
    hero = (
      <View
        accessibilityLabel={plan.medal?.label}
        accessible
        style={styles.numberStage}
        testID="moment-place"
      >
        <Rise delay={240}>
          <Numerals
            family="ui"
            style={[styles.bigNumber, { color: colors["on-sf"] }]}
            variant="figure-xl"
          >
            {plan.medal?.label ?? ""}
          </Numerals>
        </Rise>
      </View>
    );
  } else if (plan.stage === "rating") {
    hero = (
      <View style={styles.numberStage}>
        <Rise delay={beat - 120}>
          {plan.number ? (
            <Numerals
              family="ui"
              style={[styles.bigNumber, { color: colors["on-sf"] }]}
              testID="moment-number"
              variant="figure-xl"
            >
              {plan.number}
            </Numerals>
          ) : (
            <Icon color={colors["on-sf"]} name="rating" size="nav" />
          )}
        </Rise>
      </View>
    );
  } else {
    // A rally (with powder) or the quiet step back.
    const quiet = plan.stage === "step-back";
    hero = (
      <View style={styles.markStage}>
        <OutcomeMoment
          ground="none"
          kind={quiet ? "done" : "won"}
          onMarkBuilt={onBloom}
          rings={!quiet}
          // The powder is the throw; sand on top of it would double the dust.
          sand={false}
          size="hero"
          testID={quiet ? "moment-step-back" : "moment-rally"}
        />
      </View>
    );
  }

  const column = {
    width: "100%" as const,
    maxWidth: COLUMN,
    alignSelf: "center" as const,
    paddingLeft: Math.max(insets.left, tokens.space["5"]),
    paddingRight: Math.max(insets.right, tokens.space["5"]),
  };
  return (
    <TitleRegion name="player.moment">
      <MomentGround
        clubColour={plan.powder?.clubColour ?? moment.organization?.colour}
        style={StyleSheet.absoluteFill}
        testID="moment-screen"
        to={ground}
      >
        {/* Every ground here is dark: the clock and battery read in white. */}
        <StatusBar style="light" />
        {/* The cloud: behind the words, across the whole screen, thrown from
          where the hero stands. Never touchable. */}
        {plan.powder ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <PowderBurst
              amount={plan.powder.amount}
              colours={colours}
              delay={beat}
              lift={plan.powder.lift}
              size={bloomReach(window, plan.powder)}
              style={{ top: heroAt }}
              testID="moment-powder"
              tone={plan.powder.tone}
            />
          </View>
        ) : null}
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={styles.fill}
        >
          {/* Scrolls when large type makes the words taller than the window. */}
          <ScrollView
            bounces={false}
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
            style={styles.fill}
          >
            <Pressable
              // Not one element: the words inside stay readable one by one.
              // The host announces the moment's own label when it appears.
              accessible={false}
              onPress={onClose}
              style={[
                styles.stage,
                column,
                { paddingTop: insets.top + 64, gap: tokens.space["5"] },
              ]}
              testID="moment-layer"
            >
              <View
                onLayout={(event) => {
                  const { y, height } = event.nativeEvent.layout;
                  setHeroAt(Math.round(y + height / 2));
                }}
              >
                {hero}
              </View>
              <Words
                delay={plan.stage === "membership" ? 900 : 120}
                moment={moment}
                plan={plan}
              />
              <Earned delay={480} plan={plan} />
            </Pressable>
          </ScrollView>
          <Rise delay={600}>
            <View
              style={[
                column,
                { paddingBottom: Math.max(insets.bottom, 12) + 12 },
              ]}
            >
              <ScreenActions
                onClose={onClose}
                onNext={onNext}
                onShare={onShare}
                plan={plan}
              />
            </View>
          </Rise>
          <Pressable
            accessibilityLabel="Close"
            accessibilityRole="button"
            hitSlop={8}
            onPress={onClose}
            style={[
              styles.close,
              {
                top: insets.top + 8,
                right: Math.max(insets.right, tokens.space["4"]),
                backgroundColor: colors["glass-fill"],
                borderColor: colors["glass-edge"],
              },
            ]}
            testID="moment-close"
          >
            <Icon color={colors["on-sf"]} name="close" size="control" />
          </Pressable>
        </View>
      </MomentGround>
    </TitleRegion>
  );
}

/** A puff: a small card over the top of the app. */
export function MomentCard({
  moment,
  plan,
  onBloom,
  onShare,
  onNext,
  onClose,
}: MomentLayerProps) {
  const { colors, tokens } = useTheme();
  const colours = useClubColours(plan.powder);
  const entry = shareEntry(plan.share);
  return (
    <Pressable
      accessible={false}
      onPress={onClose}
      style={[styles.card, { borderRadius: tokens.radius.panel }]}
      testID="moment-layer"
    >
      <OutcomeMoment
        kind="won"
        onMarkBuilt={onBloom}
        powder={plan.powder ? plan.powder.tone : false}
        powderAmount="puff"
        powderColours={colours}
        radius="panel"
        rings={false}
        sand={false}
        size="band"
        style={{ padding: tokens.space["5"], gap: tokens.space["3"] }}
        testID="moment-puff"
      >
        <View style={styles.cardWords}>
          <Text
            accessibilityRole="header"
            style={[styles.centre, { color: colors["on-sf"] }]}
            variant="phone-heading"
          >
            {moment.title}
          </Text>
          <Text
            style={[styles.centre, { color: colors["on-sf-muted"] }]}
            variant="phone-meta"
          >
            {moment.detail}
          </Text>
        </View>
        {entry === "none" && !plan.next ? null : (
          <View style={[styles.cardActions, { gap: tokens.space["2"] }]}>
            {plan.next ? (
              <View style={styles.cardFill}>
                <Button
                  label={plan.next.label}
                  onPress={onNext}
                  testID="moment-next"
                />
              </View>
            ) : null}
            {entry === "none" ? null : (
              <Pressable
                accessibilityLabel="Share"
                accessibilityRole="button"
                hitSlop={8}
                onPress={onShare}
                style={[
                  styles.buttonIcon,
                  styles.button,
                  { borderColor: colors["glass-edge"], borderWidth: 1 },
                ]}
                testID="moment-share-quiet"
              >
                <Icon color={colors["on-sf"]} name="upload" size="control" />
              </Pressable>
            )}
          </View>
        )}
      </OutcomeMoment>
      <Pressable
        accessibilityLabel="Close"
        accessibilityRole="button"
        hitSlop={12}
        onPress={onClose}
        style={styles.cardClose}
        testID="moment-close"
      >
        <Icon color={colors["on-sf-muted"]} name="close" size="control" />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 1 },
  stage: { flexGrow: 1, justifyContent: "center", paddingBottom: 24 },
  words: { gap: 8, alignItems: "center" },
  centre: { textAlign: "center" },
  reason: {
    minHeight: 28,
    paddingHorizontal: 12,
    marginTop: 4,
    justifyContent: "center",
    borderRadius: 999,
  },
  markStage: {
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  medalStage: {
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  numberStage: {
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 96,
  },
  cardStage: { alignSelf: "stretch" },
  bigNumber: { fontSize: 72, lineHeight: 76, letterSpacing: -2.4 },
  chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
  chip: {
    minHeight: 32,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 999,
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  button: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 999,
  },
  buttonWide: { flexShrink: 1, paddingHorizontal: 22 },
  buttonLead: { flexGrow: 1 },
  buttonIcon: { width: 56 },
  pressed: { opacity: 0.82 },
  close: {
    position: "absolute",
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 24,
  },
  card: {
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  cardWords: { gap: 4, alignItems: "center" },
  cardActions: { flexDirection: "row", alignItems: "center" },
  cardFill: { flexGrow: 1, flexBasis: 140 },
  cardClose: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
