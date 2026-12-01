/**
 * Improve → Health (M-HEALTH), rebuilt from the old 4,300-line screen around
 * one question: "How ready am I today?"
 *
 * 1. Today, on a Night court surface: the number rolls in, the ring fills,
 *    one plain sentence says what it means for today and names today's
 *    booking when there is one. The sync pill sits above it.
 * 2. What moved it: Sleep, Recovery and Load, each against the player's own
 *    usual, each opening its detail (7 / 30 / 90 days).
 * 3. How do you feel? The check-in, on the page.
 * 4. Who can see this: only you by default; requests, people, Share.
 * 5. Sources: one row opening the sheet (Apple Health, Sync now, history).
 *
 * The top of the screen is one of nine states (`healthStage`): loading,
 * unavailable, consent, not connected, permission declined, first import,
 * learning, no data today, ready. A paused sync keeps everything on screen
 * and adds a retry. Readiness is training guidance, never medical advice.
 * No Health value is logged or reported from here.
 */
import { StatusBar } from "expo-status-bar";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";
import { usePane } from "@duna/ui/native/layout";
import {
  ErrorState,
  Icon,
  LoadingState,
  NumberRoll,
  OfflineState,
  Rally,
  Rise,
  StatusChip,
  Surface,
  SyncStatus,
  Text,
  Title,
  UpdatingLine,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import {
  RouteChromeContext,
  RouteEntryContext,
  useShell,
} from "../../app/ShellContext";
import { Row, usePaneEdges } from "../../app/ui";
import { Button, useLargeText } from "../messages/parts";
import { CheckIn } from "./CheckIn";
import {
  healthStage,
  READINESS_WORDS,
  readinessSentence,
  ringLabel,
  signalCards,
  syncPill,
  weekDay,
  type HealthStage,
  type SignalCard,
  type SyncPill,
} from "./health-model";
import {
  AgainstUsual,
  HealthTopRow,
  Notice,
  Panel,
  ReadinessRing,
  Spark,
  useArrival,
} from "./parts";
import { Juniors, WhoCanSee } from "./Sharing";
import { ImportProgress, SourcesSheet } from "./SourcesSheet";
import { useHealth, type HealthState } from "./use-health";

/** The pane is wide enough for three cards across and two columns below. */
const WIDE = 700;
const PRESSED = { opacity: 0.78 } as const;

const SIGNAL_ICONS: Readonly<Record<SignalCard["key"], GlyphName>> = {
  sleep: "first-light",
  recovery: "heart-rate",
  load: "flame",
};

function SyncPillView({
  pill,
  onPress,
}: {
  readonly pill: SyncPill;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityHint="Opens Sources"
      accessibilityLabel={pill.text}
      accessibilityRole="button"
      hitSlop={10}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, pressed ? PRESSED : null]}
      testID="health-sync-pill"
    >
      {pill.state === "updated" ? (
        <SyncStatus savedText={pill.text} state="saved" />
      ) : pill.state === "syncing" ? (
        <SyncStatus state="updating" />
      ) : pill.state === "paused" ? (
        <SyncStatus failedText={pill.text} state="failed" />
      ) : (
        <StatusChip>{pill.text}</StatusChip>
      )}
    </Pressable>
  );
}

/** The number, the ring, the sentence and today's plan. */
function TodayAnswer({
  health,
  stale,
  onOpen,
  onSync,
}: {
  readonly health: HealthState;
  /** The number is from an earlier day. */
  readonly stale: boolean;
  readonly onOpen: () => void;
  readonly onSync: () => void;
}) {
  const { colors, tokens } = useTheme();
  const large = useLargeText();
  const haptics = useHaptics();
  const dashboard = health.dashboard!;
  const readiness = dashboard.intelligence.readiness;
  const score = readiness.score ?? 0;
  const night = dashboard.intelligence.sleep;
  const sentence = readinessSentence({
    readiness,
    sleep: {
      hours: night?.durationHours ?? dashboard.summary.lastSleepHours,
      usualLow: dashboard.intelligence.trends.find(
        (trend) => trend.metric === "sleep-duration",
      )?.typicalLow,
      restless: night?.label === "restless",
    },
    plan: stale ? null : health.plan,
  });
  const shown = useArrival(score.toFixed(1), "0.0");
  const muted = { color: colors["on-sf-muted"] };
  const ink = { color: colors["on-sf"] };
  const words = stale
    ? `Nothing from today yet. ${weekDay(readiness.date)}: ${sentence.cause.charAt(0).toLowerCase()}${sentence.cause.slice(1)}`
    : sentence.text;
  return (
    <View style={{ gap: tokens.space["4"] }}>
      <Pressable
        accessibilityHint="Opens what is behind the number"
        accessibilityLabel={ringLabel({
          score: readiness.score,
          label: readiness.label,
          sentence: words,
          ...(stale ? { asOf: readiness.date } : {}),
        })}
        accessibilityRole="button"
        onPress={() => {
          haptics.selection();
          onOpen();
        }}
        style={({ pressed }) => [
          large ? styles.column : styles.answer,
          { gap: tokens.space["4"] },
          pressed ? PRESSED : null,
        ]}
        testID="health-readiness"
      >
        <ReadinessRing
          color={tokens.brand.dune}
          dim={stale}
          fraction={score / 10}
          track={colors["glass-fill"]}
        >
          <NumberRoll
            family="ui"
            label="Readiness"
            maxFontSizeMultiplier={1.15}
            style={ink}
            value={shown}
            variant="figure-xl"
          />
          <Text maxFontSizeMultiplier={1.3} style={muted} variant="micro">
            out of 10
          </Text>
        </ReadinessRing>
        <View style={[large ? null : styles.flex, { gap: tokens.space["2"] }]}>
          <Text style={ink} variant="heading-24" weight={600}>
            {READINESS_WORDS[readiness.label]}
          </Text>
          {stale ? (
            <StatusChip tone="warn">{`From ${weekDay(readiness.date)}`}</StatusChip>
          ) : health.plan ? (
            <View style={[styles.inline, { gap: tokens.space["2"] }]}>
              <Icon color={colors["on-sf-muted"]} name="clock" size="inline" />
              <Text
                style={[styles.flex, muted]}
                testID="health-plan"
                variant="phone-meta"
                weight={600}
              >
                {`${health.plan.phrase}: ${health.plan.title}`}
              </Text>
            </View>
          ) : null}
          <View style={[styles.inline, { gap: tokens.space["1"] }]}>
            <Text style={muted} variant="phone-meta" weight={600}>
              What is behind it
            </Text>
            <Icon
              color={colors["on-sf-muted"]}
              name="chevron-right"
              size="chip"
            />
          </View>
        </View>
      </Pressable>
      <Rise delay={120}>
        <Text
          style={ink}
          testID="health-sentence"
          variant="heading-20"
          weight={500}
        >
          {words}
        </Text>
      </Rise>
      {stale ? (
        <View style={{ gap: tokens.space["2"] }}>
          <Text style={muted} variant="phone-meta">
            Your watch passes readings to your iPhone when it is nearby and
            unlocked. Wear it for a while, then sync.
          </Text>
          <Button
            busy={health.syncing}
            icon="watch"
            kind="quiet"
            label={health.syncing ? "Syncing…" : "Sync now"}
            onPress={onSync}
            testID="health-hero-sync"
          />
        </View>
      ) : null}
      <Text style={muted} variant="micro">
        Training guidance from your own readings. Not medical advice.
      </Text>
    </View>
  );
}

function Benefit({
  icon,
  text,
}: {
  readonly icon: GlyphName;
  readonly text: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View style={[styles.inline, { gap: tokens.space["3"] }]}>
      <View
        style={[
          styles.benefitMark,
          {
            backgroundColor: colors["glass-fill"],
            borderColor: colors["glass-edge"],
          },
        ]}
      >
        <Icon color={colors["on-sf"]} name={icon} size="control" />
      </View>
      <Text
        style={[styles.flex, { color: colors["on-sf"] }]}
        variant="phone-body"
      >
        {text}
      </Text>
    </View>
  );
}

/** What the top of the screen shows for each state. */
function HeroBody({
  health,
  stage,
  onConnect,
  onSources,
  onReadiness,
}: {
  readonly health: HealthState;
  readonly stage: HealthStage;
  readonly onConnect: () => void;
  readonly onSources: () => void;
  readonly onReadiness: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [working, setWorking] = useState(false);
  const [refused, setRefused] = useState<string>();
  const muted = { color: colors["on-sf-muted"] };
  const ink = { color: colors["on-sf"] };
  const policy = health.eligibility;

  switch (stage) {
    case "loading":
      return (
        <View style={{ minHeight: 148, gap: tokens.space["3"] }}>
          <LoadingState
            count={3}
            label="Loading your readiness"
            loading
            skeleton="lines"
          />
        </View>
      );
    case "ready":
    case "no-data-today":
      return (
        <TodayAnswer
          health={health}
          onOpen={onReadiness}
          onSync={() => void health.sync()}
          stale={stage === "no-data-today"}
        />
      );
    case "importing":
      return health.importStatus ? (
        <ImportProgress onDark status={health.importStatus} />
      ) : null;
    case "learning": {
      const days = health.dashboard?.intelligence.readiness.dataDays ?? 0;
      return (
        <View style={{ gap: tokens.space["3"] }} testID="health-learning">
          <Text style={ink} variant="heading-20" weight={500}>
            Duna is still learning your usual range.
          </Text>
          <Text style={muted} variant="phone-body">
            {`${days} ${days === 1 ? "day" : "days"} of readings so far. The number compares you with your own history, so it needs a little more of it. Your readings below are already yours to read, and a check-in counts from today.`}
          </Text>
        </View>
      );
    }
    case "permission-declined":
      return (
        <View style={{ gap: tokens.space["3"] }} testID="health-declined">
          <Text style={ink} variant="heading-20" weight={500}>
            Duna cannot see any Health data yet.
          </Text>
          <Text style={muted} variant="phone-body">
            Apple Health is connected, but nothing has come through. Either
            access is off for what you chose, or those categories are empty.
            Apple never tells Duna which.
          </Text>
          <Text style={ink} variant="phone-body">
            To turn it on: open Settings, then Health, then Data Access &
            Devices, then Duna, and switch on what you want read. Or in the
            Health app: your picture, Apps, Duna.
          </Text>
          <Button
            label="Open Settings"
            onPress={() => void Linking.openSettings()}
            testID="health-open-settings"
          />
          <Button
            busy={health.syncing}
            kind="quiet"
            label={health.syncing ? "Syncing…" : "Sync again"}
            onPress={() => void health.sync()}
            testID="health-declined-sync"
          />
        </View>
      );
    case "consent": {
      const asked = policy?.consent.teenOptedIn;
      return (
        <View style={{ gap: tokens.space["3"] }} testID="health-consent">
          <Text style={ink} variant="heading-20" weight={500}>
            {asked
              ? "Waiting for your parent or guardian."
              : "Turn on Duna Health?"}
          </Text>
          <Text style={muted} variant="phone-body">
            {!asked
              ? (policy?.disclosure?.text ??
                "Duna Health needs your yes and a parent or guardian's.")
              : policy?.consent.linkedGuardian
                ? "They approve Duna Health in their own Duna account. Nothing is collected until they do."
                : "Ask a parent or guardian to link to your Duna account first. Nothing is collected until they approve."}
          </Text>
          {refused ? (
            <Text style={ink} variant="phone-meta">
              {refused}
            </Text>
          ) : null}
          {!asked ? (
            <Button
              busy={working}
              label="I agree, turn on Duna Health"
              onPress={() => {
                setWorking(true);
                setRefused(undefined);
                void health.optIn().then((outcome) => {
                  setWorking(false);
                  if (outcome.ok) haptics.confirmed(2);
                  else {
                    haptics.refused();
                    setRefused(
                      `${outcome.failure.title}. ${outcome.failure.text}`,
                    );
                  }
                });
              }}
              testID="health-opt-in"
            />
          ) : null}
        </View>
      );
    }
    case "unavailable":
      return (
        <View style={{ gap: tokens.space["3"] }} testID="health-unavailable">
          <Text style={ink} variant="heading-20" weight={500}>
            Duna Health is not available for you yet.
          </Text>
          <Text style={muted} variant="phone-body">
            {policy?.actions["view-own"].message ??
              "Duna Health is not available for your account."}
          </Text>
          {policy?.hasConnection ? (
            <Button
              kind="quiet"
              label="Delete imported Health data"
              onPress={onSources}
            />
          ) : null}
        </View>
      );
    default:
      return (
        <View style={{ gap: tokens.space["4"] }} testID="health-connect">
          <Text style={ink} variant="heading-20" weight={500}>
            Connect Apple Health and Duna answers this each morning, from your
            own sleep, heart and training.
          </Text>
          <Rally>
            <Benefit
              icon="rating"
              text="A readiness number against your own usual, with one plain sentence"
            />
            <Benefit
              icon="first-light"
              text="Sleep, recovery and load, each explained in a line"
            />
            <Benefit
              icon="film"
              text="Your heart rate on your Duna film, if you want it"
            />
          </Rally>
          {health.available ? (
            <Button
              icon="heart-rate"
              label="Connect Apple Health"
              onPress={onConnect}
              testID="health-connect-open"
            />
          ) : (
            <Text style={ink} variant="phone-body">
              Apple Health is not on this device. Open Duna on your iPhone to
              connect it.
            </Text>
          )}
          <Text style={muted} variant="phone-meta">
            Duna only reads, never writes. You choose each category, and Apple
            shows its own permission sheet. No wearable? The check-in below
            works without one.
          </Text>
        </View>
      );
  }
}

function SignalCardView({
  card,
  fill,
  onPress,
}: {
  readonly card: SignalCard;
  /** Side by side: every card is as tall as the tallest. */
  readonly fill: boolean;
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const large = useLargeText();
  return (
    <Pressable
      accessibilityHint="Opens the last 7, 30 and 90 days"
      accessibilityLabel={card.label}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        fill ? styles.grow : null,
        {
          backgroundColor: colors.surface,
          borderColor: colors.line,
          borderWidth: StyleSheet.hairlineWidth,
          borderRadius: tokens.radius.card,
          padding: tokens.space["4"],
          gap: tokens.space["3"],
        },
        pressed ? PRESSED : null,
      ]}
      testID={`health-card-${card.key}`}
    >
      <View style={styles.cardHead}>
        <View style={[styles.inline, { gap: tokens.space["2"] }]}>
          <Icon name={SIGNAL_ICONS[card.key]} size="inline" tone="text-2" />
          <Text tone="text-2" variant="phone-meta" weight={600}>
            {card.title}
          </Text>
        </View>
        <Icon name="chevron-right" size="inline" tone="text-3" />
      </View>
      <View style={styles.cardBody}>
        <View style={[styles.flex, styles.values, { gap: tokens.space["4"] }]}>
          {card.values.map((value) => (
            <View key={value.caption} style={styles.value}>
              <Text tabular variant="heading-24" weight={600}>
                {value.text}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                {value.caption}
              </Text>
            </View>
          ))}
        </View>
        {large ? null : <Spark values={card.spark} />}
      </View>
      <AgainstUsual against={card.trend.against} text={card.trend.text} />
      <Text variant="phone-body">{card.reading}</Text>
    </Pressable>
  );
}

function Section({
  title,
  line,
  children,
}: {
  readonly title: string;
  readonly line?: string;
  readonly children: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["3"] }}>
      <View style={{ gap: tokens.space["1"] }}>
        <Text accessibilityRole="header" variant="heading-20" weight={600}>
          {title}
        </Text>
        {line ? (
          <Text tone="text-2" variant="phone-meta">
            {line}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function HealthScreen() {
  const entry = useContext(RouteEntryContext);
  const chrome = useContext(RouteChromeContext);
  const shell = useShell();
  const runtime = usePlayerRuntime();
  const edges = usePaneEdges();
  const pane = usePane();
  const { colors, statusBar, tokens } = useTheme();
  // Preview links: a state, then an offset to open scrolled ("fresh+900").
  // A third part opens a sheet ("fresh+0+sources", "+connect", "+share").
  const [step, offset, sheet] = (entry?.prompt ?? "").split("+");
  const health = useHealth(step);
  const scroller = useRef<ScrollViewInstance | null>(null);
  const opened = health.preview ? sheet : undefined;
  const [sources, setSources] = useState<"overview" | "choose" | null>(
    opened === "sources" ? "overview" : opened === "connect" ? "choose" : null,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [bandHeight, setBandHeight] = useState(0);
  const [pastBand, setPastBand] = useState(false);
  const previewOffset = health.preview ? Number(offset) || 0 : 0;
  useEffect(() => {
    if (!previewOffset) return;
    const timer = setTimeout(
      () => scroller.current?.scrollTo({ y: previewOffset, animated: false }),
      700,
    );
    return () => clearTimeout(timer);
  }, [previewOffset]);

  const dashboard = health.dashboard;
  const policy = health.eligibility;
  const blocked = Boolean(policy && !policy.actions["view-own"].allowed);
  const consentPending = Boolean(
    !blocked &&
    policy?.consent.required &&
    !(policy.consent.teenOptedIn && policy.consent.guardianApproved),
  );
  const connected = dashboard?.connection?.status === "active";
  const failedLoad = Boolean(health.loadFailure && !dashboard && !blocked);
  const stage: HealthStage = failedLoad
    ? "loading"
    : healthStage({
        loading: health.loading,
        hasDashboard: Boolean(dashboard),
        blocked,
        consentPending,
        connected,
        importing: Boolean(health.importStatus),
        recordsKnown: health.records,
        readingCount:
          (dashboard?.timeline.length ?? 0) + (dashboard?.daily.length ?? 0),
        readinessScore: dashboard?.intelligence.readiness.score,
        readinessDate: dashboard?.intelligence.readiness.date,
        today: health.today,
      });
  const pill = syncPill({
    preview: health.preview && !health.syncing && !health.paused,
    connected,
    syncing: health.syncing,
    paused: Boolean(health.paused),
    lastSyncedAt: dashboard?.connection?.lastSyncedAt,
    now: health.now,
    timeZone: health.timeZone,
  });
  const showSignals =
    Boolean(dashboard) &&
    (stage === "ready" || stage === "no-data-today" || stage === "learning");
  const cards = showSignals && dashboard ? signalCards(dashboard) : [];
  const recommendation =
    stage === "ready"
      ? dashboard?.intelligence.readiness.recommendation
      : undefined;
  const regionNote =
    !blocked &&
    policy &&
    !policy.actions.sync.allowed &&
    (policy.actions.sync.reason === "region-not-supported" ||
      policy.actions.sync.reason === "region-unknown")
      ? policy.actions.sync.message
      : undefined;

  const wide = pane.width >= WIDE;
  const sideBySide = !chrome.onBack;
  const pad = tokens.space["4"];
  const openDetail = (subject: string) =>
    shell.open("health", {
      subject,
      push: true,
      ...(entry?.prompt ? { prompt: step } : {}),
    });

  const hero = (
    <Surface
      radius={sideBySide ? "panel" : "none"}
      style={{
        paddingTop: (sideBySide ? 0 : edges.top) + tokens.space["2"],
        paddingLeft: (sideBySide ? 0 : edges.left) + pad,
        paddingRight: (sideBySide ? 0 : edges.right) + pad,
        paddingBottom: tokens.space["6"],
        gap: tokens.space["4"],
        ...(sideBySide
          ? {
              marginTop: edges.top + tokens.space["2"],
              marginRight: edges.right + pad,
              marginLeft: pad,
            }
          : {}),
      }}
      testID="health-hero"
      variant="night-court"
    >
      <HealthTopRow
        action={
          blocked
            ? undefined
            : {
                label: "Sources",
                icon: "watch",
                testID: "health-sources-open",
                onPress: () => setSources("overview"),
              }
        }
      />
      <View style={{ gap: tokens.space["3"] }}>
        {stage === "loading" || blocked ? null : (
          <SyncPillView onPress={() => setSources("overview")} pill={pill} />
        )}
        <Rise>
          <Title style={{ color: colors["on-sf"] }}>
            How ready am I today?
          </Title>
        </Rise>
      </View>
      <View style={wide ? styles.heroWide : null}>
        {failedLoad ? (
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
            Your readiness could not be loaded just now.
          </Text>
        ) : (
          <HeroBody
            health={health}
            onConnect={() => setSources("choose")}
            onReadiness={() => openDetail("readiness")}
            onSources={() => setSources("overview")}
            stage={stage}
          />
        )}
      </View>
    </Surface>
  );

  const checkIn =
    stage === "loading" || stage === "unavailable" ? null : (
      <CheckIn health={health} />
    );
  const who =
    dashboard && stage !== "unavailable" && stage !== "consent" ? (
      <WhoCanSee
        health={health}
        onOpenSources={() => setSources("overview")}
        startSharing={opened === "share"}
      />
    ) : null;

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="health-screen"
    >
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        onScroll={(event) => {
          const past =
            bandHeight > 0 &&
            event.nativeEvent.contentOffset.y > bandHeight - edges.top - 8;
          if (past !== pastBand) setPastBand(past);
        }}
        ref={scroller}
        refreshControl={
          <RefreshControl
            onRefresh={() => {
              setRefreshing(true);
              void health.reload().finally(() => setRefreshing(false));
            }}
            refreshing={refreshing}
            tintColor={colors["text-3"]}
          />
        }
        scrollEventThrottle={16}
      >
        <View
          onLayout={(event: LayoutChangeEvent) =>
            setBandHeight(event.nativeEvent.layout.height)
          }
        >
          {hero}
        </View>
        <UpdatingLine
          active={health.syncing || health.refreshing}
          label="Updating your readings"
        />
        <View
          style={{
            paddingTop: tokens.space["5"],
            paddingLeft: (sideBySide ? 0 : edges.left) + pad,
            paddingRight: edges.right + pad,
            gap: tokens.space["6"],
          }}
        >
          {runtime.isOffline ? (
            <OfflineState
              compact
              lastFreshAt={
                runtime.lastSuccessfulSyncAt
                  ? new Date(runtime.lastSuccessfulSyncAt)
                  : null
              }
            />
          ) : null}
          {health.notice ? (
            <Notice onDismiss={health.dismissNotice} text={health.notice} />
          ) : null}
          {failedLoad && health.loadFailure ? (
            <Panel style={styles.bare}>
              <ErrorState
                compact
                onRetry={() => void health.reload()}
                reference={health.loadFailure.reference}
                text={health.loadFailure.text}
                title={health.loadFailure.title}
              />
            </Panel>
          ) : null}
          {health.paused ? (
            <Panel style={styles.bare} testID="health-paused">
              <ErrorState
                compact
                onRetry={() => void health.sync()}
                reference={health.pausedReference}
                text={`${health.paused} What you see below is from the last sync.`}
                title="Health sync paused"
              />
            </Panel>
          ) : null}
          {regionNote ? (
            <Panel>
              <Text variant="phone-body">{regionNote}</Text>
            </Panel>
          ) : null}

          {cards.length > 0 ? (
            <Section
              line="Each against your own usual, not anyone else's."
              title="What moved it"
            >
              <View
                style={[
                  wide ? styles.cardsWide : null,
                  { gap: tokens.space["3"] },
                ]}
              >
                <Rally itemStyle={wide ? styles.flex : undefined}>
                  {cards.map((card) => (
                    <SignalCardView
                      card={card}
                      fill={wide}
                      key={card.key}
                      onPress={() => openDetail(card.key)}
                    />
                  ))}
                </Rally>
              </View>
              {recommendation ? (
                <Panel testID="health-try">
                  <Text tone="text-2" variant="phone-meta" weight={600}>
                    One thing to try
                  </Text>
                  <Text variant="phone-body">{recommendation}</Text>
                </Panel>
              ) : null}
            </Section>
          ) : null}

          {wide ? (
            <View style={[styles.columns, { gap: tokens.space["5"] }]}>
              <View style={[styles.flex, { gap: tokens.space["6"] }]}>
                {checkIn}
              </View>
              <View style={[styles.flex, { gap: tokens.space["6"] }]}>
                {who}
                <Juniors health={health} />
              </View>
            </View>
          ) : (
            <>
              {checkIn}
              {who}
              <Juniors health={health} />
            </>
          )}

          {blocked ? null : (
            <Section title="Sources">
              <Panel style={styles.rows}>
                <Row
                  icon="watch"
                  onPress={() => setSources("overview")}
                  summary={
                    connected
                      ? `${pill.text}. What is read, sync and history`
                      : "Not connected. See what Duna would read"
                  }
                  testID="health-sources-row"
                  title="Apple Health"
                />
              </Panel>
            </Section>
          )}

          {showSignals ? (
            <Section title="Go deeper">
              <Panel style={styles.rows}>
                <Row
                  icon="rating"
                  onPress={() => openDetail("readiness")}
                  summary="The trend, each signal's weight, your matches and the research"
                  testID="health-more-readiness"
                  title="Readiness in depth"
                />
                <Row
                  icon="clock"
                  onPress={() => openDetail("readings")}
                  summary="Each imported reading, with its time and source"
                  testID="health-more-readings"
                  title="Every reading"
                />
              </Panel>
            </Section>
          ) : null}

          {dashboard?.disclaimer ? (
            <Text tone="text-2" variant="phone-meta">
              {dashboard.disclaimer}
            </Text>
          ) : null}
        </View>
      </ScrollView>
      {pastBand && chrome.ownsStatusBar ? (
        <View
          pointerEvents="none"
          style={[
            styles.statusStrip,
            { height: edges.top, backgroundColor: colors.ground },
          ]}
        >
          <StatusBar style={statusBar} />
        </View>
      ) : null}
      <SourcesSheet
        health={health}
        onClose={() => setSources(null)}
        start={sources ?? "overview"}
        visible={sources !== null}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  column: { flexDirection: "column", alignItems: "stretch" },
  answer: { flexDirection: "row", alignItems: "center" },
  inline: { flexDirection: "row", alignItems: "center" },
  pill: { alignSelf: "flex-start", minHeight: 28, justifyContent: "center" },
  benefitMark: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroWide: { maxWidth: "72%" },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardBody: { flexDirection: "row", alignItems: "flex-end", gap: 12 },
  values: { flexDirection: "row", flexWrap: "wrap", rowGap: 4 },
  value: { gap: 0 },
  cardsWide: { flexDirection: "row", alignItems: "stretch" },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  rows: { padding: 4, gap: 0 },
  bare: { padding: 0 },
  statusStrip: { position: "absolute", top: 0, left: 0, right: 0 },
});
