/**
 * What a result changes, in words, from `recordMatchResultPreview`: the
 * matches after it whose teams are set, changed or cleared, and what stops
 * a correction. Pure.
 */
import { clock, sideName } from "./desk-model";
import type { ResultPreview } from "./types";

export interface PreviewWords {
  readonly headline: string;
  readonly advances: readonly string[];
  readonly blocked: readonly string[];
  readonly notes: readonly string[];
}

export function previewWords(
  preview: ResultPreview,
  timezone: string,
): PreviewWords {
  const where = (match: ResultPreview["match"]) =>
    [
      match.court?.name,
      match.scheduledAt ? clock(match.scheduledAt, timezone) : undefined,
    ]
      .filter(Boolean)
      .join(", ");
  const advances = preview.downstream.map((entry) => {
    const place = where(entry.match);
    const teams = [entry.after.teamA?.name, entry.after.teamB?.name].filter(
      Boolean,
    );
    const label = entry.match.label;
    if (entry.change === "teams-cleared")
      return `${label} goes back to waiting: ${sideName(entry.match.sideA)} v ${sideName(entry.match.sideB)}.`;
    const lead =
      entry.change === "teams-changed"
        ? `${label} changes to`
        : `${label} gets`;
    return `${lead} ${teams.join(" and ")}${place ? ` (${place})` : ""}.`;
  });
  const blocked = preview.blocked.map(
    (entry) =>
      `${entry.match.label} has already ${
        entry.reason === "started" ? "started" : "been played"
      } with the teams from the earlier result.`,
  );
  const notes = [
    ...(preview.replaces
      ? ["This replaces the result that stands today. Both are kept."]
      : []),
    ...(preview.ratingAlreadyApplied
      ? ["Sand Rating already moved on the earlier result. It is not reversed."]
      : []),
    ...(advances.length === 0 && blocked.length === 0
      ? ["No later match changes."]
      : []),
  ];
  return {
    headline: `${preview.winner.name} win ${preview.match.label}.`,
    advances,
    blocked,
    notes,
  };
}
