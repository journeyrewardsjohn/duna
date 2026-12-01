/**
 * Health on the web (`/app/health`): "How ready am I today?", the three
 * things that moved the number, the check-in, who can see this, then the
 * depth (each signal's weight, trends, last night, load, matches, method
 * and research) and the source. Server-rendered from one read
 * (`player.healthDashboard`).
 *
 * Private: values are drawn as visible text for the person only. Charts are
 * `aria-hidden` with a sentence beneath; no value is in an `aria-label`, a
 * URL or a log.
 */
import type { HealthDashboard } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Glass,
  Surface,
  type TidelineTone,
} from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { OfflineNotice } from "@/components/player/states";
import {
  HealthCheckIn,
  type CheckInOutcome,
  type SavedCheckIn,
} from "./health-check-in";
import {
  CATEGORY_COPY,
  CATEGORY_ORDER,
  chartGeometry,
  chartSummary,
  dayIn,
  detailSeries,
  grantLine,
  healthStage,
  hoursText,
  listWords,
  PERIODS,
  periodView,
  READINESS_WORDS,
  readinessSentence,
  signalCards,
  syncPill,
  todaysCheckIn,
  weekDay,
  type HealthStage,
  type Period,
  type ReadinessFactor,
  type Series,
  type SignalCard,
} from "./health-model";

type Dashboard = HealthDashboard;

const FACTOR_WORDS: Readonly<
  Record<ReadinessFactor["status"], readonly [TidelineTone | "neutral", string]>
> = {
  supporting: ["positive", "Helping"],
  typical: ["neutral", "Your usual"],
  watch: ["warning", "Holding you back"],
  insufficient: ["neutral", "Not enough data"],
};

const SIGNAL_ICON = {
  sleep: "first-light",
  recovery: "heart-rate",
  load: "timer",
} as const;

const AGAINST_WORDS = {
  above: "Above your usual",
  below: "Below your usual",
  within: "In your usual range",
  unknown: "Nothing to compare with yet",
} as const;

const BOX = { width: 320, height: 120, inset: 10 } as const;
const SPARK = { width: 120, height: 36, inset: 4 } as const;

function Section({
  id,
  title,
  line,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly line?: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="hl-section" id={id}>
      <div className="hl-stack">
        <h2 className="hl-h2" id={`${id}-title`}>
          {title}
        </h2>
        {line ? <p className="td-meta hl-quiet">{line}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** The small line of a signal's last seven values. Decoration: hidden. */
function Spark({ values }: { readonly values: readonly number[] }) {
  if (values.length < 2) return null;
  const { path } = chartGeometry(
    { points: values.map((value, index) => ({ date: String(index), value })) },
    {},
    SPARK,
  );
  return (
    <svg
      aria-hidden="true"
      className="hl-spark"
      viewBox={`0 0 ${SPARK.width} ${SPARK.height}`}
    >
      <path className="hl-spark__line" d={path} />
    </svg>
  );
}

function Signal({ card }: { readonly card: SignalCard }) {
  return (
    <Card className="hl-signal">
      <div className="hl-signal__head">
        <span aria-hidden="true" className="hl-signal__glyph">
          <Icon name={SIGNAL_ICON[card.key]} size="control" />
        </span>
        <h3 className="hl-h3">{card.title}</h3>
        <Spark values={card.spark} />
      </div>
      <div className="hl-signal__values">
        {card.values.map((value) => (
          <p className="hl-signal__value" key={value.caption}>
            <span className="td-num hl-figure">{value.text}</span>
            <span className="td-meta">{value.caption}</span>
          </p>
        ))}
      </div>
      <p className="hl-signal__trend">
        <span className="hl-signal__against">
          {AGAINST_WORDS[card.trend.against]}
        </span>
        <span className="td-meta">{card.trend.text}</span>
      </p>
      <p className="hl-body">{card.reading}</p>
    </Card>
  );
}

/** The ring is a drawing of the number beside it: hidden from readers. */
function Ring({
  score,
  dim,
}: {
  readonly score: number | undefined;
  readonly dim: boolean;
}) {
  const fraction = Math.max(0, Math.min(1, (score ?? 0) / 10));
  return (
    <div className={dim ? "hl-ring hl-ring--dim" : "hl-ring"}>
      <svg aria-hidden="true" className="hl-ring__svg" viewBox="0 0 120 120">
        <circle className="hl-ring__track" cx="60" cy="60" r="52" />
        {score === undefined ? null : (
          <circle
            className="hl-ring__arc"
            cx="60"
            cy="60"
            pathLength={100}
            r="52"
            strokeDasharray={`${Math.round(fraction * 1000) / 10} 100`}
            transform="rotate(-90 60 60)"
          />
        )}
      </svg>
      <p className="hl-ring__text">
        <span className="td-num hl-ring__value">
          {score === undefined ? "No number yet" : score.toFixed(1)}
        </span>
        {score === undefined ? null : (
          <span className="hl-ring__unit">out of 10</span>
        )}
      </p>
    </div>
  );
}

function Hero({
  dashboard,
  stage,
}: {
  readonly dashboard: Dashboard;
  readonly stage: HealthStage;
}) {
  const readiness = dashboard.intelligence.readiness;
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
    plan: null,
  });
  const stale = stage === "no-data-today";
  const days = readiness.dataDays;
  let body: ReactNode;
  if (stage === "ready" || stale) {
    const words = stale
      ? `Nothing from today yet. ${weekDay(readiness.date)}: ${sentence.cause.charAt(0).toLowerCase()}${sentence.cause.slice(1)}`
      : sentence.text;
    body = (
      <>
        <div className="hl-answer">
          <Ring dim={stale} score={readiness.score} />
          <div className="hl-stack">
            <p className="hl-hero__word">{READINESS_WORDS[readiness.label]}</p>
            {stale ? (
              <Chip kind="status" tone="warning">
                {`From ${weekDay(readiness.date)}`}
              </Chip>
            ) : null}
            <a className="hl-hero__more" href="#hl-depth">
              What is behind it
              <Icon name="chevron-right" size="chip" />
            </a>
          </div>
        </div>
        <Glass className="hl-hero__sentence">
          <p>{words}</p>
        </Glass>
        {stale ? (
          <p className="hl-hero__muted">
            Your watch passes readings to your iPhone when it is nearby and
            unlocked. Wear it for a while, then sync from Duna on your iPhone.
          </p>
        ) : null}
      </>
    );
  } else if (stage === "learning") {
    body = (
      <>
        <p className="hl-hero__lead">
          Duna is still learning your usual range.
        </p>
        <p className="hl-hero__muted">
          <span className="td-num">{days}</span>
          {` ${days === 1 ? "day" : "days"} of readings so far. The number compares you with your own history, so it needs a little more of it. Your readings below are already yours to read, and a check-in counts from today.`}
        </p>
      </>
    );
  } else if (stage === "permission-declined") {
    body = (
      <>
        <p className="hl-hero__lead">Duna cannot see any Health data yet.</p>
        <p className="hl-hero__muted">
          Apple Health is connected, but nothing has come through. Either access
          is off for what you chose, or those categories are empty. Apple never
          tells Duna which.
        </p>
        <p className="hl-hero__text">
          To turn it on: open Settings, then Health, then Data Access &amp;
          Devices, then Duna, and switch on what you want read. Or in the Health
          app: your picture, Apps, Duna.
        </p>
      </>
    );
  } else {
    body = (
      <>
        <p className="hl-hero__lead">
          Connect Apple Health and Duna answers this each morning, from your own
          sleep, heart and training.
        </p>
        <ul className="hl-benefits">
          <li>
            <Icon name="rating" size="control" />
            <span>
              A readiness number against your own usual, with one plain sentence
            </span>
          </li>
          <li>
            <Icon name="first-light" size="control" />
            <span>Sleep, recovery and load, each explained in a line</span>
          </li>
          <li>
            <Icon name="film" size="control" />
            <span>Your heart rate on your Duna film, if you want it</span>
          </li>
        </ul>
        <p className="hl-hero__text">
          Apple Health is not on this device. Open Duna on your iPhone to
          connect it.
        </p>
        <p className="hl-hero__muted">
          Duna only reads, never writes. You choose each category, and Apple
          shows its own permission sheet. No wearable? The check-in below works
          without one.
        </p>
        <div>
          <Button href="#check-in" variant="light">
            Check in now
          </Button>
        </div>
      </>
    );
  }
  return (
    <Surface className="hl-hero" variant="night-court">
      {body}
      <p className="hl-hero__fine">
        Training guidance from your own readings. Not medical advice.
      </p>
    </Surface>
  );
}

function TrendChart({
  series,
  days,
  today,
}: {
  readonly series: Series;
  readonly days: Period;
  readonly today: string;
}) {
  const view = periodView(series, days, today);
  const geometry = chartGeometry(
    view,
    { low: series.typicalLow, high: series.typicalHigh },
    BOX,
  );
  const dense = view.points.length > 31;
  return (
    <Card className="hl-chart" variant="flat">
      <div className="hl-stack">
        <h4 className="hl-h3">{series.title}</h4>
        <p className="td-meta hl-quiet">{series.meaning}</p>
      </div>
      {view.points.length > 1 ? (
        <>
          <svg
            aria-hidden="true"
            className="hl-chart__plot"
            viewBox={`0 0 ${BOX.width} ${BOX.height}`}
          >
            {geometry.band ? (
              <rect
                className="hl-chart__band"
                height={geometry.band.height}
                rx="4"
                width={BOX.width - BOX.inset * 2}
                x={BOX.inset}
                y={geometry.band.y}
              />
            ) : null}
            <path className="hl-chart__line" d={geometry.path} />
            {geometry.dots.map((dot, index) => {
              const point = view.points[index];
              if (point?.anomaly)
                return (
                  <rect
                    className="hl-chart__outside"
                    height="7"
                    key={point.date}
                    transform={`rotate(45 ${dot.x} ${dot.y})`}
                    width="7"
                    x={dot.x - 3.5}
                    y={dot.y - 3.5}
                  />
                );
              return dense ? null : (
                <circle
                  className="hl-chart__dot"
                  cx={dot.x}
                  cy={dot.y}
                  key={point?.date ?? index}
                  r="2.5"
                />
              );
            })}
          </svg>
          <p className="hl-chart__legend td-meta">
            {geometry.band ? (
              <span>
                <i aria-hidden="true" className="hl-key hl-key--band" /> Your
                usual range
              </span>
            ) : null}
            <span>
              <i aria-hidden="true" className="hl-key hl-key--outside" /> A day
              outside it
            </span>
          </p>
          <p className="hl-body">{chartSummary(series, view, days)}</p>
        </>
      ) : (
        <p className="td-meta hl-quiet">
          Not enough days for a chart yet. A few more days of readings and the
          chart appears.
          {view.points.length === 1
            ? ` ${chartSummary(series, view, days)}`
            : ""}
        </p>
      )}
    </Card>
  );
}

function Factors({
  factors,
}: {
  readonly factors: readonly ReadinessFactor[];
}) {
  if (factors.length === 0)
    return (
      <p className="td-meta hl-quiet">
        No number yet: Duna is still learning your usual range.
      </p>
    );
  return (
    <ul className="hl-rows">
      {factors.map((factor) => {
        const [tone, word] = FACTOR_WORDS[factor.status];
        return (
          <li className="hl-row" key={factor.id}>
            <div className="hl-row__head">
              <span className="hl-row__title">{factor.label}</span>
              <Chip kind="status" tone={tone}>
                {word}
              </Chip>
            </div>
            <p className="td-meta">
              <span className="td-num">
                {factor.score === undefined
                  ? "No score yet"
                  : `${factor.score.toFixed(1)} of 10`}
              </span>
              {" · "}
              <span className="td-num">{Math.round(factor.weight * 100)}%</span>
              {" of the number"}
            </p>
            <p className="hl-body">{factor.summary}</p>
          </li>
        );
      })}
    </ul>
  );
}

function LastNight({ dashboard }: { readonly dashboard: Dashboard }) {
  const sleep = dashboard.intelligence.sleep;
  if (!sleep)
    return (
      <Card className="hl-panel" variant="flat">
        <h3 className="hl-h3">Last night</h3>
        <p className="hl-body">Sleep detail is still forming.</p>
        <p className="td-meta hl-quiet">
          Duna will never invent Deep or REM stages when a source only provides
          time asleep.
        </p>
      </Card>
    );
  const stages = [
    ["Awake", sleep.awakeMinutes],
    ["Core", sleep.coreMinutes],
    ["Deep", sleep.deepMinutes],
    ["REM", sleep.remMinutes],
  ] as const;
  const total = stages.reduce((sum, [, minutes]) => sum + (minutes ?? 0), 0);
  let offset = 0;
  return (
    <Card className="hl-panel" variant="flat">
      <div className="hl-row__head">
        <h3 className="hl-h3">Last night</h3>
        <Chip
          kind="status"
          tone={
            sleep.label === "restorative"
              ? "positive"
              : sleep.label === "restless"
                ? "warning"
                : "neutral"
          }
        >
          {sleep.label === "limited-data"
            ? "Not enough data"
            : sleep.label.charAt(0).toUpperCase() + sleep.label.slice(1)}
        </Chip>
      </div>
      <p className="hl-figure td-num">{hoursText(sleep.durationHours)}</p>
      <p className="td-meta">asleep, as your watch estimated it</p>
      <p className="hl-body">{sleep.summary}</p>
      {total > 0 ? (
        <>
          <svg
            aria-hidden="true"
            className="hl-stages"
            preserveAspectRatio="none"
            viewBox="0 0 100 6"
          >
            {stages.map(([label, minutes], index) => {
              if (!minutes) return null;
              const width = (minutes / total) * 100;
              const x = offset;
              offset += width;
              return (
                <rect
                  className={`hl-stages__bar hl-stages__bar--${index}`}
                  height="6"
                  key={label}
                  width={Math.max(0, width - 0.6)}
                  x={x}
                  y="0"
                />
              );
            })}
          </svg>
          <dl className="hl-facts">
            {stages.map(([label, minutes], index) => (
              <div className="hl-fact" key={label}>
                <dt className="td-meta">
                  <i
                    aria-hidden="true"
                    className={`hl-key hl-key--stage hl-stages__bar--${index}`}
                  />{" "}
                  {label}
                </dt>
                <dd className="td-num">
                  {minutes ? `${Math.round(minutes)} min` : "No reading"}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
      <dl className="hl-facts">
        <div className="hl-fact">
          <dt className="td-meta">Continuity</dt>
          <dd className="td-num">
            {sleep.efficiencyPercent === undefined
              ? "No reading"
              : `${sleep.efficiencyPercent}%`}
          </dd>
        </div>
        <div className="hl-fact">
          <dt className="td-meta">Interruptions</dt>
          <dd className="td-num">{sleep.interruptions ?? "No reading"}</dd>
        </div>
        <div className="hl-fact">
          <dt className="td-meta">From your usual</dt>
          <dd className="td-num">
            {sleep.regularityMinutes === undefined
              ? "No reading"
              : `${Math.round(sleep.regularityMinutes)} min`}
          </dd>
        </div>
      </dl>
      <p className="td-meta hl-quiet">{sleep.estimateNote}</p>
    </Card>
  );
}

function Load({ dashboard }: { readonly dashboard: Dashboard }) {
  const strain = dashboard.intelligence.strain;
  const number = (value: number | undefined) =>
    value === undefined ? "No reading" : String(Math.round(value * 10) / 10);
  return (
    <Card className="hl-panel" variant="flat">
      <h3 className="hl-h3">Load</h3>
      <p className="hl-figure td-num">
        {strain.score === undefined
          ? "No score yet"
          : `${strain.score.toFixed(1)} of 10`}
      </p>
      <p className="hl-body">
        {strain.recentThreeDayAverage === undefined &&
        strain.baselineTwentyEightDayAverage === undefined
          ? "There are not enough workouts yet to measure load."
          : strain.summary}
      </p>
      <dl className="hl-facts">
        <div className="hl-fact">
          <dt className="td-meta">Last three days, daily average</dt>
          <dd className="td-num">{number(strain.recentThreeDayAverage)}</dd>
        </div>
        <div className="hl-fact">
          <dt className="td-meta">Last four weeks, daily average</dt>
          <dd className="td-num">
            {number(strain.baselineTwentyEightDayAverage)}
          </dd>
        </div>
      </dl>
      <p className="td-meta hl-quiet">
        Uses workout heart-rate zones when available, with session effort as a
        beach-volleyball-specific fallback. It is not an injury-risk score.
      </p>
    </Card>
  );
}

const RESULT_WORDS = {
  won: "Won",
  lost: "Lost",
  unknown: "No result",
} as const;

function Matches({ dashboard }: { readonly dashboard: Dashboard }) {
  const reading = (value: number | undefined, unit: string, digits = 0) =>
    value === undefined ? "No reading" : `${value.toFixed(digits)} ${unit}`;
  return (
    <div className="hl-stack">
      <h3 className="hl-h3">What surrounded your matches</h3>
      <p className="td-meta hl-quiet">
        Associations need repeated matches. Duna waits for at least five
        outcomes and never labels a correlation as cause.
      </p>
      {dashboard.matches.length ? (
        <ul className="hl-rows">
          {dashboard.matches.slice(0, 6).map((match) => (
            <li className="hl-row" key={match.matchId}>
              <div className="hl-row__head">
                <span className="hl-row__title">{match.label}</span>
                <Chip
                  kind="status"
                  tone={match.result === "won" ? "positive" : "neutral"}
                >
                  {RESULT_WORDS[match.result]}
                </Chip>
              </div>
              <p className="td-meta">
                <time dateTime={match.occurredAt}>
                  {new Date(match.occurredAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })}
                </time>
              </p>
              <dl className="hl-facts">
                <div className="hl-fact">
                  <dt className="td-meta">Sleep</dt>
                  <dd className="td-num">
                    {match.sleepHours === undefined
                      ? "No reading"
                      : hoursText(match.sleepHours)}
                  </dd>
                </div>
                <div className="hl-fact">
                  <dt className="td-meta">HRV</dt>
                  <dd className="td-num">
                    {reading(match.heartRateVariabilityMs, "ms")}
                  </dd>
                </div>
                <div className="hl-fact">
                  <dt className="td-meta">Match heart rate</dt>
                  <dd className="td-num">
                    {reading(match.averageMatchHeartRate, "bpm")}
                  </dd>
                </div>
                <div className="hl-fact">
                  <dt className="td-meta">Energy before</dt>
                  <dd className="td-num">
                    {reading(match.activeEnergyKcalBefore, "kcal")}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          actions={
            <Button href="/app/matches" variant="secondary">
              Your results
            </Button>
          }
          description="Duna will align the preceding sleep, HRV, load, and in-match heart-rate window when the timestamps overlap."
          icon="heart-rate"
          title="Connect completed matches to unlock context."
        />
      )}
      <h3 className="hl-h3">Early patterns</h3>
      {dashboard.correlations.length ? (
        <ul className="hl-rows">
          {dashboard.correlations.map((correlation) => (
            <li className="hl-row" key={correlation.metric}>
              <span className="hl-row__title">
                {correlation.metric.charAt(0).toUpperCase() +
                  correlation.metric.slice(1).replaceAll("-", " ")}
              </span>
              <p className="td-meta">
                <span className="td-num">{correlation.sampleSize}</span>
                {" matches · r "}
                <span className="td-num">
                  {correlation.coefficient.toFixed(2)}
                </span>
              </p>
              <p className="hl-body">{correlation.interpretation}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="td-meta hl-quiet">
          There is not enough repeated match data for a responsible performance
          association yet. Your readiness score does not use wins and losses as
          proof of recovery.
        </p>
      )}
    </div>
  );
}

function Method({ dashboard }: { readonly dashboard: Dashboard }) {
  const { intelligence } = dashboard;
  const readiness = intelligence.readiness;
  return (
    <div className="hl-stack">
      <h3 className="hl-h3">How it is worked out</h3>
      <p className="hl-body">
        Duna compares each signal with your own recent history, not with a
        target for everyone, then weighs them as shown above.
      </p>
      <p className="td-meta">
        <span className="td-num">{readiness.dataDays}</span>
        {` ${readiness.dataDays === 1 ? "day" : "days"} of your readings, over a `}
        <span className="td-num">{intelligence.analysisWindowDays}</span>
        {`-day window. Confidence: ${readiness.confidence}. Model ${intelligence.modelVersion}.`}
      </p>
      <p className="td-meta hl-quiet">{intelligence.sourceNote}</p>
      <ul className="hl-list td-meta">
        <li>Apple Health HRV stays correctly labeled as SDNN.</li>
        <li>
          Stage detail is shown only when a wearable actually supplies it.
        </li>
        <li>
          No fixed eight-hour sleep rule and no acute-to-chronic injury
          prediction.
        </li>
        <li>
          Recommendations appear only when a supported personal anomaly exists.
        </li>
      </ul>
      {intelligence.citations.length ? (
        <>
          <h3 className="hl-h3">The research behind it</h3>
          <p className="td-meta hl-quiet">
            Primary research and Apple documentation used to shape—not
            overstate—the model.
          </p>
          <ul className="hl-rows">
            {intelligence.citations.map((citation) => (
              <li className="hl-row" key={citation.id}>
                <a
                  className="hl-link"
                  href={citation.url}
                  rel="noreferrer"
                  target="_blank"
                >
                  {citation.title}
                  <span className="td-sr"> (opens in a new tab)</span>
                </a>
                <p className="td-meta">
                  {citation.authors} ·{" "}
                  <span className="td-num">{citation.year}</span>
                </p>
                <p className="hl-body">{citation.takeaway}</p>
                {citation.caveat ? (
                  <p className="td-meta hl-quiet">{citation.caveat}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function Sources({
  dashboard,
  updated,
}: {
  readonly dashboard: Dashboard;
  readonly updated: string;
}) {
  const connection = dashboard.connection;
  const active = connection?.status === "active";
  const reads = connection
    ? CATEGORY_ORDER.filter((category) =>
        connection.enabledCategories.includes(category),
      )
    : [];
  return (
    <Section id="hl-sources" title="Sources">
      <Card className="hl-panel">
        <div className="hl-row__head">
          <h3 className="hl-h3">Apple Health</h3>
          <Chip kind="status" tone={active ? "positive" : "neutral"}>
            {active
              ? "Connected"
              : connection?.status === "paused"
                ? "Sync paused"
                : "Not connected"}
          </Chip>
        </div>
        {connection ? (
          <>
            <p className="hl-body">
              {updated}.{" "}
              <span className="td-num">
                {(connection.importedSampleCount ?? 0).toLocaleString("en-US")}
              </span>{" "}
              encrypted records securely stored.
              {connection.earliestSampleAt
                ? ` History reaches ${new Date(connection.earliestSampleAt).toLocaleDateString("en-US", { month: "long", year: "numeric" })}.`
                : ""}
            </p>
            <p className="td-meta hl-quiet">
              Apple Watch, WHOOP, and other HealthKit writers retain source
              attribution.
            </p>
            {reads.length ? (
              <dl className="hl-reads">
                {reads.map((category) => (
                  <div className="hl-reads__row" key={category}>
                    <dt className="hl-row__title">
                      {CATEGORY_COPY[category].label}
                    </dt>
                    <dd className="td-meta">{CATEGORY_COPY[category].reads}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {connection.purgePending ? (
              <p className="hl-body">Deletion scheduled.</p>
            ) : null}
            <p className="td-meta hl-quiet">
              Connecting, syncing and choosing what Duna reads happen in Duna on
              your iPhone.
            </p>
          </>
        ) : (
          <p className="hl-body">
            Connect in the Duna iPhone app. Duna only reads, never writes, and
            you choose each category.
          </p>
        )}
      </Card>
    </Section>
  );
}

function WhoCanSee({ dashboard }: { readonly dashboard: Dashboard }) {
  const names = dashboard.grants
    .filter((grant) => grant.approvalStatus !== "pending")
    .map((grant) => grant.audience.label);
  const headline =
    names.length === 0
      ? "Only you."
      : `You, and ${listWords(names.length > 2 ? [...names.slice(0, 2), `${names.length - 2} more`] : names)}.`;
  return (
    <section aria-labelledby="hl-who-title" className="hl-section" id="hl-who">
      <Surface className="hl-who" variant="night-court">
        <div className="hl-stack">
          <h2 className="hl-who__eyebrow" id="hl-who-title">
            <Icon name="eye" size="inline" />
            Who can see this
          </h2>
          <p className="hl-who__headline">{headline}</p>
          <p className="hl-hero__muted">
            Your Health is private unless you share a part of it. Your profile
            never shows it.
          </p>
        </div>
        {dashboard.grants.length ? (
          <ul className="hl-who__list">
            {dashboard.grants.map((grant) => (
              <li key={grant.id}>
                <Glass className="hl-who__row" variant="compact">
                  <span className="hl-who__name">{grant.audience.label}</span>
                  <span className="hl-who__line">{grantLine(grant)}</span>
                </Glass>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="hl-hero__muted">
          Sharing a part, changing it and stopping it happen in Duna on your
          iPhone; each share ends by itself. This list shows who can see your
          Health now. Your iPhone’s Health settings decide what Duna may read.
          This list decides who in Duna may see it. Changing one never changes
          the other.
        </p>
        <div>
          <Button href="/app/settings" variant="light">
            Review privacy settings
          </Button>
        </div>
      </Surface>
    </section>
  );
}

export function HealthView({
  dashboard,
  now,
  days,
  idempotencyKey,
  outcome,
}: {
  readonly dashboard: Dashboard;
  readonly now: number;
  /** The period the trend charts show. */
  readonly days: Period;
  readonly idempotencyKey: string;
  readonly outcome?: CheckInOutcome;
}) {
  const connection = dashboard.connection;
  const timeZone = connection?.timezone ?? "UTC";
  const today = dayIn(now, timeZone);
  const readiness = dashboard.intelligence.readiness;
  const connected = connection?.status === "active";
  const stage = healthStage({
    loading: false,
    hasDashboard: true,
    blocked: false,
    consentPending: false,
    connected,
    importing: false,
    recordsKnown: connection?.importedSampleCount ?? 0,
    readingCount: dashboard.timeline.length + dashboard.daily.length,
    readinessScore: readiness.score,
    readinessDate: readiness.date,
    today,
  });
  const pill = syncPill({
    preview: false,
    connected,
    syncing: false,
    paused: connection?.status === "paused",
    lastSyncedAt: connection?.lastSyncedAt,
    now,
    timeZone,
  });
  const showSignals =
    stage === "ready" || stage === "no-data-today" || stage === "learning";
  const recommendation =
    stage === "ready" ? readiness.recommendation : undefined;
  const saved = todaysCheckIn(dashboard.latestCheckIn, today);
  const series = (["readiness", "sleep", "recovery", "load"] as const).flatMap(
    (key) => detailSeries(dashboard, key),
  );
  const savedCheckIn: SavedCheckIn | undefined = saved
    ? {
        perceivedRecovery: saved.perceivedRecovery,
        energy: saved.energy,
        stress: saved.stress,
        soreness: saved.soreness,
        ...(saved.practiceRpe === undefined
          ? {}
          : { practiceRpe: saved.practiceRpe }),
        ...(saved.practiceMinutes === undefined
          ? {}
          : { practiceMinutes: saved.practiceMinutes }),
        ...(saved.note ? { note: saved.note } : {}),
      }
    : undefined;
  return (
    <div className="pp hl">
      <OfflineNotice />
      <header className="pp-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">How ready am I today?</h1>
          <p className="td-lead">
            {pill.text}. Private to you: only you see this page.
          </p>
        </div>
      </header>

      <Hero dashboard={dashboard} stage={stage} />

      {showSignals ? (
        <Section
          id="hl-signals"
          line="Each against your own usual, not anyone else's."
          title="What moved it"
        >
          <div className="hl-signals">
            {signalCards(dashboard).map((card) => (
              <Signal card={card} key={card.key} />
            ))}
          </div>
        </Section>
      ) : null}

      {recommendation ? (
        <Card className="hl-try" variant="flat">
          <h2 className="hl-h3">One thing to try</h2>
          <p className="hl-body">{recommendation}</p>
        </Card>
      ) : null}

      <HealthCheckIn
        date={today}
        idempotencyKey={idempotencyKey}
        {...(outcome ? { outcome } : {})}
        {...(savedCheckIn ? { saved: savedCheckIn } : {})}
      />

      <WhoCanSee dashboard={dashboard} />

      <Section
        id="hl-depth"
        line="The trend, each signal's weight, your matches and the research"
        title="Readiness in depth"
      >
        <div className="hl-stack">
          <h3 className="hl-h3">What is behind it</h3>
          <Factors factors={readiness.factors} />
        </div>
        <div className="hl-stack" id="hl-trends">
          <div className="hl-row__head">
            <h3 className="hl-h3">Trends</h3>
            <nav aria-label="Trend period" className="hl-periods">
              {PERIODS.map((period) => (
                <AppLink
                  aria-current={period === days ? "true" : undefined}
                  className="hl-period"
                  href={`/app/health?days=${period}#hl-trends`}
                  key={period}
                >
                  <span className="td-num">{period}</span> days
                </AppLink>
              ))}
            </nav>
          </div>
          {series.length ? (
            <div className="hl-charts">
              {series.map((item) => (
                <TrendChart
                  days={days}
                  key={item.metric}
                  series={item}
                  today={today}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              actions={
                <Button href="#check-in" variant="secondary">
                  Check in
                </Button>
              }
              description="Connect Apple Health in Duna on your iPhone and this fills in. A check-in counts from today."
              icon="heart-rate"
              title="Nothing to show yet"
            />
          )}
        </div>
        <div className="hl-pair">
          <LastNight dashboard={dashboard} />
          <Load dashboard={dashboard} />
        </div>
        <Matches dashboard={dashboard} />
        <Method dashboard={dashboard} />
      </Section>

      <Sources dashboard={dashboard} updated={pill.text} />

      <p className="td-meta hl-quiet hl-disclaimer">{dashboard.disclaimer}</p>
    </div>
  );
}
