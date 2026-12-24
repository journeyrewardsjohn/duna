"use client";

import type { RecruitingFilmItem, RecruitingVideo } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  EmptyState,
  Field,
  FilmTile,
  Icon,
  Input,
  Notice,
  Sheet,
  SheetContent,
  Skeleton,
} from "@duna/ui/tideline";
import { useEffect, useState } from "react";
import { ActionError, unwrap } from "../action-result";
import { durationLabel } from "../video/video-model";
import { recruitingVideosAction } from "./actions";
import type { Whose } from "./recruiting-view";

export const MOST_FILMS = 8;
const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export const filmProblem = (film: RecruitingFilmItem): string | undefined =>
  !film.title.trim()
    ? "Name this film."
    : "url" in film && !/^https?:\/\/[^\s.]+\.\S+$/i.test(film.url.trim())
      ? "Paste the film's full address."
      : undefined;

/** A link nobody has written yet doesn't stop a save. */
export const isBlankFilm = (film: RecruitingFilmItem) =>
  "url" in film && !film.url.trim() && !film.title.trim();

/**
 * The page's film, in the order coaches see it: recordings from the player's
 * own Duna Film, and links to film kept elsewhere.
 */
export function FilmField({
  films,
  known,
  whose,
  isSelf,
  name,
  tried,
  onChange,
}: {
  readonly films: readonly RecruitingFilmItem[];
  /** The player's Duna film, when it could be read with the page. */
  readonly known?: readonly RecruitingVideo[];
  readonly whose: Whose;
  readonly isSelf: boolean;
  readonly name: string;
  readonly tried: boolean;
  readonly onChange: (films: RecruitingFilmItem[]) => void;
}) {
  const [videos, setVideos] = useState(known);
  const [open, setOpen] = useState(false);
  const full = films.length >= MOST_FILMS;
  const change = (index: number, part: { title?: string; url?: string }) =>
    onChange(
      films.map((film, at) => (at === index ? { ...film, ...part } : film)),
    );
  const remove = (index: number) =>
    onChange(films.filter((_, at) => at !== index));
  const byId = new Map(videos?.map((video) => [video.id, video]));
  return (
    <fieldset className="pr-set">
      <legend className="pp-label">Film</legend>
      <p className="td-meta">
        Coaches often start here. Film from Duna plays right inside their
        account, and stays private to everyone else.
      </p>
      {films.length ? (
        <ol className="pr-films">
          {films.map((film, index) => {
            const problem = tried ? filmProblem(film) : undefined;
            const video =
              "videoId" in film ? byId.get(film.videoId) : undefined;
            return (
              <li key={"videoId" in film ? film.videoId : `link-${index}`}>
                {"videoId" in film ? (
                  <FilmTile
                    length={
                      video?.durationSeconds
                        ? durationLabel(video.durationSeconds)
                        : undefined
                    }
                    meta={
                      video
                        ? [
                            video.status === "processing"
                              ? "Shows once it is ready"
                              : "From Duna Film",
                            day.format(new Date(video.recordedAt)),
                          ].join(" · ")
                        : videos
                          ? "No longer in Duna Film. Take it off, then save."
                          : "From Duna Film"
                    }
                    posterUrl={video?.posterUrl}
                    title={video?.context ?? video?.title ?? film.title}
                  />
                ) : null}
                <div className="pr-films__fields">
                  <Field
                    confirm={false}
                    error={problem && !film.title.trim() ? problem : undefined}
                    label="Name coaches see"
                  >
                    <Input
                      autoComplete="off"
                      maxLength={80}
                      onChange={(event) =>
                        change(index, { title: event.target.value })
                      }
                      placeholder="Junior season highlights"
                      value={film.title}
                    />
                  </Field>
                  {"url" in film ? (
                    <Field
                      confirm={false}
                      error={problem && film.title.trim() ? problem : undefined}
                      label="Link"
                    >
                      <Input
                        autoComplete="off"
                        inputMode="url"
                        onChange={(event) =>
                          change(index, { url: event.target.value })
                        }
                        placeholder="https://"
                        value={film.url}
                      />
                    </Field>
                  ) : null}
                </div>
                <Button
                  aria-label={`Take ${film.title || `film ${index + 1}`} off the page`}
                  icon={<Icon name="close" />}
                  onClick={() => remove(index)}
                  size="sm"
                  type="button"
                  variant="ghost"
                />
              </li>
            );
          })}
        </ol>
      ) : null}
      {full ? (
        <p className="td-meta">Eight films is the most a page holds.</p>
      ) : (
        <div className="pr-add">
          <Button
            icon={<Icon name="film" />}
            onClick={() => setOpen(true)}
            type="button"
            variant="secondary"
          >
            Choose from Duna Film
          </Button>
          <Button
            icon={<Icon name="plus" />}
            onClick={() => onChange([...films, { title: "", url: "" }])}
            type="button"
            variant="ghost"
          >
            Add a link
          </Button>
        </div>
      )}
      <FilmPicker
        films={films}
        isSelf={isSelf}
        name={name}
        onChange={onChange}
        onLoaded={setVideos}
        onOpenChange={setOpen}
        open={open}
        videos={videos}
        whose={whose}
      />
    </fieldset>
  );
}

function FilmPicker({
  open,
  onOpenChange,
  videos,
  films,
  whose,
  isSelf,
  name,
  onLoaded,
  onChange,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly videos?: readonly RecruitingVideo[];
  readonly films: readonly RecruitingFilmItem[];
  readonly whose: Whose;
  readonly isSelf: boolean;
  readonly name: string;
  readonly onLoaded: (videos: readonly RecruitingVideo[]) => void;
  readonly onChange: (films: RecruitingFilmItem[]) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const load = async () => {
    setLoading(true);
    setProblem("");
    try {
      onLoaded(unwrap(await recruitingVideosAction(whose)));
    } catch (error) {
      if (!(error instanceof ActionError)) {
        report(error, { event: "web.recruiting.videos_failed" });
      }
      setProblem(
        error instanceof ActionError
          ? error.message
          : "Check your connection, then try again.",
      );
    } finally {
      setLoading(false);
    }
  };
  // Only when the page came without it: opening asks for it once.
  useEffect(() => {
    if (open && !videos && !problem) void load();
  }, [open]);
  const chosen = new Set(
    films.flatMap((film) => ("videoId" in film ? [film.videoId] : [])),
  );
  const full = films.length >= MOST_FILMS;
  return (
    <Sheet holdsInput={false} onOpenChange={onOpenChange} open={open}>
      <SheetContent
        className="pr-picker"
        description={
          isSelf
            ? "Recordings you made or are tagged in."
            : `Recordings ${name} made or is tagged in, and your own.`
        }
        title="Duna Film"
      >
        {videos ? (
          videos.length ? (
            <ul className="pr-picker__list">
              {videos.map((video) => {
                const on = chosen.has(video.id);
                return (
                  <li data-on={on || undefined} key={video.id}>
                    <Checkbox
                      checked={on}
                      disabled={!on && full}
                      label={
                        <FilmTile
                          length={
                            video.durationSeconds
                              ? durationLabel(video.durationSeconds)
                              : undefined
                          }
                          meta={[
                            video.status === "processing"
                              ? "Getting ready"
                              : day.format(new Date(video.recordedAt)),
                            `by ${video.recordedBy}`,
                          ].join(" · ")}
                          posterUrl={video.posterUrl}
                          title={video.context ?? video.title}
                        />
                      }
                      onCheckedChange={(next) =>
                        onChange(
                          next === true
                            ? [
                                ...films.filter((film) => !isBlankFilm(film)),
                                {
                                  title: (video.context ?? video.title).slice(
                                    0,
                                    80,
                                  ),
                                  videoId: video.id,
                                },
                              ]
                            : films.filter(
                                (film) =>
                                  !(
                                    "videoId" in film &&
                                    film.videoId === video.id
                                  ),
                              ),
                        )
                      }
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              actions={
                <Button href="/app/video" variant="secondary">
                  Open Film
                </Button>
              }
              description="Record a match with Duna, or ask whoever filmed it to tag you. It shows here as soon as it is uploaded."
              icon="film"
              title="No film on Duna yet"
            />
          )
        ) : problem ? (
          <Notice role="alert" title="Your film didn’t load" tone="warning">
            {problem}{" "}
            <Button
              loading={loading}
              onClick={() => void load()}
              size="sm"
              variant="secondary"
            >
              Try again
            </Button>
          </Notice>
        ) : (
          <div aria-busy="true" className="pr-picker__list">
            <span className="td-sr">Loading film</span>
            {[0, 1, 2].map((item) => (
              <Skeleton className="pr-picker__wait" key={item} />
            ))}
          </div>
        )}
        <div className="pr-picker__foot">
          <span aria-live="polite" className="td-meta">
            {full
              ? "Eight films is the most a page holds."
              : chosen.size
                ? `${chosen.size} chosen`
                : ""}
          </span>
          <Button onClick={() => onOpenChange(false)} variant="primary">
            Done
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
