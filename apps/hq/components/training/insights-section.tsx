import type { TrainingWorkspace } from "@duna/api/training-contracts";
import { BarChart, Chip } from "@duna/ui/tideline";
import { weeklyLoadSeries } from "./program-model";

type Insights = TrainingWorkspace["insights"];

const focusWords = (focus: string) =>
  focus.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/**
 * Training insights, from the same read the old Insights tab used
 * (`operator.trainingWorkspace`): the headline figures, where the minutes
 * went and planned against delivered load by week. Across the whole club;
 * load is an estimate. Empty when nothing has been planned or recorded.
 */
export function InsightsSection({ insights }: { readonly insights: Insights }) {
  const empty =
    insights.headline.length === 0 &&
    insights.focusDistribution.length === 0 &&
    insights.weeklyLoad.length === 0;
  if (empty) {
    return (
      <p className="tr-quiet">
        No practices have been planned or recorded yet, so there is nothing to
        show.
      </p>
    );
  }
  return (
    <div className="tr-stack">
      {insights.headline.length > 0 ? (
        <dl aria-label="Headline figures" className="tr-figures">
          {insights.headline.slice(0, 4).map((metric) => (
            <div className="tr-figure" key={metric.id}>
              <dt>{metric.label}</dt>
              <dd>{metric.value}</dd>
              <span className="tr-quiet">{metric.detail}</span>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="tr-quiet">
        {`${insights.totalMinutes} minutes planned`}
        {insights.athleteResponseRate !== undefined
          ? ` · ${Math.round(insights.athleteResponseRate)}% of athletes responded`
          : ""}
      </p>
      {insights.focusDistribution.length > 0 ? (
        <div className="tr-stack">
          <h3 className="tr-h3">Where the minutes went (last 28 days)</h3>
          <ul aria-label="Minutes by focus" className="tr-chips">
            {insights.focusDistribution.map((row) => (
              <li key={row.focusArea}>
                <Chip kind="metric">{`${focusWords(row.focusArea)} ${Math.round(row.percent)}%`}</Chip>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {insights.weeklyLoad.length > 0 ? (
        <div className="tr-stack">
          <h3 className="tr-h3">
            Planned and delivered load by week (estimates)
          </h3>
          <BarChart
            categoryHeader="Week"
            label="Planned and delivered load by week"
            max={100}
            series={weeklyLoadSeries(insights.weeklyLoad)}
          />
          <p className="tr-quiet">
            Delivered load comes from after-practice records; a week without one
            has no delivered bar. Tournament weeks are marked in the numbers.
          </p>
        </div>
      ) : null}
    </div>
  );
}
