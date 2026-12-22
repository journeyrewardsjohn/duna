/**
 * A tryout result (TEAMS-APP), what the push "Tryout results are in" and the
 * in-app notice open (`duna://teams/results/<resultId>`, route `teamResult`).
 *
 * - Sealed: Night court, "Teams are out.", "Open it when you're ready.", the
 *   program on a sealed card, a line when a guardian got it too, and one
 *   button, "See your team". The person chooses the moment.
 * - Revealed: `openResult` records the first open and returns the team.
 *   The ground crosses to the team's colour, the mark builds with one rally
 *   of rings and one throw of sand (medium impact as it completes), then
 *   "You made <team>." (success), the coaches, teammates one by one (a light
 *   tick each), the first practice and "Meet your team". Reduced motion:
 *   everything at once. An opened result shows at rest; the team page's
 *   "Replay the reveal" opens this route with `subject: "replay"`.
 * - Not placed: a plain First light screen with the club's note and its next
 *   step (opened in the app when the club offers it publicly), and "Message
 *   coach" when the club can be messaged. No sealed card, no rings, no share.
 */
import { StatusBar } from "expo-status-bar";
import { useContext, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  DunaMark,
  Glass,
  Icon,
  LoadingState,
  OutcomeMoment,
  Rise,
  Surface,
  Text,
  Title,
  useHaptics,
  useReducedMotion,
  useTheme,
} from "@duna/ui/native";
import { teamColour } from "@duna/ui/native/identity";
import { usePane } from "@duna/ui/native/layout";
import { usePlayerRuntime } from "../../../runtime";
import {
  RouteChromeContext,
  RouteEntryContext,
  useShell,
} from "../../app/ShellContext";
import { usePaneEdges } from "../../app/ui";
import { BackControl } from "../../shared/BackControl";
import { SurfaceTopRow } from "../event-day/parts";
import { Button } from "../messages/parts";
import { useMoments } from "../moments/MomentsHost";
import { canOfferShare, teamMadeKey } from "../moments/moments-model";
import { useReadableInset } from "../score/parts";
import { InvitationAnswer } from "./InvitationAnswer";
import { MessageCoachSheet } from "./MessageCoachSheet";
import {
  CoachLine,
  FailureState,
  MateTile,
  TeamTitle,
  coachLines,
} from "./parts";
import {
  MATES_SHOWN,
  firstPracticeLines,
  guardianLine,
  madeTitle,
  publishedLine,
  revealMates,
  revealPlan,
  rosterLine,
  type ResultCard,
  type Reveal,
} from "./teams-model";
import { useTeams, failureOf, type Failure } from "./use-teams";

type Made = Extract<Reveal, { outcome: "made" }>;
type NotPlaced = Extract<Reveal, { outcome: "not-placed" }>;

/** The sides of a screen: the pane's safe edges and a readable column. */
function useSides() {
  const edges = usePaneEdges();
  const inset = useReadableInset(20);
  return {
    edges,
    side: {
      paddingLeft: edges.left + inset,
      paddingRight: edges.right + inset,
    },
  };
}

function Sealed({
  card,
  opening,
  failure,
  onOpen,
}: {
  readonly card: ResultCard;
  readonly opening: boolean;
  readonly failure?: Failure;
  readonly onOpen: () => void;
}) {
  const { colors, tokens } = useTheme();
  const { settings } = usePlayerRuntime();
  const { edges, side } = useSides();
  const junior = Boolean(
    settings?.profile.ageBand && settings.profile.ageBand !== "adult",
  );
  const line = guardianLine(card, junior);
  return (
    <Surface
      radius="none"
      style={[
        styles.fill,
        {
          paddingTop: edges.top + tokens.space["2"],
          paddingBottom: edges.bottom + tokens.space["6"],
          gap: tokens.space["5"],
          ...side,
        },
      ]}
      testID="team-sealed"
      variant="night-court"
    >
      <SurfaceTopRow />
      <View style={[styles.fill, styles.centre, { gap: tokens.space["5"] }]}>
        <Rise>
          <Glass
            style={{
              alignItems: "center",
              gap: tokens.space["2"],
              paddingVertical: tokens.space["6"],
              paddingHorizontal: tokens.space["5"],
            }}
            testID="team-sealed-card"
          >
            <Rise delay={200} from="top" mode="grow">
              <View
                style={[styles.seam, { backgroundColor: colors["glass-edge"] }]}
              />
            </Rise>
            <DunaMark color={tokens.brand.dune} decorative size={28} />
            <Text
              style={[styles.centred, { color: colors["on-sf"] }]}
              variant="phone-heading"
            >
              {card.programTitle}
            </Text>
            <Text
              style={[styles.centred, { color: colors["on-sf-muted"] }]}
              variant="phone-meta"
            >
              {[
                card.organizationName,
                publishedLine(card.publishedAt, card.timezone),
              ].join(" · ")}
            </Text>
            {card.actingAsGuardian ? (
              <Text
                style={[styles.centred, { color: colors["on-sf-muted"] }]}
                variant="phone-meta"
              >
                {`For ${card.person.displayName}`}
              </Text>
            ) : null}
          </Glass>
        </Rise>
        <Rise delay={120}>
          <View style={{ gap: tokens.space["2"] }}>
            <Title
              size={32}
              style={[styles.centred, { color: colors["on-sf"] }]}
            >
              Teams are out.
            </Title>
            <Text
              style={[styles.centred, { color: colors["on-sf-muted"] }]}
              variant="phone-body"
            >
              Open it when you&apos;re ready.
            </Text>
          </View>
        </Rise>
        {line ? (
          <Rise delay={240}>
            <View style={[styles.row, styles.centreRow]}>
              <Icon
                color={colors["on-sf-muted"]}
                name="junior-guardian"
                size="inline"
              />
              <Text
                style={[styles.shrink, { color: colors["on-sf-muted"] }]}
                testID="team-sealed-guardian"
                variant="phone-meta"
              >
                {line}
              </Text>
            </View>
          </Rise>
        ) : null}
      </View>
      {failure ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.centred, { color: colors["on-sf"] }]}
          variant="phone-meta"
        >
          {failure.kind === "offline"
            ? "You're offline. Your result opens as soon as the connection returns."
            : failure.kind === "missing"
              ? "This result isn't available any more. Your club can tell you more."
              : `Your result didn't open. Try again. Reference ${failure.reference}.`}
        </Text>
      ) : null}
      <Button
        busy={opening}
        label={opening ? "Opening…" : "See your team"}
        onPress={onOpen}
        testID="team-see"
      />
    </Surface>
  );
}

function Revealed({
  reveal,
  animate,
  actingFor,
  timezone,
  junior,
  onAnswered,
}: {
  readonly reveal: Made;
  readonly timezone?: string;
  /** The player themself is a junior: a guardian answers for them. */
  readonly junior: boolean;
  readonly onAnswered: (reveal: Reveal) => void;
  readonly animate: boolean;
  /** The junior a guardian opened this for. */
  readonly actingFor?: string;
}) {
  const shell = useShell();
  const haptics = useHaptics();
  const moments = useMoments();
  const runtime = usePlayerRuntime();
  const reduceMotion = useReducedMotion();
  const pane = usePane();
  const { colors, tokens } = useTheme();
  const { edges, side } = useSides();
  const { team, invitation } = reveal;
  // Turned down: the team is no longer theirs to look around in.
  const declined = invitation?.answer === "declined";
  // This screen is the team-made moment: the host never repeats it.
  useEffect(() => {
    moments.seen([teamMadeKey(team.teamId)]);
  }, [moments.seen, team.teamId]);
  const colour = teamColour(team.colourKey, tokens);
  const mates = revealMates(reveal);
  const shown = mates.slice(0, MATES_SHOWN);
  const more = mates.length - shown.length;
  const plan = useMemo(
    () => revealPlan(shown.length, reduceMotion || !animate),
    [animate, reduceMotion, shown.length],
  );
  const practice = reveal.firstPractice
    ? firstPracticeLines(reveal.firstPractice)
    : null;
  const coaches = coachLines(team);
  // Four teammates a row on a phone, more in a wider pane.
  const columns = pane.width >= 600 ? 6 : 4;
  // The grid's own measured width (0 until the first layout pass).
  const [gridWidth, setGridWidth] = useState(0);
  const tile = Math.max(
    56,
    Math.floor(((gridWidth || 300) - (columns - 1) * 8) / columns),
  );

  useEffect(() => {
    if (!animate) return;
    const timers = plan.haptics.map(({ at, kind }) =>
      setTimeout(() => {
        if (kind === "medium") haptics.confirmed(1);
        else if (kind === "success") haptics.confirmed(2);
        else haptics.pointScored();
      }, at),
    );
    return () => timers.forEach(clearTimeout);
  }, [animate, haptics, plan]);

  const meet = () => {
    shell.open("team", {
      targetId: team.teamId,
      ...(actingFor ? { personId: actingFor } : {}),
    });
  };

  return (
    <OutcomeMoment
      crossTo={colour.ground}
      kind="won"
      play={animate}
      style={[
        styles.fill,
        {
          paddingTop: edges.top + tokens.space["2"],
          paddingBottom: edges.bottom + tokens.space["6"],
          ...side,
        },
      ]}
      testID="team-reveal"
      top={<SurfaceTopRow />}
    >
      <View style={{ gap: tokens.space["4"], paddingTop: tokens.space["4"] }}>
        <Rise appear={animate} delay={plan.title}>
          <View style={{ gap: tokens.space["1"], alignItems: "center" }}>
            <TeamTitle
              name={team.name}
              testID="team-made-title"
              text={
                declined
                  ? `You turned down ${team.name}.`
                  : madeTitle(team.name)
              }
            />
            <Text
              style={[styles.centred, { color: colors["on-sf-muted"] }]}
              variant="phone-body"
            >
              {`${team.programTitle} · ${team.organizationName}`}
            </Text>
          </View>
        </Rise>
        {coaches.length && !declined ? (
          <Rise appear={animate} delay={plan.coaches}>
            <Glass
              style={{ gap: tokens.space["3"], padding: tokens.space["4"] }}
            >
              {coaches.map((coach, index) => (
                <CoachLine
                  key={`${coach.name}-${index}`}
                  name={coach.name}
                  role={coach.role}
                  size={index === 0 ? 44 : 36}
                />
              ))}
            </Glass>
          </Rise>
        ) : null}
        {mates.length && !declined ? (
          <Glass
            style={{ gap: tokens.space["3"], padding: tokens.space["4"] }}
            testID="team-mates"
          >
            <Rise appear={animate} delay={plan.coaches + 240}>
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                {`Your teammates · ${rosterLine(team.players.length)}`}
              </Text>
            </Rise>
            <View
              onLayout={(event) =>
                setGridWidth(Math.floor(event.nativeEvent.layout.width))
              }
              style={[styles.grid, { gap: 8 }]}
            >
              {shown.map((mate, index) => (
                <Rise
                  appear={animate}
                  delay={plan.mates[index] ?? 0}
                  key={mate.personId}
                >
                  <MateTile mate={mate} width={tile} />
                </Rise>
              ))}
              {more > 0 ? (
                <Rise appear={animate} delay={plan.mates.at(-1) ?? 0}>
                  <View
                    accessibilityLabel={`${more} more`}
                    accessible
                    style={[styles.moreTile, { width: tile }]}
                  >
                    <View
                      style={[
                        styles.moreDot,
                        { borderColor: colors["glass-edge"] },
                      ]}
                    >
                      <Text
                        style={{ color: colors["on-sf"] }}
                        variant="phone-meta"
                        weight={600}
                      >
                        {`+${more}`}
                      </Text>
                    </View>
                    <Text
                      style={{ color: colors["on-sf"] }}
                      variant="phone-meta"
                    >
                      more
                    </Text>
                  </View>
                </Rise>
              ) : null}
            </View>
          </Glass>
        ) : null}
        {practice && !declined ? (
          <Rise appear={animate} delay={plan.practice}>
            <Glass
              style={[styles.row, { padding: tokens.space["4"] }]}
              testID="team-first-practice"
            >
              <Icon color={colors["on-sf"]} name="schedule" size="control" />
              <View style={styles.shrink}>
                <Text
                  style={{ color: colors["on-sf"] }}
                  variant="phone-body"
                  weight={600}
                >
                  {practice.title}
                </Text>
                <Text
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-meta"
                >
                  {practice.detail}
                </Text>
              </View>
            </Glass>
          </Rise>
        ) : null}
        {invitation ? (
          <Rise appear={animate} delay={plan.action}>
            <InvitationAnswer
              {...(actingFor ? { actingFor } : {})}
              invitation={invitation}
              junior={junior}
              onAnswered={onAnswered}
              reveal={reveal}
              {...(timezone ? { timezone } : {})}
            />
          </Rise>
        ) : null}
        {declined ? null : (
          <Rise appear={animate} delay={plan.action}>
            <View style={styles.actions}>
              <View style={styles.actionFill}>
                <Button
                  label="Meet your team"
                  onPress={meet}
                  testID="team-meet"
                />
              </View>
              {canOfferShare("team-made", runtime.mode) ? (
                <Pressable
                  accessibilityLabel="Share"
                  accessibilityRole="button"
                  hitSlop={4}
                  // The team card: made and cleaned on the server (a junior's
                  // only by their guardian). Quiet: an icon beside what is next.
                  onPress={() =>
                    moments.share({
                      keys: [teamMadeKey(team.teamId)],
                      kind: "team-made",
                      title: madeTitle(team.name),
                      share: "quiet",
                      animation: true,
                    })
                  }
                  style={[
                    styles.shareIcon,
                    {
                      borderColor: colors["glass-edge"],
                      backgroundColor: colors["glass-fill"],
                    },
                  ]}
                  testID="team-share"
                >
                  <Icon color={colors["on-sf"]} name="upload" size="control" />
                </Pressable>
              ) : null}
            </View>
          </Rise>
        )}
      </View>
    </OutcomeMoment>
  );
}

function NotPlacedView({ reveal }: { readonly reveal: NotPlaced }) {
  const chrome = useContext(RouteChromeContext);
  const shell = useShell();
  const { colors, tokens } = useTheme();
  const { edges, side } = useSides();
  const [messaging, setMessaging] = useState(false);
  const next = reveal.nextProgram;
  const nextHref = next?.href;
  return (
    <Surface
      radius="none"
      style={[
        styles.fill,
        {
          paddingTop: edges.top + tokens.space["2"],
          paddingBottom: edges.bottom + tokens.space["8"],
          gap: tokens.space["5"],
          ...side,
        },
      ]}
      testID="team-not-placed"
      variant="first-light"
    >
      {chrome.ownsStatusBar ? <StatusBar style="dark" /> : null}
      {chrome.onBack ? (
        <View style={styles.top}>
          <BackControl
            onPress={chrome.onBack}
            testID="team-back"
            to={chrome.backLabel}
          />
        </View>
      ) : null}
      <Rise>
        <View style={{ gap: tokens.space["2"] }}>
          <Title size={30}>Tryout results are in.</Title>
          <Text tone="text-2" variant="phone-body">
            You were not placed on a team this season.
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {`${reveal.programTitle} · ${reveal.organizationName}`}
          </Text>
        </View>
      </Rise>
      <Rise delay={120}>
        <View
          style={[
            styles.note,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
              borderRadius: tokens.radius.card,
              padding: tokens.space["4"],
              gap: tokens.space["2"],
            },
          ]}
          testID="team-club-note"
        >
          <Text tone="text-2" variant="phone-meta" weight={600}>
            {`A note from ${reveal.organizationName}`}
          </Text>
          <Text variant="phone-body">{reveal.note}</Text>
        </View>
      </Rise>
      {next ? (
        <Rise delay={240}>
          <Pressable
            accessibilityHint={
              nextHref
                ? `Opens ${next.title} at ${reveal.organizationName}`
                : undefined
            }
            accessibilityLabel={`Next step from the club: ${next.title}`}
            accessibilityRole={nextHref ? "link" : undefined}
            disabled={!nextHref}
            onPress={nextHref ? () => shell.openPath(nextHref) : undefined}
            style={[
              styles.note,
              {
                backgroundColor: colors.surface,
                borderColor: colors.line,
                borderRadius: tokens.radius.card,
                padding: tokens.space["4"],
                gap: tokens.space["1"],
              },
            ]}
            testID="team-next-step"
          >
            <Text tone="text-2" variant="phone-meta" weight={600}>
              Next step from the club
            </Text>
            <View style={styles.row}>
              <Icon name="whistle" size="control" />
              <Text style={styles.shrink} variant="phone-body" weight={600}>
                {next.title}
              </Text>
              {nextHref ? <Icon name="chevron-right" size="inline" /> : null}
            </View>
            <Text tone="text-2" variant="phone-meta">
              {nextHref
                ? "See what it involves and how to join."
                : `Ask ${reveal.organizationName} how to join. It shows in Training once you're in.`}
            </Text>
          </Pressable>
        </Rise>
      ) : null}
      {reveal.club ? (
        <Rise delay={360}>
          <Button
            icon="message"
            label="Message coach"
            onPress={() => setMessaging(true)}
            testID="team-message-coach"
          />
          <MessageCoachSheet
            club={reveal.club}
            onClose={() => setMessaging(false)}
            programTitle={reveal.programTitle}
            visible={messaging}
          />
        </Rise>
      ) : null}
    </Surface>
  );
}

export function TeamResultScreen() {
  const entry = useContext(RouteEntryContext);
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const { isOffline, settings } = usePlayerRuntime();
  const junior = Boolean(
    settings?.profile.ageBand && settings.profile.ageBand !== "adult",
  );
  const teams = useTeams();
  const { edges, side } = useSides();
  const resultId = entry?.targetId ?? "";
  const replay = entry?.subject === "replay";
  const card = teams.results.find((item) => item.resultId === resultId);
  const [reveal, setReveal] = useState<Reveal>();
  const [animate, setAnimate] = useState(false);
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState<Failure>();

  const open = async (play: boolean) => {
    setOpening(true);
    setFailure(undefined);
    try {
      const next = await teams.openResult(resultId);
      setAnimate(play && next.outcome === "made");
      setReveal(next);
    } catch (error) {
      haptics.refused();
      setFailure(failureOf(error, "player.teams.open_failed", isOffline));
    } finally {
      setOpening(false);
    }
  };

  // An opened or not-placed result, and a replay, open without the card.
  const state = card?.state;
  useEffect(() => {
    if (reveal || opening || failure) return;
    if (!state) return;
    if (state === "sealed" && !replay) return;
    void open(replay);
  }, [state, replay, resultId]);

  let body;
  if (reveal?.outcome === "made")
    body = (
      <Revealed
        actingFor={card?.actingAsGuardian ? card.person.personId : undefined}
        animate={animate}
        junior={junior}
        onAnswered={(next) => {
          setAnimate(false);
          setReveal(next);
        }}
        reveal={reveal}
        {...(card?.timezone ? { timezone: card.timezone } : {})}
      />
    );
  else if (reveal?.outcome === "not-placed")
    body = <NotPlacedView reveal={reveal} />;
  else if (card?.state === "sealed" && !replay)
    body = (
      <Sealed
        card={card}
        failure={failure}
        onOpen={() => void open(true)}
        opening={opening}
      />
    );
  else
    body = (
      <Surface
        radius="none"
        style={[
          styles.fill,
          {
            paddingTop: edges.top + tokens.space["2"],
            paddingBottom: edges.bottom + tokens.space["6"],
            gap: tokens.space["4"],
            ...side,
          },
        ]}
        testID="team-result-waiting"
        variant="night-court"
      >
        <SurfaceTopRow />
        {(failure ?? (teams.phase === "failed" ? teams.failure : undefined)) ? (
          <View
            style={{
              backgroundColor: colors.surface,
              borderRadius: tokens.radius.card,
              padding: tokens.space["4"],
            }}
          >
            <FailureState
              failure={(failure ?? teams.failure)!}
              missing={{
                title: "This result isn't here",
                text: "The club may have withdrawn it. Your club can tell you more.",
              }}
              onRetry={() => {
                setFailure(undefined);
                if (card) void open(replay);
                else void teams.refresh();
              }}
              what="your result"
            />
          </View>
        ) : teams.phase === "ready" && !card ? (
          <View
            style={{
              backgroundColor: colors.surface,
              borderRadius: tokens.radius.card,
              padding: tokens.space["4"],
            }}
          >
            <FailureState
              failure={{ kind: "missing" }}
              missing={{
                title: "This result isn't here",
                text: "The club may have withdrawn it. Your club can tell you more.",
              }}
              onRetry={() => void teams.refresh()}
              what="your result"
            />
          </View>
        ) : (
          <LoadingState label="Opening your result" loading skeleton="card" />
        )}
      </Surface>
    );

  return (
    <ScrollView
      contentContainerStyle={styles.grow}
      style={{ backgroundColor: colors.ground }}
      testID="team-result"
    >
      {body}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  actionFill: { flex: 1 },
  shareIcon: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 28,
  },
  grow: { flexGrow: 1 },
  fill: { flexGrow: 1 },
  centre: { justifyContent: "center" },
  centred: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  centreRow: { justifyContent: "center", gap: 8 },
  shrink: { flexShrink: 1, minWidth: 0 },
  seam: { width: 1, height: 28 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  moreTile: { alignItems: "center", gap: 6 },
  moreDot: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  note: { borderWidth: StyleSheet.hairlineWidth },
  top: { minHeight: 44, justifyContent: "center", alignItems: "flex-start" },
});
