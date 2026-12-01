"use client";

import { Icon } from "@duna/ui/icons";
import { Glass, StatusChip, Surface, type StatusTone } from "@duna/ui/tideline";
import type { LiveMatchCard } from "@duna/api";
import { useState, type ReactNode } from "react";
import Link from "@/components/site/site-link";
import {
  activityWords,
  clock,
  matchHref,
  matchNote,
  PENDING_WORDS,
  scorekeeperLine,
  servingWords,
  sideName,
  whereWhen,
} from "./live-model";
import type { LiveMatchWatch } from "./live-types";
import { useLivePoll } from "./live-provider";
import { CorrectedMark, LiveSyncNote } from "./live-views";
import { MatchStreams } from "./match-streams";
import type { streamOptionsAction } from "./stream-actions";

type StreamOptions = Extract<
  Awaited<ReturnType<typeof streamOptionsAction>>,
  { ok: true }
>["value"];
import { BoardLine, PointTrail, trailOf } from "./points";

/** The match's state as one chip: Solar only while it is in play. */
export function matchChip(
  match: LiveMatchCard,
  timeZone: string,
): { readonly tone: StatusTone; readonly words: string } {
  switch (match.state) {
    case "live":
      return {
        tone: "live",
        words: match.court ? `Live on ${match.court.name}` : "Live now",
      };
    case "result-pending":
      return { tone: "warn", words: PENDING_WORDS };
    case "decided":
      return { tone: "ok", words: match.score?.forfeit ? "Forfeit" : "Final" };
    case "called":
    case "stopped":
    case "disputed":
      return { tone: "warn", words: matchNote(match) ?? "On court" };
    case "walkover":
    case "cancelled":
    case "not-needed":
      return { tone: "neutral", words: matchNote(match) ?? "Not played" };
    default: {
      const at = whereWhen(match, timeZone);
      return { tone: "neutral", words: at || "To be scheduled" };
    }
  }
}

/**
 * One match, point by point (`/events/[slug]/matches/[matchId]`): the score
 * by set with the points of the set in play rolling as they are called, who
 * serves, the run of play of the set, one line for who keeps the score, and
 * the corrected mark. Rendered whole on the server; polled by its own
 * version (5 s in play), applied in place.
 */
export function MatchWatch({
  slug,
  initial,
  version,
  timeZone,
  signedIn = false,
  streamOptions,
  children,
}: {
  readonly slug: string;
  readonly initial: LiveMatchWatch;
  readonly version: string;
  readonly timeZone: string;
  readonly signedIn?: boolean;
  /** STREAMS: what this signed-in person may do with the match's streams. */
  readonly streamOptions?: StreamOptions | undefined;
  /** What a signed-in person may do here ("Keep score"), from the server. */
  readonly children?: ReactNode;
}) {
  const [watch, setWatch] = useState(initial);
  const { match } = watch;
  const live = match.state === "live";
  const sync = useLivePoll<LiveMatchWatch>({
    url: `/api/live/match/${match.id}`,
    version,
    timeZone,
    intervalMs: live || match.state === "called" ? 5_000 : 30_000,
    onData: setWatch,
  });
  const chip = matchChip(match, timeZone);
  const keeper = scorekeeperLine(match.scorekeeper);
  const serving = servingWords(match);
  const activity = activityWords(match, timeZone);
  const names = [sideName(match.sideA), sideName(match.sideB)] as const;
  const played = match.score?.sets.length ?? 0;
  return (
    <div className="live-match" data-match={match.id} data-state={match.state}>
      <Surface
        aria-label="Score"
        as="section"
        className="live-match__board"
        variant="night-court"
      >
        <p className="live-match__state">
          <StatusChip tone={chip.tone}>{chip.words}</StatusChip>
          {live && matchNote(match) ? (
            <span className="live-match__set">{matchNote(match)}</span>
          ) : null}
        </p>
        <Glass className="live-match__score">
          {played > 0 ? (
            <>
              <BoardLine index={0} match={match} size="lg" />
              <BoardLine index={1} match={match} size="lg" />
            </>
          ) : (
            <>
              <span className="live-board__team" data-size="lg">
                <span className="live-board__name">{names[0]}</span>
              </span>
              <span className="live-board__team" data-size="lg">
                <span className="live-board__name">{names[1]}</span>
              </span>
            </>
          )}
          {live ? <PointTrail data={trailOf(watch)} names={names} /> : null}
        </Glass>
        <ul className="live-match__lines">
          {serving ? <li data-serving>{serving}</li> : null}
          {keeper && live ? <li data-scorekeeper>{keeper}</li> : null}
          {match.state === "result-pending" ? (
            <li data-pending>
              This score was sent by a player. It stands when the other team or
              the club confirms it.
            </li>
          ) : null}
          {match.corrected ? (
            <li data-corrected>
              <CorrectedMark match={match} timeZone={timeZone} />
            </li>
          ) : activity ? (
            <li data-activity>{activity}</li>
          ) : null}
        </ul>
        <LiveSyncNote sync={sync} what="this match" />
      </Surface>
      <MatchStreams
        initialOptions={streamOptions}
        items={watch.streams.items}
        matchId={match.id}
        matchName={`${names[0]} against ${names[1]}`}
        returnTo={`${matchHref(slug, match.id)}#watch`}
        setting={watch.streams.setting}
        signedIn={signedIn}
      />
      <dl className="live-match__facts">
        <div>
          <dt>Division</dt>
          <dd>
            {match.divisionName}, {match.label}
          </dd>
        </div>
        {match.court ? (
          <div>
            <dt>Court</dt>
            <dd>{match.court.name}</dd>
          </div>
        ) : null}
        {clock(match.startedAt ?? match.scheduledAt, timeZone) ? (
          <div>
            <dt>{match.startedAt ? "Started" : "Planned"}</dt>
            <dd className="td-num">
              {clock(match.startedAt ?? match.scheduledAt, timeZone)}
            </dd>
          </div>
        ) : null}
      </dl>
      {children}
      <p className="live-meta">
        <Link
          href={`/events/${slug}/schedule?division=${match.divisionId}#match-${match.id}`}
          prefetch={false}
        >
          <Icon name="chevron-left" size="inline" />
          {match.divisionName} schedule
        </Link>
      </p>
    </div>
  );
}
