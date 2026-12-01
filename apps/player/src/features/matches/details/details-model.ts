/**
 * The words of the "Film and notes" sheet (M-TOUR). Pure, so the sheet and
 * its tests agree on every line: the date, the teams, the recorded weather,
 * a film's kind and length, a note's kind, a share's state.
 */
import type { MatchSummary } from "@duna/core";

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** "June 14, 2026". */
export function matchDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** "Jun 14": the day a note or a comment was written. */
export function shortDate(value: string | Date): string {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export function teamName(team: MatchSummary["teamA"]): string {
  return team.map((player) => player.displayName).join(" / ");
}

/** The weather recorded with the match, or undefined when none was. */
export function weatherLine(
  match: Pick<MatchSummary, "weather">,
): string | undefined {
  if (!match.weather) return undefined;
  return [
    match.weather.temperatureC === undefined
      ? undefined
      : `${Math.round((match.weather.temperatureC * 9) / 5 + 32)}°F`,
    match.weather.condition,
    match.weather.windSpeedKph === undefined
      ? undefined
      : `${Math.round(match.weather.windSpeedKph * 0.621371)} mph wind`,
    match.weather.uvIndex === undefined
      ? undefined
      : `UV ${Math.round(match.weather.uvIndex)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The match's state in a word, as the sheet's header chip says it. */
export function verificationWord(
  status: MatchSummary["status"],
): "Pending" | "Verified" {
  return status === "pending-verification" ? "Pending" : "Verified";
}

/** One sentence for the scoreboard, for VoiceOver. */
export function scoreSentence(
  match: Pick<MatchSummary, "teamA" | "teamB" | "score">,
): string {
  const sets = match.score.map(([a, b]) => `${a} to ${b}`).join(", ");
  return `${teamName(match.teamA)} versus ${teamName(match.teamB)}${sets ? `. ${sets}` : ""}`;
}

/** "Match recording · 42 min". */
export function filmMeta(video: {
  readonly source: string;
  readonly durationSeconds?: number | null;
}): string {
  return `${video.source === "live" ? "Livestream" : "Match recording"}${
    video.durationSeconds
      ? ` · ${Math.max(1, Math.round(video.durationSeconds / 60))} min`
      : ""
  }`;
}

export function noteKind(source: string): "Voice note" | "Match note" {
  return source === "voice" ? "Voice note" : "Match note";
}

/** The voice button's words while idle, recording and transcribing. */
export function voiceLabel(state: {
  readonly transcribing: boolean;
  readonly recording: boolean;
  readonly durationMillis: number;
}): string {
  if (state.transcribing) return "Transcribing…";
  if (state.recording)
    return `Finish recording, ${Math.max(1, Math.round(state.durationMillis / 1000))}s`;
  return "Record a voice note";
}

/** Who a share is with and what it allows. */
export function shareWords(share: {
  readonly claimedBy?: { readonly displayName: string } | null;
}): { readonly name: string; readonly meta: string } {
  return share.claimedBy
    ? {
        name: share.claimedBy.displayName,
        meta: "Can view this match journal",
      }
    : {
        name: "Invite waiting to be accepted",
        meta: "One verified member · expires in 30 days",
      };
}
