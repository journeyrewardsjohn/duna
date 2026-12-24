"use client";

import type { RecruitingFilmPlayback, RecruitingPlayerDetail } from "@duna/api";
import {
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  FilmTile,
  Skeleton,
} from "@duna/ui/tideline";
import { useRef, useState } from "react";
import { playFilmAction } from "@/app/(next)/(hq)/recruiting/actions";
import { reportFailure, unwrap } from "../people/people-result";

type Film = RecruitingPlayerDetail["films"][number];
type Playing = {
  readonly film: Film;
  readonly playback?: RecruitingFilmPlayback;
  readonly problem?: string;
};
const report = reportFailure("hq.recruiting.film_failed");
const lengthOf = (seconds: number | undefined) =>
  seconds ? `${Math.max(1, Math.round(seconds / 60))}m` : undefined;

/** The player's film: Duna recordings play here, links open their own site. */
export function FilmList({
  player,
}: {
  readonly player: RecruitingPlayerDetail;
}) {
  const [playing, setPlaying] = useState<Playing>();
  // Closing, or opening another film, makes an answer on its way too late.
  const asked = useRef(0);
  const first = player.person.displayName.split(" ")[0];
  const play = async (film: Film) => {
    const mine = ++asked.current;
    setPlaying({ film });
    try {
      const playback = unwrap(
        await playFilmAction({
          personId: player.person.personId,
          videoId: film.videoId!,
        }),
      );
      if (asked.current === mine) setPlaying({ film, playback });
    } catch (error) {
      report(error);
      if (asked.current === mine) {
        setPlaying({
          film,
          problem:
            error instanceof Error ? error.message : "This film did not open.",
        });
      }
    }
  };
  const close = () => {
    asked.current += 1;
    setPlaying(undefined);
  };
  if (!player.films.length) {
    return <p className="recruit-soft">{`${first} has not added film yet.`}</p>;
  }
  return (
    <>
      <ul className="recruit-films">
        {player.films.map((film, index) => (
          <li key={film.videoId ?? film.url ?? index}>
            {film.videoId ? (
              <button
                aria-label={`Play ${film.title}`}
                onClick={() => void play(film)}
                type="button"
              >
                <FilmTile
                  length={lengthOf(film.durationSeconds)}
                  meta="Plays here"
                  play
                  posterUrl={film.posterUrl}
                  title={film.title}
                />
              </button>
            ) : film.url ? (
              <a href={film.url} rel="noreferrer" target="_blank">
                <FilmTile
                  meta={`Opens ${new URL(film.url).hostname.replace(/^www\./, "")}`}
                  play
                  title={film.title}
                />
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      <Dialog onOpenChange={(open) => !open && close()} open={Boolean(playing)}>
        <DialogContent
          className="recruit-player-film"
          description={`${player.person.displayName}'s film. Only confirmed colleges can play it, while the page is up.`}
          title={playing?.film.title ?? "Film"}
        >
          <div className="recruit-stage">
            {playing?.problem ? (
              <EmptyState
                actions={
                  <Button
                    onClick={() => void play(playing.film)}
                    size="sm"
                    variant="secondary"
                  >
                    Try again
                  </Button>
                }
                description={playing.problem}
                icon="alert"
                title="This film did not open"
              />
            ) : !playing?.playback ? (
              <Skeleton kind="block" label="Opening the film" />
            ) : playing.playback.embedUrl ? (
              <iframe
                allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                src={playing.playback.embedUrl}
                title={playing.film.title}
              />
            ) : playing.playback.sourceUrl ? (
              <video
                controls
                playsInline
                poster={playing.playback.posterUrl}
                preload="metadata"
                src={playing.playback.sourceUrl}
              />
            ) : (
              <EmptyState
                description="Sample players have no recording behind them. A real player's film plays here."
                icon="film"
                title="Nothing to play in the sample"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
