/**
 * The words and groupings of the film library and a recording's report,
 * from what the API returns. Pure: no clock, no DOM.
 */
import type { VideoAnalysisReport, VideoSummary } from "@duna/api";

export type VideoStatus = VideoSummary["status"];
export type StatusTone =
  "neutral" | "info" | "positive" | "warning" | "danger" | "live";

/** How long a recording runs: "1h 5m", "12m", or "Recording" while unknown. */
export function durationLabel(seconds: number | undefined): string {
  if (!seconds) return "Recording";
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : `${Math.max(1, minutes)}m`;
}

export function statusLabel(status: VideoStatus): string {
  switch (status) {
    case "ready":
      return "Ready to review";
    case "processing":
      return "Building report";
    case "uploading":
      return "Uploading";
    case "live":
      return "Live now";
    case "ended":
      return "Finalizing";
    case "failed":
      return "Needs attention";
    case "draft":
      return "Draft";
    default:
      return "Unavailable";
  }
}

/** Solar (`live`) only while a stream is in progress. */
export function statusTone(status: VideoStatus): StatusTone {
  switch (status) {
    case "ready":
      return "positive";
    case "live":
      return "live";
    case "failed":
      return "danger";
    case "uploading":
    case "processing":
    case "ended":
      return "info";
    default:
      return "neutral";
  }
}

/** Still being uploaded, finalised or analysed: the page checks again. */
export function isInProgress(status: VideoStatus): boolean {
  return (
    status === "draft" ||
    status === "uploading" ||
    status === "processing" ||
    status === "ended"
  );
}

export function categoryLabel(category: VideoSummary["category"]): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

/** The match, the event or the place a recording belongs to. */
export function contextLabel(video: VideoSummary): string {
  return (
    video.match?.label ??
    video.event?.title ??
    video.venue?.name ??
    "Duna recording"
  );
}

export function libraryCounts(videos: readonly VideoSummary[]) {
  return {
    total: videos.length,
    ready: videos.filter((video) => video.status === "ready").length,
    inProgress: videos.filter((video) => isInProgress(video.status)).length,
  };
}

type Run = VideoAnalysisReport["run"];

export function runLabel(run: Run): string {
  if (!run) return "Evidence ready to analyze";
  switch (run.status) {
    case "queued":
      return "Analysis queued";
    case "processing":
      return "Analysis in progress";
    case "ready":
      return "Model evidence ready";
    case "needs-review":
      return "Coach review needed";
    case "failed":
      return "Analysis needs retry";
    default:
      return "Analysis cancelled";
  }
}

export function runTone(run: Run): StatusTone {
  if (!run) return "neutral";
  switch (run.status) {
    case "ready":
      return "positive";
    case "queued":
    case "processing":
      return "info";
    case "needs-review":
      return "warning";
    case "failed":
      return "danger";
    default:
      return "neutral";
  }
}

export function isAnalysing(run: Run): boolean {
  return run?.status === "queued" || run?.status === "processing";
}

/** How strongly a court cell is filled, against the busiest cell. */
export function heatLevel(
  count: number,
  maximum: number,
): "strong" | "medium" | "light" {
  const ratio = count / Math.max(1, maximum);
  if (ratio > 0.75) return "strong";
  if (ratio > 0.42) return "medium";
  return "light";
}
