/**
 * A recording's Duna Vision report, server-rendered: where the analysis
 * stands, the four counts, the ball landing map with its uncertainty, what
 * the evidence can prove, the saved moments and the coach-review cues.
 * Everything shown is what the report read returned; a count is never
 * invented and a cell always carries its number as well as its tone.
 */
import type { VideoAnalysisReport } from "@duna/api";
import { formatSessionTimeUs } from "@duna/core";
import { Button, Card, Chip, Icon, Notice } from "@duna/ui/tideline";
import { VideoRefresh } from "./video-client";
import { heatLevel, isAnalysing, runLabel, runTone } from "./video-model";

function Evidence({
  met,
  children,
}: {
  readonly met: boolean;
  readonly children: string;
}) {
  return (
    <li className="vd-evidence__row">
      <Icon name={met ? "check" : "info"} size="inline" />
      <span>{children}</span>
    </li>
  );
}

export function VideoReport({
  report,
}: {
  readonly report: VideoAnalysisReport;
}) {
  const maximum = Math.max(
    1,
    ...report.heatmap.cells.map((cell) => cell.count),
  );
  const run = report.run;
  const metrics = [
    ["Scored rallies", report.score.scoredRallies],
    ["Visible landings", report.heatmap.observedCount],
    ["Saved moments", report.highlights.length],
    ["Review cues", report.reviewQueue.length],
  ] as const;

  return (
    <section aria-labelledby="vd-report" className="vd-report">
      <header className="pp-section__head">
        <div className="vd-section__text">
          <p className="pp-eyebrow">Duna Vision</p>
          <h2 className="pp-h2" id="vd-report">
            Analysis report
          </h2>
          <p className="td-meta">
            Court positions stay tied to calibrated video evidence. A human
            correction always outranks a model estimate.
          </p>
        </div>
        <Chip kind="status" tone={runTone(run)}>
          {runLabel(run)}
        </Chip>
      </header>

      {isAnalysing(run) ? (
        <Notice title="The analysis is still running" tone="info">
          What is already here stays readable, and new results appear as they
          are ready.
          <VideoRefresh label="This page checks every 20 seconds." />
        </Notice>
      ) : null}
      {run?.status === "failed" ? (
        <Notice
          action={
            <Button href="/app/messages" size="sm" variant="secondary">
              Ask Duna Support
            </Button>
          }
          title="The analysis didn’t finish"
          tone="danger"
        >
          The recording and anything saved from the Watch are still here. Send
          Duna Support this reference.
          <span className="vd-reference">
            Reference: {run.failureCode ? `${run.failureCode} · ` : ""}
            {run.id}
          </span>
        </Notice>
      ) : null}

      <dl className="vd-metrics">
        {metrics.map(([label, value]) => (
          <div className="vd-metric" key={label}>
            <dt>{label}</dt>
            <dd className="td-num">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="vd-report__grid">
        <Card className="vd-panel">
          <div className="vd-panel__head">
            <Icon name="court" />
            <div>
              <h3 className="pp-h3">Ball landing map</h3>
              <p className="td-meta">Placement, with the uncertainty intact.</p>
            </div>
          </div>
          <div
            aria-label={report.heatmap.summary}
            className="vd-court"
            role="img"
          >
            <span aria-hidden="true" className="vd-court__net" />
            {report.heatmap.cells.map((cell) => (
              <span
                className="vd-court__cell"
                data-heat={heatLevel(cell.count, maximum)}
                key={`${cell.column}-${cell.row}`}
                style={{
                  left: `${(cell.column / report.heatmap.columns) * 100}%`,
                  top: `${(cell.row / report.heatmap.rows) * 100}%`,
                  width: `${100 / report.heatmap.columns}%`,
                  height: `${100 / report.heatmap.rows}%`,
                }}
              >
                <b className="td-num">{cell.count}</b>
                <small>{cell.confidence}</small>
              </span>
            ))}
            <span className="vd-court__label vd-court__label--far">
              Opponent court
            </span>
            <span className="vd-court__label vd-court__label--near">
              Your court
            </span>
          </div>
          <p className="vd-panel__text">{report.heatmap.summary}</p>
          <p className="td-meta td-num">
            {report.court.widthMeters}m × {report.court.lengthMeters}m ·{" "}
            {report.court.calibrationSource} calibration
            {report.court.calibrationQualityScore !== undefined
              ? ` · ${report.court.calibrationQualityScore}/100 quality`
              : ""}
          </p>
        </Card>

        <Card className="vd-panel">
          <div className="vd-panel__head">
            <Icon name="verified" />
            <div>
              <h3 className="pp-h3">Evidence integrity</h3>
              <p className="td-meta">What this report can actually prove.</p>
            </div>
          </div>
          <ul className="vd-evidence">
            <Evidence met={report.evidence.sourceVideoAvailable}>
              {report.evidence.sourceVideoAvailable
                ? "Source video is connected."
                : "Source video is not yet connected."}
            </Evidence>
            <Evidence met={report.evidence.scoreTimelineAvailable}>
              {report.evidence.scoreTimelineAvailable
                ? "Watch and capture timeline is connected."
                : "No live scoring timeline is attached."}
            </Evidence>
            <Evidence met={report.evidence.trainingEligible}>
              {report.evidence.trainingEligible
                ? "Separate learning consent is recorded."
                : "This video is not eligible for model learning."}
            </Evidence>
          </ul>
          <p className="vd-panel__text td-meta">{report.evidence.disclaimer}</p>
        </Card>
      </div>

      <div className="vd-report__grid">
        <Card className="vd-panel">
          <div className="vd-panel__head">
            <Icon name="highlight" />
            <div>
              <h3 className="pp-h3">Highlight rail</h3>
              <p className="td-meta">Moments worth seeing again.</p>
            </div>
          </div>
          {report.highlights.length > 0 ? (
            <ol className="vd-moments">
              {report.highlights.slice(0, 8).map((highlight) => (
                <li key={highlight.id}>
                  <span className="vd-moments__time td-num">
                    {formatSessionTimeUs(highlight.sessionTimeUs)}
                  </span>
                  <span className="vd-moments__text">
                    <b>{highlight.label}</b>
                    <span className="td-meta">
                      {highlight.source} · {highlight.confidence}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="td-meta">
              Save a moment from Apple Watch or Duna Player to make a
              source-linked highlight rail.
            </p>
          )}
        </Card>

        <Card className="vd-panel">
          <div className="vd-panel__head">
            <Icon name="coach" />
            <div>
              <h3 className="pp-h3">Coach review</h3>
              <p className="td-meta">Keep the one question that matters.</p>
            </div>
          </div>
          {report.reviewQueue.length > 0 ? (
            <ol className="vd-moments">
              {report.reviewQueue.slice(0, 8).map((cue) => (
                <li key={cue.id}>
                  <span className="vd-moments__time td-num">
                    {formatSessionTimeUs(cue.sessionTimeUs)}
                  </span>
                  <span className="vd-moments__text">
                    <b>{cue.label}</b>
                    <span className="td-meta">{cue.source} cue</span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="td-meta">
              Flag a rally from the Watch to keep a focused coach-review queue
              beside the source video.
            </p>
          )}
        </Card>
      </div>
    </section>
  );
}
