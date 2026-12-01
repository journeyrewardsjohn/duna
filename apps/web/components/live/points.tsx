"use client";

import { Icon } from "@duna/ui/icons";
import { NumberRoll } from "@duna/ui/tideline";
import { useEffect, useRef, useState } from "react";
import type { LiveMatchCard } from "@duna/api";
import { setTrail, sideName, trailWords } from "./live-model";
import type { LiveMatchWatch } from "./live-types";
import { fetchPoll } from "./poller";

/** What a trail needs: the last points won and the set in play. */
export interface TrailData {
  readonly points: readonly { readonly winner: "A" | "B" }[];
  readonly set?: { readonly a: number; readonly b: number };
}

export const trailOf = (watch: LiveMatchWatch): TrailData => ({
  points: watch.points,
  set: watch.score.sets[watch.score.setIndex] ?? watch.score.sets.at(-1),
});

/**
 * The run of play of the set in progress: one mark a point, team A on the
 * upper line and team B on the lower, oldest first. Read aloud as one
 * sentence; the marks themselves are a picture.
 */
export function PointTrail({
  data,
  names,
  className,
}: {
  readonly data: TrailData | undefined;
  readonly names: readonly [string, string];
  readonly className?: string;
}) {
  const trail = setTrail(data?.points ?? [], data?.set);
  if (!data?.set || trail.length === 0) return null;
  const played = data.set.a + data.set.b;
  return (
    <div
      className={["live-trail", className].filter(Boolean).join(" ")}
      data-points={trail.length}
    >
      <p className="td-sr">{trailWords(trail, played, names)}</p>
      <ol aria-hidden="true" className="live-trail__marks">
        {trail.map((winner, index) => (
          <li
            className="live-trail__mark"
            data-last={index === trail.length - 1 ? "" : undefined}
            data-side={winner}
            key={`${played - trail.length + index}`}
          />
        ))}
      </ol>
    </div>
  );
}

/**
 * The point trail of one match, kept current without a timer of its own:
 * it asks again only when the event's snapshot says the match's point log
 * moved (`entries`), so a quiet match costs nothing more than the event poll.
 */
export function useMatchTrail(
  matchId: string | undefined,
  entries: number | undefined,
  initial: { readonly matchId: string; readonly trail: TrailData } | undefined,
): TrailData | undefined {
  const [held, setHeld] = useState(initial);
  const version = useRef("");
  const first = useRef(entries);
  useEffect(() => {
    if (!matchId || entries === undefined) return;
    // The server already rendered this state of the log.
    if (first.current === entries && initial?.matchId === matchId) return;
    first.current = undefined;
    const controller = new AbortController();
    fetchPoll<LiveMatchWatch>(
      `/api/live/match/${matchId}?version=${encodeURIComponent(version.current)}`,
      controller.signal,
    )
      .then((answer) => {
        version.current = answer.version;
        if (answer.changed) setHeld({ matchId, trail: trailOf(answer.data) });
      })
      // The score itself comes from the snapshot; the trail keeps what it has.
      .catch(() => undefined);
    return () => controller.abort();
    // `initial` is the server render: it never changes for a mounted panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, entries]);
  return held && held.matchId === matchId ? held.trail : undefined;
}

/**
 * One team's line of a scoreboard: who serves (said in words), the name,
 * the sets played and the points of the set in play, which roll.
 */
export function BoardLine({
  match,
  index,
  size = "md",
}: {
  readonly match: LiveMatchCard;
  readonly index: 0 | 1;
  readonly size?: "md" | "lg";
}) {
  const side = index === 0 ? match.sideA : match.sideB;
  const sets = match.score?.sets ?? [];
  const inPlay = match.state === "live" || match.state === "stopped";
  const serving =
    match.state === "live" &&
    match.points?.serving === (index === 0 ? "A" : "B");
  const winner =
    !inPlay &&
    side.team !== undefined &&
    match.score?.winnerTeamId === side.team.id;
  return (
    <span className="live-board__team" data-size={size}>
      <span className="live-board__name">
        <span
          aria-hidden="true"
          className="live-board__serve"
          data-on={serving ? "" : undefined}
        />
        {sideName(side)}
        {serving ? <span className="td-sr"> (serving)</span> : null}
        {winner ? (
          <>
            <Icon className="live-board__won" name="check" size="inline" />
            <span className="td-sr"> (won)</span>
          </>
        ) : null}
      </span>
      <span className="live-board__sets">
        {sets.map((set, setIndex) =>
          inPlay && setIndex === sets.length - 1 ? (
            <NumberRoll
              announce
              className="live-board__point"
              key={setIndex}
              label={`${sideName(side)}, set ${setIndex + 1}`}
              value={set[index]}
            />
          ) : (
            <span
              className="live-board__past td-num"
              data-won={set[index] > set[index === 0 ? 1 : 0] ? "" : undefined}
              key={setIndex}
            >
              <span className="td-sr">Set {setIndex + 1}: </span>
              {set[index]}
            </span>
          ),
        )}
      </span>
    </span>
  );
}
