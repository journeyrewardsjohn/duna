import {
  formatChartValue,
  TrendChart,
  type ChartFormat,
  type ChartSeries,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccessDeniedState } from "@/lib/access-state";
import { PageSection } from "@/components/shell/page-header";
import { loadHealthHistory } from "@/components/people/people-data";
import {
  firstName,
  HEALTH_DISCLAIMER,
  HEALTH_TRENDS,
  healthTrend,
  recordedValues,
  shortDate,
} from "@/components/people/people-model";
import {
  PeopleBlockState,
  PersonScreen,
  personPage,
} from "@/components/people/people-screen";

export const metadata: Metadata = { title: "Health" };

function value(input: number | undefined, suffix = "", digits = 0): string {
  if (input === undefined) return "Not shared";
  const factor = 10 ** digits;
  return `${Math.round(input * factor) / factor}${suffix}`;
}

/**
 * One daily metric: the latest shared value, the average in words, and the
 * days as a chart with a tooltip per day and the numbers as a table. A day
 * the person did not share is a gap, never a zero.
 */
function HealthTrend({
  series,
  format,
}: {
  readonly series: ChartSeries;
  readonly format: ChartFormat;
}) {
  const values = recordedValues(series);
  if (values.length < 2) {
    return (
      <div className="people-trend">
        <h3 className="people-trend__label">{series.label}</h3>
        <p className="people-quiet">Not enough shared days yet</p>
      </div>
    );
  }
  const average = values.reduce((sum, entry) => sum + entry, 0) / values.length;
  return (
    <div className="people-trend">
      <h3 className="people-trend__label">{series.label}</h3>
      <p className="people-num">{formatChartValue(values.at(-1), format)}</p>
      <p className="people-trend__note">
        {`Latest day · averages ${formatChartValue(average, format)} over ${values.length} shared days`}
      </p>
      <TrendChart
        categoryHeader="Day"
        format={format}
        height={140}
        initialWidth={320}
        label={`${series.label}, day by day`}
        series={[series]}
      />
    </div>
  );
}

/**
 * A person › Health: the read-only summary the person chose to share, for
 * exactly the viewers the Health service allows for this person (its own
 * `healthAccess.canView` on the member profile); never in a list or an export, under the
 * product's standing "not medical advice" wording. For anyone else this tab
 * does not exist; reaching the address says "You need access" and nothing
 * about the person's health.
 */
export default async function PersonHealthPage({
  params,
}: {
  readonly params: Promise<{ personId: string }>;
}) {
  const { personId } = await params;
  const found = await personPage(personId);
  if (found.kind === "missing") notFound();
  if (found.kind === "state") return found.node;
  const { page } = found;
  const { record, context } = page;
  const { row } = record;
  // The one recording read (an access record), made only here where values
  // are shown; the service re-checks grant, age and guardian approval.
  const history = record.canSeeHealth
    ? await loadHealthHistory(row.id)
    : undefined;
  if (!history || history.state === "denied") {
    return (
      <PersonScreen askStarters={[]} page={page} tab="health">
        <div className="hqs-state">
          <AccessDeniedState
            area="Health"
            grantedBy="the person, who chooses in their Duna app who sees their health"
          />
        </div>
      </PersonScreen>
    );
  }
  const first = firstName(row.name);
  const now = new Date(context.now);
  // Values come only from this read; the member profile carries none.
  if (history.state !== "ok") {
    return (
      <PersonScreen askStarters={[]} page={page} tab="health">
        <PageSection id="summary" title="Shared health summary">
          <PeopleBlockState
            loaded={history}
            organization={context.organization}
            what={`${first}'s shared health summary`}
          />
          <p className="people-disclaimer">{HEALTH_DISCLAIMER}</p>
        </PageSection>
      </PersonScreen>
    );
  }
  const detail = history.data;
  const metrics = {
    readinessScore: detail.intelligence.readiness.score,
    strainScore: detail.intelligence.strain.score,
    restingHeartRate: detail.summary.restingHeartRate,
    heartRateVariabilityMs: detail.summary.heartRateVariabilityMs,
    sleepHours: detail.summary.lastSleepHours,
  };
  const figures: readonly [string, number | undefined, string, number][] = [
    ["Readiness", metrics.readinessScore, " / 10", 1],
    ["Strain", metrics.strainScore, " / 10", 1],
    ["Resting heart rate", metrics.restingHeartRate, " bpm", 0],
    ["Heart rate variability", metrics.heartRateVariabilityMs, " ms", 0],
    ["Sleep", metrics.sleepHours, " h", 1],
  ];
  const factors = detail.intelligence.readiness.factors.filter(
    (factor) => factor.score !== undefined,
  );
  const scopes = detail.access.scopes;
  return (
    <PersonScreen
      askStarters={[`How has ${first}'s training load changed this month?`]}
      page={page}
      tab="health"
    >
      <dl
        aria-label={`${first}'s shared health summary`}
        className="people-figures"
      >
        {figures.map(([label, figure, suffix, digits]) => (
          <div className="people-figure" key={label}>
            <dt>{label}</dt>
            <dd
              className={
                typeof figure === "number" ? "people-num" : "people-dd-quiet"
              }
            >
              {value(figure, suffix, digits)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="people-disclaimer">{HEALTH_DISCLAIMER}</p>
      <PageSection id="sharing" title="What is shared">
        <p className="people-body">
          {`${first} chose to share ${scopes.join(", ").replaceAll("-", " ")}. ${first} can stop sharing at any time.`}
        </p>
        {detail.intelligence.readiness.summary ? (
          <p className="people-body">{detail.intelligence.readiness.summary}</p>
        ) : null}
        {factors.length > 0 ? (
          <ul className="people-facts-list">
            {factors.map((factor) => (
              <li key={factor.id}>
                <strong>{factor.label}</strong>
                <span>{factor.summary}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </PageSection>
      <PageSection
        aside={<span className="people-quiet">Up to 14 shared days</span>}
        id="trends"
        title="The last two weeks"
      >
        <div className="people-trends">
          {HEALTH_TRENDS.map((trend) => (
            <HealthTrend
              format={trend.format}
              key={trend.metric}
              series={healthTrend(detail.daily, trend.metric, trend.label)}
            />
          ))}
        </div>
      </PageSection>
      <PageSection id="timeline" title="Latest readings">
        <>
          {detail.timeline.length > 0 ? (
            <ul className="people-timeline" aria-label="Latest readings">
              {detail.timeline.slice(0, 24).map((entry) => (
                <li key={entry.id}>
                  <span className="people-timeline__what">
                    <strong>{entry.metric.replaceAll("-", " ")}</strong>
                    <span>
                      {entry.value === undefined
                        ? (entry.categoryValue ?? "Recorded")
                        : `${Math.round(entry.value * 10) / 10}${entry.unit ? ` ${entry.unit}` : ""}`}
                    </span>
                  </span>
                  <time dateTime={entry.startedAt}>
                    {shortDate(entry.startedAt, context.timeZone, now)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="people-quiet">
              {`Nothing shared recently. New readings appear here as ${first}'s Duna app syncs.`}
            </p>
          )}
          <p className="people-disclaimer">{detail.disclaimer}</p>
        </>
      </PageSection>
    </PersonScreen>
  );
}
