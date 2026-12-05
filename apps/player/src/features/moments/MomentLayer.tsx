/**
 * One moment, drawn (docs/design/celebrations.md): the card the host lays
 * over the app once. Words first: the title and what it was are readable
 * from the first frame; the powder is behind them, decorative and never
 * touchable. A tap on the card closes it. Reduced motion and Low Power Mode
 * get the still (the host forces it with `MotionPreference`).
 *
 * Which stage a moment gets is decided in `moments-model.ts`.
 */
import { Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  MembershipMoment,
  Numerals,
  OutcomeMoment,
  PlaceMedal,
  PowderBurst,
  Rise,
  Surface,
  Text,
  useTheme,
} from "@duna/ui/native";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "../messages/parts";
import {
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

function Words({ moment, plan }: Pick<MomentLayerProps, "moment" | "plan">) {
  const { colors } = useTheme();
  return (
    <View style={styles.words}>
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
      {plan.reason ? (
        <Text
          style={[styles.centre, { color: colors["on-sf"] }]}
          variant="label"
          weight={600}
        >
          {plan.reason}
        </Text>
      ) : null}
    </View>
  );
}

/** The earned marks and the club's published prize, beside the place. */
function Earned({ plan }: { readonly plan: MomentPlan }) {
  const { colors, tokens } = useTheme();
  const items = [
    ...(plan.medal?.marks ?? []),
    ...(plan.prize ? [`Prize: ${plan.prize}`] : []),
  ];
  if (items.length === 0) return null;
  return (
    <View style={[styles.chips, { gap: tokens.space["2"] }]}>
      {items.map((item) => (
        <View
          key={item}
          style={[styles.chip, { borderColor: colors["glass-edge"] }]}
        >
          <Text style={{ color: colors["on-sf"] }} variant="label">
            {item}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Actions({
  plan,
  onShare,
  onNext,
}: Pick<MomentLayerProps, "plan" | "onShare" | "onNext">) {
  const { colors, tokens } = useTheme();
  const entry = shareEntry(plan.share);
  if (entry === "none" && !plan.next) return null;
  return (
    <View style={[styles.actions, { gap: tokens.space["2"] }]}>
      {entry === "primary" ? (
        <View style={styles.fill}>
          <Button
            icon="send"
            label="Share"
            onPress={onShare}
            testID="moment-share"
          />
        </View>
      ) : null}
      {plan.next ? (
        <View style={styles.fill}>
          <Button
            kind={entry === "primary" ? "quiet" : "primary"}
            label={plan.next.label}
            onPress={onNext}
            testID="moment-next"
          />
        </View>
      ) : null}
      {entry === "icon" ? (
        <Pressable
          accessibilityLabel="Share"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onShare}
          style={[styles.icon, { borderColor: colors["glass-edge"] }]}
          testID="moment-share-quiet"
        >
          <Icon color={colors["on-sf"]} name="send" size="control" />
        </Pressable>
      ) : null}
    </View>
  );
}

/** When the medal or the number lands and its powder is thrown, ms. */
const STAGE_BEAT = 360;

/** A stage on the Night court: something lands in the middle, powder behind. */
function Stage({
  powder,
  delay = STAGE_BEAT,
  children,
}: {
  readonly powder: MomentPowder | null;
  readonly delay?: number;
  readonly children: ReactNode;
}) {
  const colours = useClubColours(powder);
  return (
    <View style={styles.stage}>
      {powder ? (
        <PowderBurst
          amount={powder.amount}
          colours={colours}
          delay={delay}
          lift={powder.lift}
          testID="moment-powder"
          tone={powder.tone}
        />
      ) : null}
      <Rise delay={delay - 120} mode="lift">
        {children}
      </Rise>
    </View>
  );
}

export function MomentLayer({
  moment,
  plan,
  memberName,
  onBloom,
  onShare,
  onNext,
  onClose,
}: MomentLayerProps) {
  const { colors, tokens } = useTheme();
  const colours = useClubColours(plan.powder);
  // The medal and the number land on their own beat (the mark and the
  // club's card report theirs).
  const bloom = useRef(onBloom);
  bloom.current = onBloom;
  const lands = plan.stage === "medal" || plan.stage === "rating";
  useEffect(() => {
    if (!lands) return;
    const timer = setTimeout(() => bloom.current(), STAGE_BEAT);
    return () => clearTimeout(timer);
  }, [lands]);
  const pad = { padding: tokens.space["5"], gap: tokens.space["3"] };
  const foot = (
    <>
      <Earned plan={plan} />
      <Actions onNext={onNext} onShare={onShare} plan={plan} />
    </>
  );
  let body: ReactNode;
  if (plan.stage === "membership") {
    body = (
      <MembershipMoment
        clubColour={plan.powder?.clubColour}
        clubName={moment.organization?.name ?? moment.title}
        memberName={memberName}
        onLanded={onBloom}
        powder={plan.powder ? plan.powder.tone : false}
        powderAmount={plan.powder?.amount}
        powderColours={colours}
        testID="moment-membership"
      >
        <Words moment={moment} plan={plan} />
        {foot}
      </MembershipMoment>
    );
  } else if (plan.stage === "medal" || plan.stage === "place") {
    body = (
      <Surface radius="panel" style={pad} variant="night-court">
        {plan.stage === "medal" && plan.medal ? (
          <Stage powder={plan.powder}>
            <PlaceMedal
              final
              place={plan.medal.place}
              size="lg"
              testID="moment-medal"
            />
          </Stage>
        ) : (
          <View
            accessibilityLabel={plan.medal?.label}
            accessible
            style={[styles.place, { borderColor: colors["glass-edge"] }]}
            testID="moment-place"
          >
            <Numerals
              family="ui"
              style={{ color: colors["on-sf"] }}
              variant="phone-heading"
            >
              {plan.medal?.label ?? ""}
            </Numerals>
          </View>
        )}
        <Words moment={moment} plan={plan} />
        {foot}
      </Surface>
    );
  } else if (plan.stage === "rating") {
    body = (
      <Surface radius="panel" style={pad} variant="night-court">
        <Stage powder={plan.powder}>
          {plan.number ? (
            <Numerals
              style={{ color: colors["on-sf"] }}
              testID="moment-number"
              variant="figure"
            >
              {plan.number}
            </Numerals>
          ) : (
            <Icon color={colors["on-sf"]} name="rating" size="nav" />
          )}
        </Stage>
        <Words moment={moment} plan={plan} />
        {foot}
      </Surface>
    );
  } else {
    // A rally (with powder), an everyday puff, or the quiet step back.
    const quiet = plan.stage === "step-back";
    body = (
      <OutcomeMoment
        kind={quiet ? "done" : "won"}
        onMarkBuilt={onBloom}
        powder={plan.powder ? plan.powder.tone : false}
        powderAmount={plan.powder?.amount}
        powderColours={colours}
        powderLift={plan.powder?.lift}
        radius="panel"
        rings={!quiet && plan.powder?.amount !== "puff"}
        // The powder is the throw; sand on top of it would double the dust.
        sand={false}
        size="band"
        style={pad}
        testID={quiet ? "moment-step-back" : "moment-rally"}
      >
        <Words moment={moment} plan={plan} />
        {foot}
      </OutcomeMoment>
    );
  }
  return (
    <Pressable
      // Not one element: the actions inside stay reachable. The host
      // announces the moment's own label when it appears.
      accessible={false}
      onPress={onClose}
      style={[styles.card, { borderRadius: tokens.radius.panel }]}
      testID="moment-layer"
    >
      {body}
      <Pressable
        accessibilityLabel="Close"
        accessibilityRole="button"
        hitSlop={12}
        onPress={onClose}
        style={styles.close}
        testID="moment-close"
      >
        <Icon color={colors["on-sf-muted"]} name="close" size="control" />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  close: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  words: { gap: 4, alignItems: "center" },
  centre: { textAlign: "center" },
  stage: {
    height: 108,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  place: {
    alignSelf: "center",
    minHeight: 44,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 999,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
  chip: {
    minHeight: 28,
    paddingHorizontal: 10,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 999,
  },
  actions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  fill: { flexGrow: 1, flexBasis: 140 },
  icon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 24,
  },
});
