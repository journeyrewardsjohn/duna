"use client";

import type { MatchScoringState } from "@duna/api";
import { Button, Icon, SectionHeadline } from "@duna/ui/tideline";
import { useEffect, useState } from "react";
import { refreshLiveMatchAction } from "@/app/(next)/(site)/live/[matchId]/actions";
import { ScoreBoard } from "./score-board";

/** The sets worth drawing: those played so far and the one in play. */
function playedSets(match: MatchScoringState) {
  return match.score.sets
    .filter((set, index) => index <= match.score.setIndex || set.a + set.b > 0)
    .map((set) => [set.a, set.b] as const);
}

/**
 * A match outside an event, live (`/live/[matchId]`): the teams as the
 * page's headline and the scoreboard on Night court, rendered whole on the
 * server. While play is on it asks the server again every two seconds and
 * applies the new score in place (the digits roll); when a refresh fails
 * the last score stays and the line says it is reconnecting.
 */
export function LiveScore({
  initialMatch,
}: {
  readonly initialMatch: MatchScoringState;
}) {
  const [match, setMatch] = useState(initialMatch);
  const [stale, setStale] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCanShare(typeof navigator.share === "function");
  }, []);
  useEffect(() => {
    if (match.status !== "live") return;
    const timer = window.setInterval(() => {
      void refreshLiveMatchAction(match.matchId).then((response) => {
        if (response.ok) {
          setMatch(response.match);
          setStale(false);
        } else {
          setStale(true);
        }
      });
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [match.matchId, match.status]);
  const live = match.status === "live";
  const title = `${match.teamA.name} vs ${match.teamB.name}`;
  return (
    <>
      <section aria-labelledby="live-title" className="site-wrap pub-mhero">
        <div className="pub-hero__copy td-rise">
          <p className="pub-byline">
            <Icon name="court" size="nav" />
            <span>
              {live ? "Live match" : "Match"}, {match.venueName}
            </span>
          </p>
          <SectionHeadline id="live-title" level={1}>
            {title}
          </SectionHeadline>
          <p className="site-lead">
            {live
              ? "The score updates by itself as points are called."
              : "Play has finished on this match."}{" "}
            A Sand Rating moves only after both sides confirm the result.
          </p>
          {canShare ? (
            <div className="site-actions">
              <Button
                icon={<Icon name="send" size="control" />}
                onClick={() => {
                  void navigator
                    .share({ title, url: window.location.href })
                    .catch(() => undefined);
                }}
                variant="secondary"
              >
                Share
              </Button>
            </div>
          ) : null}
        </div>
        <div className="td-rise">
          <ScoreBoard
            bestOf={match.format.maximumSets}
            context={
              live ? (
                <span className="td-num">Set {match.score.setIndex + 1}</span>
              ) : (
                match.venueName
              )
            }
            lines={[
              live
                ? `${match.score.serving === "A" ? match.teamA.name : match.teamB.name} serving.`
                : undefined,
              live
                ? stale
                  ? "Reconnecting. Showing the last score received."
                  : "Up to date with the scorer."
                : undefined,
            ]}
            serving={
              live ? (match.score.serving === "A" ? "home" : "away") : null
            }
            sets={playedSets(match)}
            status={match.status}
            teams={[match.teamA.name, match.teamB.name]}
            {...(match.score.winner
              ? { winner: match.score.winner === "A" ? "home" : "away" }
              : {})}
          />
        </div>
      </section>
      <section
        aria-label="Players"
        className="site-wrap pub-sec pub-sec--tight"
      >
        <div className="pub-two">
          {[match.teamA, match.teamB].map((team) => (
            <div className="pub-team" key={team.id}>
              <h2 className="site-h4">{team.name}</h2>
              <ul className="pub-rows">
                {team.people.map((person) => (
                  <li className="pub-row" key={person.id}>
                    <span className="pub-row__main">
                      <b>{person.displayName}</b>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
