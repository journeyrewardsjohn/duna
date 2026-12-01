"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Input,
  Notice,
  RadioGroup,
  RadioOption,
  StatusChip,
  Surface,
  Toaster,
  riseClassName,
  useAction,
  useConfirm,
  useDebouncedValue,
} from "@duna/ui/tideline";
import { report } from "@duna/observability";
import { useEffect, useMemo, useRef, useState } from "react";
import { signInHref } from "@/lib/app-routes";
import type { VideoPlayback } from "@duna/api";
import { unwrap } from "@/components/player/action-result";
import { WatchPlayer } from "@/components/public/watch-player";
import {
  addStreamAction,
  checkStreamLinkAction,
  endStreamAction,
  removeStreamAction,
  reportStreamAction,
  streamOptionsAction,
} from "./stream-actions";
import {
  NO_LOCAL_CHANGES,
  REPORT_REASONS,
  addingAsWords,
  captureState,
  captureWords,
  selectedStream,
  settingWords,
  streamCredit,
  streamName,
  streamStatusWords,
  streamView,
  streamsCount,
  withLocalChanges,
  type CaptureAnswer,
  type LiveStream,
  type LocalStreamChanges,
  type StreamReportReason,
  type StreamSetting,
} from "./stream-model";

type Options = Extract<
  Awaited<ReturnType<typeof streamOptionsAction>>,
  { ok: true }
>["value"];
type Check = Extract<
  Awaited<ReturnType<typeof checkStreamLinkAction>>,
  { ok: true }
>["value"];

/**
 * "Watch" on a match page: the match's streams, the first one ready to play.
 * Nothing is requested from a video service until the visitor presses play:
 * the poster is Duna's own, and the player is framed only then. A service
 * that cannot be framed opens in a new tab, and says so. Signed-in people
 * the server allows add a stream by link, remove their own and report one.
 * The list arrives with the match poll, so a stream appears or ends without
 * a reload.
 */
export function MatchStreams({
  matchId,
  matchName,
  setting,
  items,
  signedIn,
  initialOptions,
  returnTo,
}: {
  readonly matchId: string;
  /** "Ortega / Lim against Haas / Brandt", for the player's name. */
  readonly matchName: string;
  readonly setting: StreamSetting;
  readonly items: readonly LiveStream[];
  readonly signedIn: boolean;
  /** What this signed-in person may do, read on the server. */
  readonly initialOptions?: Options | undefined;
  readonly returnTo: string;
}) {
  const [options, setOptions] = useState(initialOptions);
  const [local, setLocal] = useState<LocalStreamChanges>(NO_LOCAL_CHANGES);
  const [chosen, setChosen] = useState<string>();
  const [playing, setPlaying] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [reporting, setReporting] = useState<LiveStream>();
  const [reported, setReported] = useState<readonly string[]>(
    initialOptions?.reported ?? [],
  );
  const confirm = useConfirm();

  const streams = useMemo(
    () => (setting === "off" ? [] : withLocalChanges(items, local)),
    [items, local, setting],
  );
  const current = selectedStream(streams, chosen);
  // The stream the visitor was watching went away (removed, hidden for
  // review, or its service is no longer accepted): say so once.
  const [gone, setGone] = useState(false);
  const watched = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      watched.current &&
      !streams.some((stream) => stream.id === watched.current)
    ) {
      setGone(true);
      setPlaying(undefined);
    }
    watched.current = playing ?? chosen;
  }, [streams, playing, chosen]);

  const mine = new Set([
    ...(options?.mine ?? []),
    ...local.added.map((stream) => stream.id),
  ]);
  const refresh = async () => {
    const answer = await streamOptionsAction(matchId);
    if (answer.ok) setOptions(answer.value);
  };

  const remove = (stream: LiveStream) =>
    confirm.run({
      tier: "confirm",
      destructive: true,
      title: mine.has(stream.id)
        ? "Remove your stream?"
        : "Remove this stream?",
      description:
        "It comes off this match for everyone at once. The video itself stays where it is hosted.",
      verb: "Remove stream",
      cancelLabel: "Keep it",
      agentConfirm: `Removes the stream “${streamName(stream)}” from this match`,
      perform: async ({ idempotencyKey }) => {
        unwrap(
          await removeStreamAction({ streamId: stream.id, idempotencyKey }),
        );
        setLocal((value) => ({
          ...value,
          removed: [...value.removed, stream.id],
        }));
        watched.current = undefined;
        setPlaying(undefined);
        void refresh();
      },
      success: "Stream removed",
    });

  const end = useAction(
    async ({ idempotencyKey }, stream: LiveStream) => {
      unwrap(await endStreamAction({ streamId: stream.id, idempotencyKey }));
      setLocal((value) => ({ ...value, ended: [...value.ended, stream.id] }));
    },
    {
      messages: {
        success: "Marked as ended. It stays here as a recording.",
        error: "Could not mark the stream as ended.",
      },
      report: (error) =>
        report(error, { event: "web.live.streams.end_failed" }),
    },
  );

  const canChange = (stream: LiveStream) =>
    mine.has(stream.id) || options?.moderator === true;

  return (
    <section
      aria-label="Watch"
      className="live-watch"
      data-setting={setting}
      data-streams={streams.length}
      id="watch"
    >
      <header className="live-watch__head">
        <h2 className="live-watch__title">Watch</h2>
        {streams.length > 1 ? (
          <span className="live-meta td-num">
            {streamsCount(streams.length)}
          </span>
        ) : null}
      </header>

      {gone ? (
        <Notice
          action={
            <Button onClick={() => setGone(false)} size="sm" variant="ghost">
              Dismiss
            </Button>
          }
          data-stream-gone
          role="status"
          tone="info"
        >
          That stream is no longer on this match. It was removed, or its service
          is no longer accepted.
        </Notice>
      ) : null}

      {current ? (
        <>
          <StreamPlayer
            key={current.id}
            matchName={matchName}
            onPlay={() => {
              setPlaying(current.id);
              setGone(false);
            }}
            playing={playing === current.id}
            stream={current}
          />
          <div className="live-watch__caption">
            <p className="live-watch__credit" data-stream-credit>
              {current.fan ? (
                <StatusChip tone="neutral">Fan video</StatusChip>
              ) : null}
              {streamStatusWords(current.status) ? (
                <StatusChip tone="neutral">
                  {streamStatusWords(current.status)}
                </StatusChip>
              ) : null}
              <span>{streamCredit(current)}</span>
            </p>
            <p className="live-watch__actions">
              {canChange(current) && current.status !== "ended" ? (
                <Button
                  loading={end.pending}
                  onClick={() => void end.run(current)}
                  size="sm"
                  variant="ghost"
                >
                  Mark as ended
                </Button>
              ) : null}
              {canChange(current) ? (
                <Button
                  icon={<Icon name="delete" />}
                  onClick={() => void remove(current)}
                  size="sm"
                  variant="ghost"
                >
                  {mine.has(current.id) ? "Remove my stream" : "Remove"}
                </Button>
              ) : null}
              {mine.has(current.id) ? null : reported.includes(current.id) ? (
                <span className="live-meta" data-stream-reported>
                  <Icon name="check" size="inline" /> Reported to the club
                </span>
              ) : signedIn ? (
                <Button
                  icon={<Icon name="alert" />}
                  onClick={() => setReporting(current)}
                  size="sm"
                  variant="ghost"
                >
                  Report this stream
                </Button>
              ) : (
                <a className="live-watch__signin" href={signInHref(returnTo)}>
                  Sign in to report this stream
                </a>
              )}
            </p>
          </div>
          {streams.length > 1 ? (
            <ul aria-label="Streams of this match" className="live-watch__list">
              {streams.map((stream) => (
                <li key={stream.id}>
                  <button
                    aria-pressed={stream.id === current.id}
                    className="live-watch__option"
                    data-stream={stream.id}
                    onClick={() => {
                      setChosen(stream.id);
                      setGone(false);
                    }}
                    type="button"
                  >
                    <span className="live-watch__option-icon">
                      <Icon name="film" />
                    </span>
                    <span className="live-watch__option-words">
                      <span className="live-watch__option-name">
                        {streamName(stream)}
                      </span>
                      <span className="live-watch__option-by">
                        {streamCredit(stream)}
                      </span>
                    </span>
                    {streamStatusWords(stream.status) ? (
                      <StatusChip tone="neutral">
                        {streamStatusWords(stream.status)}
                      </StatusChip>
                    ) : stream.fan ? (
                      <StatusChip tone="neutral">Fan video</StatusChip>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p className="live-watch__empty" data-streams-empty>
          {setting === "off"
            ? "Streams are off for this event."
            : "No one is filming this match yet."}
        </p>
      )}

      {setting === "off" ? null : (
        <div className="live-watch__foot">
          {!signedIn ? (
            <p className="live-watch__add" data-add-stream="signed-out">
              <a className="live-watch__signin" href={signInHref(returnTo)}>
                Sign in to add a stream
              </a>
            </p>
          ) : options?.allowed ? (
            <p className="live-watch__add" data-add-stream="allowed">
              <Button
                icon={<Icon name="plus" />}
                onClick={() => setAdding(true)}
                variant="secondary"
              >
                Add a stream
              </Button>
            </p>
          ) : options?.message ? (
            <p
              className="live-keep live-keep--refused"
              data-add-stream={options.refusal ?? "refused"}
            >
              <Icon name="info" size="inline" />
              <span>{options.message}</span>
            </p>
          ) : null}
          <p className="live-meta" data-streams-rule>
            {settingWords(setting)}
          </p>
        </div>
      )}

      {options ? (
        <AddStreamDialog
          matchId={matchId}
          onAdded={(stream) => {
            setLocal((value) => ({
              ...value,
              added: [...value.added, stream],
            }));
            setChosen(stream.id);
            setGone(false);
            void refresh();
          }}
          onOpenChange={setAdding}
          open={adding}
          options={options}
        />
      ) : null}
      <ReportDialog
        onClose={() => setReporting(undefined)}
        onReported={(id) => setReported((value) => [...value, id])}
        stream={reporting}
      />
      {confirm.dialog}
      {/* The public site has no toaster of its own. */}
      <Toaster />
    </section>
  );
}

/**
 * One stream. Before play there is no frame and no request to the service:
 * a poster of Duna's own with one button that names where it plays.
 */
function StreamPlayer({
  stream,
  matchName,
  playing,
  onPlay,
}: {
  readonly stream: LiveStream;
  readonly matchName: string;
  readonly playing: boolean;
  readonly onPlay: () => void;
}) {
  const view = streamView(stream);
  const service = stream.service ?? "the service";
  if (stream.status === "lost") {
    // Not live and nothing to play: it comes back by itself if the phone does.
    return (
      <Surface
        className={`live-watch__poster ${riseClassName()}`}
        data-stream-mode="lost"
        data-stream-poster={stream.id}
        role="status"
        variant="night-court"
      >
        <p className="live-watch__poster-name">Camera lost signal</p>
        <p className="live-watch__poster-by">{streamCredit(stream)}</p>
        <p className="live-watch__poster-note">
          This camera stopped answering. It shows as live again here if it comes
          back.
        </p>
      </Surface>
    );
  }
  if (view.kind === "duna" && playing) {
    return <CapturePlayer stream={stream} videoId={view.videoId} />;
  }
  if (view.kind === "embed" && playing) {
    return (
      <div className="live-watch__frame" data-stream-frame={stream.id}>
        <iframe
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          src={view.embedUrl}
          title={`${streamName(stream)}: ${matchName}`}
        />
      </div>
    );
  }
  return (
    <Surface
      className={`live-watch__poster ${riseClassName()}`}
      data-stream-mode={view.kind}
      data-stream-poster={stream.id}
      variant="night-court"
    >
      <p className="live-watch__poster-name">{streamName(stream)}</p>
      {view.kind === "embed" ? (
        <>
          <Button
            icon={<Icon name="media-play" />}
            onClick={onPlay}
            size="lg"
            variant="secondary"
          >
            {stream.status === "ended" ? "Play the recording" : "Play"}
          </Button>
          <p className="live-watch__poster-note">
            Plays here from {service}. Nothing loads from {service} until you
            press play.
          </p>
        </>
      ) : view.kind === "outside" ? (
        <>
          <Button
            href={view.url}
            iconEnd={<Icon name="chevron-right" />}
            rel="noopener noreferrer"
            size="lg"
            target="_blank"
            variant="secondary"
          >
            Watch on {service}
          </Button>
          <p className="live-watch__poster-note">
            Opens in a new tab: {service} doesn't play inside other pages.
          </p>
        </>
      ) : (
        <>
          <Button
            icon={<Icon name="media-play" />}
            onClick={onPlay}
            size="lg"
            variant="secondary"
          >
            {stream.status === "ended" ? "Play the recording" : "Play"}
          </Button>
          <p className="live-watch__poster-note">
            Filmed with the Duna app. Nothing loads until you press play.
          </p>
        </>
      )}
    </Surface>
  );
}

/**
 * A camera in the Duna app, after play was pressed: its recording in
 * Duna's own player when the server lets this visitor watch it, else the
 * camera's byline with why there is nothing to play.
 */
function CapturePlayer({
  stream,
  videoId,
}: {
  readonly stream: LiveStream;
  readonly videoId: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    readonly answer: CaptureAnswer;
    readonly playback?: VideoPlayback;
  }>();
  useEffect(() => {
    let active = true;
    setLoaded(undefined);
    void fetch(`/api/video/playback?videoId=${encodeURIComponent(videoId)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const body = (await response.json()) as {
          readonly playback?: VideoPlayback;
          readonly reason?: string;
        };
        if (!active) return;
        if (response.ok && body.playback) {
          setLoaded({
            playback: body.playback,
            answer: {
              kind: "ready",
              playable: Boolean(
                body.playback.embedUrl ?? body.playback.sourceUrl,
              ),
            },
          });
        } else {
          setLoaded({
            answer: {
              kind: body.reason === "not_ready" ? "not_ready" : "refused",
            },
          });
        }
      })
      .catch(() => {
        if (active) setLoaded({ answer: { kind: "failed" } });
      });
    return () => {
      active = false;
    };
  }, [videoId, attempt]);

  if (!loaded) {
    return (
      <Surface
        aria-busy="true"
        className="live-watch__poster"
        data-capture-state="loading"
        data-stream-poster={stream.id}
        variant="night-court"
      >
        <p className="live-watch__poster-note" role="status">
          Opening this camera…
        </p>
      </Surface>
    );
  }
  const state = captureState(stream.status, loaded.answer);
  if (state === "play" && loaded.playback) {
    return (
      <div
        className="live-watch__frame live-watch__frame--duna"
        data-capture-state="play"
        data-stream-frame={stream.id}
      >
        <WatchPlayer playback={loaded.playback} />
      </div>
    );
  }
  const words = captureWords(
    state === "play" ? "on-its-way" : state,
    stream.status,
  );
  return (
    <Surface
      className={`live-watch__poster ${riseClassName()}`}
      data-capture-state={state}
      data-stream-poster={stream.id}
      role="status"
      variant="night-court"
    >
      <p className="live-watch__poster-name">{words.title}</p>
      <p className="live-watch__poster-by">{streamCredit(stream)}</p>
      <p className="live-watch__poster-note">{words.note}</p>
      {state === "failed" ? (
        <Button
          onClick={() => setAttempt((value) => value + 1)}
          variant="secondary"
        >
          Try again
        </Button>
      ) : null}
    </Surface>
  );
}

function AddStreamDialog({
  matchId,
  options,
  open,
  onOpenChange,
  onAdded,
}: {
  readonly matchId: string;
  readonly options: Options;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onAdded: (stream: LiveStream) => void;
}) {
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [check, setCheck] = useState<Check>();
  const [checking, setChecking] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const typed = useDebouncedValue(url.trim());

  // "Is this link accepted?" as it is pasted. The newest answer wins.
  useEffect(() => {
    setRefusal(undefined);
    if (!typed) {
      setCheck(undefined);
      setChecking(false);
      return;
    }
    let stale = false;
    setChecking(true);
    void checkStreamLinkAction({ matchId, url: typed }).then((answer) => {
      if (stale) return;
      setChecking(false);
      setCheck(answer.ok ? answer.value : undefined);
      if (!answer.ok) setRefusal(answer.message);
    });
    return () => {
      stale = true;
    };
  }, [matchId, typed]);

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setUrl("");
      setLabel("");
      setCheck(undefined);
      setRefusal(undefined);
    }
  };

  const add = useAction(
    async ({ idempotencyKey }) => {
      const answer = unwrap(
        await addStreamAction({
          matchId,
          url: url.trim(),
          ...(label.trim() ? { label: label.trim() } : {}),
          idempotencyKey,
        }),
      );
      if (!answer.added) {
        setRefusal(answer.message);
        return undefined;
      }
      onAdded(answer.stream);
      close(false);
      return answer.stream;
    },
    {
      // A refused link is answered, not failed: the next try must run.
      repeatGuardMs: 0,
      messages: {
        success: (stream) =>
          stream ? "Stream added to this match" : "The stream was not added",
        error: "Could not add the stream.",
      },
      report: (error) =>
        report(error, { event: "web.live.streams.add_failed" }),
    },
  );

  const settled = typed === url.trim() && !checking;
  const accepted = settled && check?.accepted === true;
  const why =
    refusal ??
    (settled && check && !check.accepted ? check.message : undefined);
  return (
    <Dialog onOpenChange={close} open={open}>
      <DialogContent
        description="Paste the link to a stream or a video of this match. Duna only links to it: the video stays with the service it is on."
        title="Add a stream"
      >
        <form
          className="live-watch__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (accepted) void add.run();
          }}
        >
          <Field
            error={why}
            hint={
              accepted || why
                ? undefined
                : `Accepted: ${options.services.join(", ")}.`
            }
            label="Stream link"
          >
            <Input
              autoComplete="off"
              inputMode="url"
              maxLength={2048}
              name="stream-link"
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://"
              spellCheck={false}
              type="url"
              value={url}
            />
          </Field>
          <p aria-live="polite" className="live-watch__verdict">
            {checking || (url.trim() && !settled) ? (
              <span className="live-meta">Checking the link…</span>
            ) : accepted && check?.accepted ? (
              <span data-link-accepted>
                <Icon name="success" size="inline" /> {check.service} link
                accepted.{" "}
                {check.mode === "embed"
                  ? "It plays on this page."
                  : `It opens on ${check.service} in a new tab.`}
              </span>
            ) : null}
          </p>
          <Field
            hint="Where it is filmed from, for example Baseline."
            label="Label"
            optional
          >
            <Input
              maxLength={options.limits.labelMaximum}
              name="stream-label"
              onChange={(event) => setLabel(event.target.value)}
              value={label}
            />
          </Field>
          <p className="live-meta" data-adding-as>
            {addingAsWords(options.relation)} The club can remove any stream.
          </p>
          <DialogActions>
            <DialogClose type="button">Not now</DialogClose>
            <Button
              disabled={!accepted}
              loading={add.pending}
              type="submit"
              variant="primary"
            >
              Add stream
            </Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReportDialog({
  stream,
  onClose,
  onReported,
}: {
  readonly stream: LiveStream | undefined;
  readonly onClose: () => void;
  readonly onReported: (streamId: string) => void;
}) {
  const [reason, setReason] = useState<StreamReportReason>("not_this_match");
  const send = useAction(
    async ({ idempotencyKey }) => {
      if (!stream) return;
      unwrap(
        await reportStreamAction({
          streamId: stream.id,
          reason,
          idempotencyKey,
        }),
      );
      onReported(stream.id);
      onClose();
    },
    {
      messages: {
        success: "Thanks, the club will look",
        error: "Could not send the report.",
      },
      report: (error) =>
        report(error, { event: "web.live.streams.report_failed" }),
    },
  );
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={stream !== undefined}
    >
      <DialogContent
        description="The club running this event sees your report and decides. If several people report a stream it is hidden until the club has looked."
        title="Report this stream"
      >
        <RadioGroup
          aria-label="What is wrong with it"
          onValueChange={(value) => setReason(value as StreamReportReason)}
          value={reason}
        >
          {REPORT_REASONS.map((option) => (
            <RadioOption
              key={option.value}
              label={option.label}
              value={option.value}
            />
          ))}
        </RadioGroup>
        <DialogActions>
          <DialogClose type="button">Cancel</DialogClose>
          <Button
            loading={send.pending}
            onClick={() => void send.run()}
            variant="primary"
          >
            Send report
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}
