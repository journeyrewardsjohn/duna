/**
 * Health's detail screens (M-HEALTH), pushed over Health:
 *
 * - Sleep, Recovery, Load: the signal over 7, 30 or 90 days with the
 *   player's own usual range, what the number means, and what is specific
 *   to it (last night's stages, the three-day load against four weeks).
 * - Readiness in depth: the trend, what went into today's number and how
 *   much each part weighs, the days around recent matches, the pattern Duna
 *   found (an association, never a cause), the last seven days, how it is
 *   worked out and the research behind it.
 * - Every reading: the imported readings with their time and source.
 *
 * Charts say what they show in a sentence, read without colour, and let a
 * day be tapped. Nothing here is medical advice, and no value is logged.
 */
import type { HealthDashboard } from "@duna/api";
import { StatusBar } from "expo-status-bar";
import { useContext, useState, type ReactNode } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { usePane } from "@duna/ui/native/layout";
import {
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  Rally,
  Rise,
  StatusChip,
  Surface,
  Text,
  Title,
  useHaptics,
  useTheme,
  type StatusTone,
} from "@duna/ui/native";
import { RouteChromeContext, RouteEntryContext } from "../../app/ShellContext";
import { usePaneEdges } from "../../app/ui";
import { Button } from "../messages/parts";
import {
  detailSeries,
  hoursText,
  localDay,
  metricName,
  PERIODS,
  READINESS_WORDS,
  readingValue,
  shortDay,
  signalCards,
  weekDay,
  type Period,
  type ReadinessFactor,
  type SignalKey,
} from "./health-model";
import {
  AgainstUsual,
  HealthTopRow,
  Panel,
  PeriodSwitch,
  TrendChart,
} from "./parts";
import { useHealth } from "./use-health";

export type HealthDetail = SignalKey | "readiness" | "readings";

const DETAILS: readonly HealthDetail[] = [
  "sleep",
  "recovery",
  "load",
  "readiness",
  "readings",
];

/** The detail a route entry asks for (`subject`), if it is one. */
export function healthDetail(subject: string | undefined): HealthDetail | null {
  return DETAILS.find((detail) => detail === subject) ?? null;
}

const TITLES: Readonly<Record<HealthDetail, string>> = {
  sleep: "Sleep",
  recovery: "Recovery",
  load: "Load",
  readiness: "Readiness in depth",
  readings: "Every reading",
};

const WIDE = 700;
const READINGS_PAGE = 40;

const FACTOR_WORDS: Readonly<
  Record<ReadinessFactor["status"], readonly [StatusTone, string]>
> = {
  supporting: ["ok", "Helping"],
  typical: ["neutral", "Your usual"],
  watch: ["warn", "Holding you back"],
  insufficient: ["neutral", "Not enough data"],
};

function Heading({ children }: { readonly children: string }) {
  return (
    <Text accessibilityRole="header" variant="heading-20" weight={600}>
      {children}
    </Text>
  );
}

function Fact({
  value,
  label,
}: {
  readonly value: string;
  readonly label: string;
}) {
  return (
    <View
      accessibilityLabel={`${label}: ${value}`}
      accessible
      style={styles.fact}
    >
      <Text tabular variant="heading-20" weight={600}>
        {value}
      </Text>
      <Text tone="text-2" variant="phone-meta">
        {label}
      </Text>
    </View>
  );
}

/** A labelled bar: its length is the share; the words carry the value. */
function Bar({
  label,
  value,
  share,
  strong = true,
}: {
  readonly label: string;
  readonly value: string;
  readonly share: number;
  readonly strong?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel={`${label}: ${value}`}
      accessible
      style={styles.barRow}
    >
      <View style={styles.barHead}>
        <Text variant="phone-meta" weight={600}>
          {label}
        </Text>
        <Text tabular tone="text-2" variant="phone-meta">
          {value}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: colors.line }]}>
        <Rise from="left" mode="grow">
          <View
            style={[
              styles.trackFill,
              {
                width: `${Math.max(2, Math.min(100, share * 100))}%`,
                backgroundColor: strong ? colors.text : colors["text-3"],
              },
            ]}
          />
        </Rise>
      </View>
    </View>
  );
}

function LastNight({
  sleep,
}: {
  readonly sleep: NonNullable<HealthDashboard["intelligence"]["sleep"]>;
}) {
  const { tokens } = useTheme();
  const stages = [
    ["Deep", sleep.deepMinutes, true],
    ["Core", sleep.coreMinutes, true],
    ["REM", sleep.remMinutes, true],
    ["Awake", sleep.awakeMinutes, false],
  ] as const;
  const total = stages.reduce((sum, [, minutes]) => sum + (minutes ?? 0), 0);
  return (
    <Panel testID="health-last-night">
      <View style={styles.spread}>
        <Text variant="phone-heading">Last night</Text>
        <StatusChip
          tone={
            sleep.label === "restorative"
              ? "ok"
              : sleep.label === "restless"
                ? "warn"
                : "neutral"
          }
        >
          {sleep.label === "limited-data"
            ? "Not enough data"
            : sleep.label.charAt(0).toUpperCase() + sleep.label.slice(1)}
        </StatusChip>
      </View>
      <Text variant="phone-body">{sleep.summary}</Text>
      {total > 0 ? (
        <View style={{ gap: tokens.space["2"] }}>
          {stages.map(([label, minutes, strong]) =>
            minutes === undefined ? null : (
              <Bar
                key={label}
                label={label}
                share={minutes / total}
                strong={strong}
                value={hoursText(minutes / 60)}
              />
            ),
          )}
        </View>
      ) : null}
      <View style={[styles.facts, { gap: tokens.space["3"] }]}>
        {sleep.efficiencyPercent !== undefined ? (
          <Fact
            label="of the night asleep"
            value={`${sleep.efficiencyPercent}%`}
          />
        ) : null}
        {sleep.interruptions !== undefined ? (
          <Fact
            label={sleep.interruptions === 1 ? "interruption" : "interruptions"}
            value={String(sleep.interruptions)}
          />
        ) : null}
        {sleep.regularityMinutes !== undefined ? (
          <Fact
            label="from your usual bedtime"
            value={`${Math.round(sleep.regularityMinutes)} min`}
          />
        ) : null}
      </View>
      <Text tone="text-2" variant="phone-meta">
        {sleep.estimateNote}
      </Text>
    </Panel>
  );
}

function LoadCompare({
  strain,
}: {
  readonly strain: HealthDashboard["intelligence"]["strain"];
}) {
  const { tokens } = useTheme();
  const recent = strain.recentThreeDayAverage;
  const base = strain.baselineTwentyEightDayAverage;
  const top = Math.max(recent ?? 0, base ?? 0, 1);
  return (
    <Panel testID="health-load-compare">
      <Text variant="phone-heading">Three days against four weeks</Text>
      <Text variant="phone-body">{strain.summary}</Text>
      {recent !== undefined && base !== undefined ? (
        <View style={{ gap: tokens.space["2"] }}>
          <Bar
            label="Last three days, daily average"
            share={recent / top}
            value={String(Math.round(recent))}
          />
          <Bar
            label="Last four weeks, daily average"
            share={base / top}
            strong={false}
            value={String(Math.round(base))}
          />
        </View>
      ) : null}
      <Text tone="text-2" variant="phone-meta">
        {strain.source === "limited"
          ? "There are not enough workouts yet to measure load."
          : `Measured from ${
              strain.source === "heart-rate"
                ? "workout heart rate"
                : strain.source === "workout"
                  ? "your workouts"
                  : strain.source === "session-rpe"
                    ? "the effort in your check-ins"
                    : "workout heart rate, workouts and check-ins"
            }. Load units have no meaning between people; compare them only with your own.`}
      </Text>
    </Panel>
  );
}

function Factors({
  readiness,
}: {
  readonly readiness: HealthDashboard["intelligence"]["readiness"];
}) {
  const { tokens } = useTheme();
  if (readiness.factors.length === 0) return null;
  return (
    <Panel testID="health-factors">
      <Text variant="phone-heading">What went into today's number</Text>
      <Rally>
        {readiness.factors.map((factor) => {
          const [tone, word] = FACTOR_WORDS[factor.status];
          return (
            <View
              key={factor.id}
              style={{ gap: tokens.space["2"], paddingVertical: 6 }}
            >
              <View style={styles.spread}>
                <Text style={styles.flex} variant="phone-body" weight={600}>
                  {factor.label}
                </Text>
                <StatusChip size="sm" tone={tone}>
                  {word}
                </StatusChip>
              </View>
              <Bar
                label={`${Math.round(factor.weight * 100)}% of the number`}
                share={(factor.score ?? 0) / 10}
                strong={factor.status !== "insufficient"}
                value={
                  factor.score === undefined
                    ? "No score yet"
                    : `${factor.score.toFixed(1)} of 10`
                }
              />
              <Text tone="text-2" variant="phone-meta">
                {factor.summary}
              </Text>
            </View>
          );
        })}
      </Rally>
    </Panel>
  );
}

function Matches({ dashboard }: { readonly dashboard: HealthDashboard }) {
  const { tokens } = useTheme();
  if (dashboard.matches.length === 0 && dashboard.correlations.length === 0)
    return null;
  return (
    <View style={{ gap: tokens.space["3"] }} testID="health-matches">
      <Heading>Around your matches</Heading>
      {dashboard.matches.map((match) => (
        <Panel key={match.matchId}>
          <View style={styles.spread}>
            <Text tone="text-2" variant="phone-meta" weight={600}>
              {weekDay(localDay(match.occurredAt))}
            </Text>
            <StatusChip
              size="sm"
              tone={match.result === "won" ? "ok" : "neutral"}
            >
              {match.result === "won"
                ? "Won"
                : match.result === "lost"
                  ? "Lost"
                  : "No result"}
            </StatusChip>
          </View>
          <Text variant="phone-body" weight={600}>
            {match.label}
          </Text>
          <View style={[styles.facts, { gap: tokens.space["3"] }]}>
            {match.sleepHours !== undefined ? (
              <Fact
                label="asleep the night before"
                value={hoursText(match.sleepHours)}
              />
            ) : null}
            {match.averageMatchHeartRate !== undefined ? (
              <Fact
                label="average in the match"
                value={`${Math.round(match.averageMatchHeartRate)} bpm`}
              />
            ) : null}
            {match.activeEnergyKcalBefore !== undefined ? (
              <Fact
                label="used before it"
                value={`${Math.round(match.activeEnergyKcalBefore)} kcal`}
              />
            ) : null}
          </View>
        </Panel>
      ))}
      {dashboard.correlations.map((item) => (
        <Panel key={item.metric}>
          <Text tone="text-2" variant="phone-meta" weight={600}>
            A pattern, not a cause
          </Text>
          <Text variant="phone-body">{item.interpretation}</Text>
        </Panel>
      ))}
    </View>
  );
}

function DayByDay({ daily }: { readonly daily: HealthDashboard["daily"] }) {
  const { colors, tokens } = useTheme();
  const days = daily
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 7);
  if (days.length === 0) return null;
  const cell = (value: string, label: string) => (
    <View style={styles.cell}>
      <Text tabular variant="phone-body" weight={600}>
        {value}
      </Text>
      <Text tone="text-2" variant="micro">
        {label}
      </Text>
    </View>
  );
  return (
    <Panel testID="health-days">
      <Text variant="phone-heading">The last seven days</Text>
      {days.map((day, index) => (
        <View
          accessibilityLabel={`${weekDay(day.date)}: ${day.sleepHours === undefined ? "no sleep reading" : `${hoursText(day.sleepHours)} asleep`}, ${day.restingHeartRate === undefined ? "no resting heart rate" : `resting ${Math.round(day.restingHeartRate)} bpm`}, ${day.steps === undefined ? "no steps" : `${Math.round(day.steps).toLocaleString("en-US")} steps`}`}
          accessible
          key={day.date}
          style={[
            styles.dayRow,
            {
              gap: tokens.space["2"],
              paddingVertical: tokens.space["2"],
              borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
              borderTopColor: colors.line,
            },
          ]}
        >
          <Text style={styles.dayName} variant="phone-meta" weight={600}>
            {shortDay(day.date)}
          </Text>
          {cell(
            day.sleepHours === undefined ? "None" : hoursText(day.sleepHours),
            "asleep",
          )}
          {cell(
            day.restingHeartRate === undefined
              ? "None"
              : `${Math.round(day.restingHeartRate)} bpm`,
            "resting",
          )}
          {cell(
            day.steps === undefined
              ? "None"
              : Math.round(day.steps).toLocaleString("en-US"),
            "steps",
          )}
        </View>
      ))}
    </Panel>
  );
}

function Method({ dashboard }: { readonly dashboard: HealthDashboard }) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const { intelligence } = dashboard;
  const readiness = intelligence.readiness;
  return (
    <View style={{ gap: tokens.space["3"] }} testID="health-method">
      <Heading>How it is worked out</Heading>
      <Panel>
        <Text variant="phone-body">
          Duna compares each signal with your own recent history, not with a
          target for everyone, then weighs them as shown above.
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {`${readiness.dataDays} ${readiness.dataDays === 1 ? "day" : "days"} of your readings, over a ${intelligence.analysisWindowDays}-day window. Confidence: ${readiness.confidence}. Model ${intelligence.modelVersion}.`}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {intelligence.sourceNote}
        </Text>
      </Panel>
      {intelligence.citations.length > 0 ? (
        <Panel style={styles.tight}>
          <Text style={{ padding: tokens.space["3"] }} variant="phone-heading">
            The research behind it
          </Text>
          {intelligence.citations.map((citation) => (
            <Pressable
              accessibilityHint="Opens the paper in your browser"
              accessibilityLabel={`${citation.title}. ${citation.authors}, ${citation.year}. ${citation.takeaway}`}
              accessibilityRole="link"
              key={citation.id}
              onPress={() => {
                haptics.selection();
                void Linking.openURL(citation.url);
              }}
              style={({ pressed }) => [
                styles.citation,
                {
                  gap: tokens.space["3"],
                  padding: tokens.space["3"],
                  borderTopColor: colors.line,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <View style={[styles.flex, { gap: 2 }]}>
                <Text variant="phone-body" weight={600}>
                  {citation.title}
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  {`${citation.authors}, ${citation.year}. ${citation.takeaway}`}
                </Text>
                {citation.caveat ? (
                  <Text tone="text-2" variant="phone-meta">
                    {citation.caveat}
                  </Text>
                ) : null}
              </View>
              <Icon name="chevron-right" size="inline" tone="text-3" />
            </Pressable>
          ))}
        </Panel>
      ) : null}
    </View>
  );
}

function Readings({
  timeline,
}: {
  readonly timeline: HealthDashboard["timeline"];
}) {
  const { colors, tokens } = useTheme();
  const [count, setCount] = useState(READINGS_PAGE);
  if (timeline.length === 0)
    return (
      <EmptyState
        text="Readings appear here as Apple Health passes them to Duna."
        title="No readings yet"
      />
    );
  const shown = timeline.slice(0, count);
  return (
    <View style={{ gap: tokens.space["3"] }}>
      <Panel style={styles.tight} testID="health-readings">
        {shown.map((sample, index) => {
          const when = new Intl.DateTimeFormat("en-US", {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          }).format(new Date(sample.startedAt));
          const value = readingValue(sample);
          return (
            <View
              accessibilityLabel={`${metricName(sample.metric)}, ${value}, ${when}${sample.source?.name ? `, from ${sample.source.name}` : ""}`}
              accessible
              key={sample.id}
              style={[
                styles.reading,
                {
                  gap: tokens.space["3"],
                  padding: tokens.space["3"],
                  borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: colors.line,
                },
              ]}
            >
              <View style={[styles.flex, { gap: 2 }]}>
                <Text variant="phone-body" weight={600}>
                  {metricName(sample.metric)}
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  {`${when}${sample.source?.name ? ` · ${sample.source.name}` : ""}`}
                </Text>
              </View>
              <Text tabular variant="phone-body" weight={600}>
                {value}
              </Text>
            </View>
          );
        })}
      </Panel>
      {timeline.length > count ? (
        <Button
          kind="quiet"
          label={`Show ${Math.min(READINGS_PAGE, timeline.length - count)} more`}
          onPress={() => setCount((value) => value + READINGS_PAGE)}
          testID="health-readings-more"
        />
      ) : (
        <Text tone="text-2" variant="phone-meta">
          {`The ${timeline.length} most recent readings Duna holds. Older ones stay in your charts.`}
        </Text>
      )}
    </View>
  );
}

export function HealthDetailScreen({
  detail,
}: {
  readonly detail: HealthDetail;
}) {
  const entry = useContext(RouteEntryContext);
  const chrome = useContext(RouteChromeContext);
  const edges = usePaneEdges();
  const pane = usePane();
  const { colors, statusBar, tokens } = useTheme();
  const health = useHealth((entry?.prompt ?? "").split("+")[0]);
  const [days, setDays] = useState<Period>(7);
  const [bandHeight, setBandHeight] = useState(0);
  const [pastBand, setPastBand] = useState(false);
  const dashboard = health.dashboard;
  const sideBySide = !chrome.onBack;
  const pad = tokens.space["4"];
  const wide = pane.width >= WIDE;
  const series =
    dashboard && detail !== "readings" ? detailSeries(dashboard, detail) : [];
  const card =
    dashboard && detail !== "readiness" && detail !== "readings"
      ? signalCards(dashboard).find((item) => item.key === detail)
      : undefined;
  const readiness = dashboard?.intelligence.readiness;
  const muted = { color: colors["on-sf-muted"] };
  const ink = { color: colors["on-sf"] };

  let body: ReactNode;
  if (!dashboard) {
    body = health.loadFailure ? (
      <Panel style={styles.tight}>
        <ErrorState
          compact
          onRetry={() => void health.reload()}
          reference={health.loadFailure.reference}
          text={health.loadFailure.text}
          title={health.loadFailure.title}
        />
      </Panel>
    ) : health.loading ? (
      <LoadingState count={3} label="Loading" loading skeleton="card" />
    ) : (
      <EmptyState
        action={
          chrome.onBack
            ? { label: "Back to Health", onPress: chrome.onBack }
            : undefined
        }
        text="Connect Apple Health from the Health screen and this fills in."
        title="Nothing to show yet"
      />
    );
  } else if (detail === "readings") {
    body = <Readings timeline={dashboard.timeline} />;
  } else {
    body = (
      <>
        {series.length > 0 ? (
          <PeriodSwitch onChange={setDays} options={PERIODS} value={days} />
        ) : (
          <EmptyState
            compact
            text="A few more days of readings and the chart appears."
            title="Not enough days for a chart yet"
          />
        )}
        <View
          style={[
            wide && series.length > 1 ? styles.columns : null,
            { gap: tokens.space["4"] },
          ]}
        >
          {series.map((item) => (
            <Panel
              key={item.metric}
              style={wide && series.length > 1 ? styles.flex : undefined}
            >
              <TrendChart days={days} series={item} today={health.today} />
            </Panel>
          ))}
        </View>
        {detail === "sleep" && dashboard.intelligence.sleep ? (
          <LastNight sleep={dashboard.intelligence.sleep} />
        ) : null}
        {detail === "load" ? (
          <LoadCompare strain={dashboard.intelligence.strain} />
        ) : null}
        {detail === "readiness" && readiness ? (
          <>
            <Panel>
              <Text variant="phone-heading">In more words</Text>
              <Text variant="phone-body">{readiness.summary}</Text>
              {readiness.recommendation ? (
                <>
                  <Text tone="text-2" variant="phone-meta" weight={600}>
                    One thing to try
                  </Text>
                  <Text variant="phone-body">{readiness.recommendation}</Text>
                </>
              ) : null}
            </Panel>
            <Factors readiness={readiness} />
            <Matches dashboard={dashboard} />
            <DayByDay daily={dashboard.daily} />
            <Method dashboard={dashboard} />
          </>
        ) : null}
        <Text tone="text-2" variant="phone-meta">
          {dashboard.disclaimer}
        </Text>
      </>
    );
  }

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID={`health-detail-${detail}`}
    >
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
        onScroll={(event) => {
          const past =
            bandHeight > 0 &&
            event.nativeEvent.contentOffset.y > bandHeight - edges.top - 8;
          if (past !== pastBand) setPastBand(past);
        }}
        scrollEventThrottle={16}
      >
        <View
          onLayout={(event: LayoutChangeEvent) =>
            setBandHeight(event.nativeEvent.layout.height)
          }
        >
          <Surface
            radius={sideBySide ? "panel" : "none"}
            style={{
              paddingTop: (sideBySide ? 0 : edges.top) + tokens.space["2"],
              paddingLeft: (sideBySide ? 0 : edges.left) + pad,
              paddingRight: (sideBySide ? 0 : edges.right) + pad,
              paddingBottom: tokens.space["5"],
              gap: tokens.space["3"],
              ...(sideBySide
                ? {
                    marginTop: edges.top + tokens.space["2"],
                    marginRight: edges.right + pad,
                    marginLeft: pad,
                  }
                : {}),
            }}
            variant="night-court"
          >
            <HealthTopRow />
            <Rise>
              <Title style={ink}>{TITLES[detail]}</Title>
            </Rise>
            {card ? (
              <Rise delay={80}>
                <View style={{ gap: tokens.space["2"] }}>
                  <View style={[styles.facts, { gap: tokens.space["4"] }]}>
                    {card.values.map((value) => (
                      <View
                        accessibilityLabel={`${value.caption}: ${value.text}`}
                        accessible
                        key={value.caption}
                      >
                        <Text
                          style={ink}
                          tabular
                          variant="heading-24"
                          weight={600}
                        >
                          {value.text}
                        </Text>
                        <Text style={muted} variant="phone-meta">
                          {value.caption}
                        </Text>
                      </View>
                    ))}
                  </View>
                  <AgainstUsual
                    against={card.trend.against}
                    text={card.trend.text}
                  />
                  <Text style={ink} variant="phone-body">
                    {card.reading}
                  </Text>
                </View>
              </Rise>
            ) : detail === "readiness" && readiness ? (
              <Text style={ink} variant="phone-body">
                {readiness.score === undefined
                  ? "No number yet: Duna is still learning your usual range."
                  : `${readiness.score.toFixed(1)} out of 10${readiness.date === health.today ? " today" : `, from ${weekDay(readiness.date)}`}: ${READINESS_WORDS[readiness.label]}.`}
              </Text>
            ) : detail === "readings" ? (
              <Text style={muted} variant="phone-body">
                What Apple Health has passed to Duna, newest first.
              </Text>
            ) : null}
          </Surface>
        </View>
        <View
          style={{
            paddingTop: tokens.space["5"],
            paddingLeft: (sideBySide ? 0 : edges.left) + pad,
            paddingRight: edges.right + pad,
            gap: tokens.space["5"],
          }}
        >
          {body}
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
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  spread: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  facts: { flexDirection: "row", flexWrap: "wrap" },
  fact: { minWidth: 96, gap: 2 },
  barRow: { gap: 4 },
  barHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 12,
  },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  trackFill: { height: 6, borderRadius: 3 },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  tight: { padding: 0, gap: 0, overflow: "hidden" },
  citation: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dayRow: { flexDirection: "row", alignItems: "center" },
  dayName: { width: 60 },
  cell: { flex: 1, gap: 0 },
  reading: { flexDirection: "row", alignItems: "center" },
  statusStrip: { position: "absolute", top: 0, left: 0, right: 0 },
});
