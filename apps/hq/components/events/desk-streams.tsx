"use client";

import {
  Button,
  Field,
  Input,
  Notice,
  StatusChip,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { report } from "@duna/observability";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addClubStreamAction,
  eventStreamsAction,
  removeStreamAction,
  resolveStreamReportsAction,
  setCommunityStreamsAction,
} from "@/app/(next)/(hq)/events/live-event-actions";
import { unwrap } from "../money/money-action-result";
import {
  streamHiddenWords,
  streamReportWords,
  streamTitle,
  type DeskStream,
  type EventStreams,
  type StreamSetting,
} from "./live-words";
import { StreamSettingChoice } from "./studio-live-parts";

/**
 * Streams on the event-day desk (STREAMS, docs/design/duna-live-streams.md):
 * the event's community-streams setting, the reports queue with keep and
 * remove, and on each court's match its streams with who added each, the
 * club's own stream by link and Remove. The server decides who may change
 * any of it; nothing is fetched from a video service.
 */

/** What this person did on the desk since the streams were last read. */
interface LocalChanges {
  readonly added: readonly DeskStream[];
  readonly removed: readonly string[];
  readonly kept: readonly string[];
  readonly setting?: StreamSetting;
}
const NOTHING: LocalChanges = { added: [], removed: [], kept: [] };

/**
 * The server's answer with this person's own changes laid over it, so the
 * desk shows them at once. A stream the server already lists is the
 * server's; a removed one stays gone.
 */
export function withDeskChanges(
  server: EventStreams,
  local: LocalChanges,
): EventStreams {
  const known = new Set(
    server.matches.flatMap((entry) => entry.streams.map((item) => item.id)),
  );
  const added = local.added.filter((stream) => !known.has(stream.id));
  const settle = (stream: DeskStream): DeskStream =>
    local.kept.includes(stream.id)
      ? {
          ...stream,
          hidden: false,
          showing: stream.serviceAccepted,
          reports: { open: 0, reasons: [] },
        }
      : stream;
  const matchIds = [
    ...new Set([
      ...server.matches.map((entry) => entry.matchId),
      ...added.map((stream) => stream.matchId),
    ]),
  ];
  return {
    ...server,
    setting: local.setting ?? server.setting,
    matches: matchIds.map((matchId) => ({
      matchId,
      streams: [
        ...added.filter((stream) => stream.matchId === matchId),
        ...(server.matches.find((entry) => entry.matchId === matchId)
          ?.streams ?? []),
      ]
        .filter((stream) => !local.removed.includes(stream.id))
        .map(settle),
    })),
    reports: server.reports.filter(
      (stream) =>
        !local.removed.includes(stream.id) && !local.kept.includes(stream.id),
    ),
  };
}

export interface DeskStreamsState {
  readonly data: EventStreams | undefined;
  readonly failure?: { readonly message: string; readonly reference?: string };
  readonly reload: () => Promise<void>;
  readonly added: (stream: DeskStream) => void;
  readonly removed: (streamId: string) => void;
  readonly kept: (streamId: string) => void;
  readonly settingSet: (setting: StreamSetting) => void;
}

/** Reads the event's streams, again whenever the desk's version moves. */
export function useDeskStreams(input: {
  readonly eventId: string;
  readonly version: string | undefined;
  readonly enabled: boolean;
  readonly fixture?: EventStreams;
}): DeskStreamsState {
  const { eventId, version, enabled, fixture } = input;
  const [server, setServer] = useState<EventStreams | undefined>(fixture);
  const [local, setLocal] = useState<LocalChanges>(NOTHING);
  const [failure, setFailure] = useState<DeskStreamsState["failure"]>();
  const reload = useCallback(async () => {
    if (!enabled || fixture) return;
    const answer = await eventStreamsAction({ sessionId: eventId });
    if (answer.ok) {
      setServer(answer.data);
      setFailure(undefined);
      // The server agrees with the setting chosen here: nothing to lay over.
      setLocal((current) =>
        current.setting === answer.data.setting
          ? {
              added: current.added,
              removed: current.removed,
              kept: current.kept,
            }
          : current,
      );
    } else if (answer.code !== "denied") {
      setFailure({ message: answer.message, reference: answer.reference });
    }
  }, [enabled, eventId, fixture]);
  useEffect(() => {
    void reload().catch((error: unknown) => {
      void report(error, { event: "hq.events.streams_load_failed" });
    });
  }, [reload, version]);
  const data = useMemo(
    () => (server ? withDeskChanges(server, local) : undefined),
    [server, local],
  );
  return {
    data,
    ...(failure ? { failure } : {}),
    reload,
    added: (stream) =>
      setLocal((current) => ({
        ...current,
        added: [stream, ...current.added],
      })),
    removed: (streamId) =>
      setLocal((current) => ({
        ...current,
        removed: [...current.removed, streamId],
      })),
    kept: (streamId) =>
      setLocal((current) => ({
        ...current,
        kept: [...current.kept, streamId],
      })),
    settingSet: (setting) => setLocal((current) => ({ ...current, setting })),
  };
}

function StreamLine({
  stream,
  setting,
}: {
  readonly stream: DeskStream;
  readonly setting: StreamSetting;
}) {
  const hidden = streamHiddenWords(stream, setting);
  return (
    <>
      <strong>{streamTitle(stream)}</strong>
      <span data-stream-byline>{stream.byline}</span>
      {stream.link ? (
        <a
          className="ev-desk__streamlink"
          href={stream.link}
          rel="noopener noreferrer"
          target="_blank"
        >
          {stream.link}
          <span className="td-sr"> (opens in a new tab)</span>
        </a>
      ) : null}
      <span className="ev-desk__row">
        {stream.fan ? <StatusChip tone="neutral">Fan video</StatusChip> : null}
        {stream.status === "ended" ? (
          <StatusChip tone="neutral">Ended</StatusChip>
        ) : null}
        {hidden ? <StatusChip tone="warn">{hidden}</StatusChip> : null}
      </span>
    </>
  );
}

/** The streams of the match on the selected court. */
export function CourtStreams({
  eventId,
  matchId,
  state,
  canManage,
  onDone,
}: {
  readonly eventId: string;
  readonly matchId: string;
  readonly state: DeskStreamsState;
  readonly canManage: boolean;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const { data } = state;
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [refusal, setRefusal] = useState<string>();
  const confirm = useConfirm();

  const add = useAction(
    async ({ idempotencyKey }) => {
      const answer = unwrap(
        await addClubStreamAction({
          sessionId: eventId,
          matchId,
          url,
          label,
          idempotencyKey,
        }),
      );
      if (!answer.added) {
        setRefusal(answer.message);
        return;
      }
      setRefusal(undefined);
      setUrl("");
      setLabel("");
      setAdding(false);
      // Shown at once; the next read of the desk agrees or corrects it.
      state.added({
        ...answer.stream,
        byline: "From the club (you)",
        addedBy: { personId: answer.stream.id, name: "You" },
        link: url.trim(),
        hidden: false,
        serviceAccepted: true,
        showing: true,
        reports: { open: 0, reasons: [] },
      });
      await onDone("The club's stream is on this match.");
    },
    {
      // A refused link is answered, not failed: the next try must run.
      repeatGuardMs: 0,
      messages: { error: "Could not add the stream." },
      report: (error) =>
        report(error, { event: "hq.events.stream_add_failed" }),
    },
  );

  if (!data) return null;
  const streams =
    data.matches.find((entry) => entry.matchId === matchId)?.streams ?? [];
  if (data.setting === "off" && streams.length === 0) return null;

  const remove = (stream: DeskStream) =>
    confirm.run({
      tier: "confirm",
      destructive: true,
      title: `Remove “${streamTitle(stream)}”?`,
      description:
        "It comes off this match for everyone at once. The video itself stays where it is hosted.",
      affected: `Added by ${stream.addedBy.name}. The removal is in the audit log.`,
      verb: "Remove stream",
      cancelLabel: "Keep it",
      agentConfirm: `Removes the stream added by ${stream.addedBy.name} from this match`,
      perform: async ({ idempotencyKey }) => {
        unwrap(
          await removeStreamAction({
            sessionId: eventId,
            streamId: stream.id,
            idempotencyKey,
          }),
        );
        state.removed(stream.id);
        await onDone("Stream removed.");
      },
    });

  return (
    <div className="ev-desk__streams" data-court-streams={matchId}>
      <h3 className="ev-desk__h">
        <span>Streams</span>
        <span className="ev-num">{streams.length}</span>
      </h3>
      {streams.length === 0 ? (
        <p className="ev-desk__quiet">No stream on this match.</p>
      ) : (
        <ul className="ev-desk__qlist">
          {streams.map((stream) => (
            <li className="ev-desk__qi" data-stream={stream.id} key={stream.id}>
              <StreamLine setting={data.setting} stream={stream} />
              {canManage ? (
                <Button
                  onClick={() => void remove(stream)}
                  size="sm"
                  variant="ghost"
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canManage && data.setting !== "off" ? (
        adding ? (
          <form
            className="ev-desk__streamform"
            onSubmit={(event) => {
              event.preventDefault();
              if (url.trim()) void add.run();
            }}
          >
            <Field
              error={refusal}
              hint={`Accepted: ${data.services.join(", ")}.`}
              label="Stream link"
            >
              <Input
                autoComplete="off"
                inputMode="url"
                maxLength={2048}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setRefusal(undefined);
                }}
                placeholder="https://"
                spellCheck={false}
                type="url"
                value={url}
              />
            </Field>
            <Field label="Label" optional>
              <Input
                maxLength={data.limits.labelMaximum}
                onChange={(event) => setLabel(event.target.value)}
                value={label}
              />
            </Field>
            <div className="ev-desk__row">
              <Button
                disabled={!url.trim()}
                loading={add.pending}
                size="sm"
                type="submit"
                variant="primary"
              >
                Add the club's stream
              </Button>
              <Button
                onClick={() => {
                  setAdding(false);
                  setRefusal(undefined);
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button onClick={() => setAdding(true)} size="sm" variant="secondary">
            Add a stream by link
          </Button>
        )
      ) : null}
      {confirm.dialog}
    </div>
  );
}

/** The event's setting and the reports queue, under the courts. */
export function DeskStreams({
  eventId,
  state,
  canManage,
  onDone,
  onOpenMatch,
}: {
  readonly eventId: string;
  readonly state: DeskStreamsState;
  readonly canManage: boolean;
  readonly onDone: (words: string) => Promise<void>;
  /** Selects the court a reported stream's match is on, when it has one. */
  readonly onOpenMatch?: (matchId: string) => (() => void) | undefined;
}) {
  const { data, failure } = state;
  const confirm = useConfirm();
  const set = useAction(
    async ({ idempotencyKey }, setting: StreamSetting) => {
      if (!data) return;
      unwrap(
        await setCommunityStreamsAction({
          sessionId: eventId,
          setting,
          idempotencyKey,
        }),
      );
      state.settingSet(setting);
      await onDone(
        setting === "on"
          ? "Streams are on for this event."
          : setting === "club_only"
            ? "Only the club adds streams now. Other people's streams stopped showing."
            : "Streams are off for this event.",
      );
    },
    {
      // Each choice is its own change: On then Off in quick succession.
      repeatGuardMs: 0,
      messages: { error: "Could not change the setting." },
      report: (error) =>
        report(error, { event: "hq.events.stream_setting_failed" }),
    },
  );

  if (failure) {
    return (
      <Notice role="status" tone="warning">
        The event's streams could not be read. {failure.message}
        {failure.reference ? ` Reference: ${failure.reference}` : ""}
      </Notice>
    );
  }
  if (!data) return null;
  const total = data.matches.reduce((sum, m) => sum + m.streams.length, 0);

  const resolve = (stream: DeskStream, decision: "keep" | "remove") =>
    confirm.run({
      tier: "confirm",
      destructive: decision === "remove",
      title:
        decision === "keep"
          ? `Keep “${streamTitle(stream)}”?`
          : `Remove “${streamTitle(stream)}”?`,
      description:
        decision === "keep"
          ? "Its reports are closed and viewers see it again."
          : "It comes off the match for everyone and its reports are closed.",
      affected: `Added by ${stream.addedBy.name}. ${streamReportWords(stream)}.`,
      verb: decision === "keep" ? "Keep stream" : "Remove stream",
      cancelLabel: "Decide later",
      agentConfirm:
        decision === "keep"
          ? `Keeps the reported stream added by ${stream.addedBy.name}`
          : `Removes the reported stream added by ${stream.addedBy.name}`,
      perform: async ({ idempotencyKey }) => {
        unwrap(
          await resolveStreamReportsAction({
            sessionId: eventId,
            streamId: stream.id,
            decision,
            idempotencyKey,
          }),
        );
        if (decision === "keep") state.kept(stream.id);
        else state.removed(stream.id);
        await onDone(
          decision === "keep"
            ? "Stream kept. Its reports are closed."
            : "Stream removed.",
        );
      },
    });

  return (
    <section
      aria-labelledby="desk-streams"
      className="ev-desk__streamsdesk"
      data-stream-setting={data.setting}
    >
      <h2 className="ev-desk__h" id="desk-streams">
        <span>Streams</span>
        <span>
          <span className="ev-num">{total}</span> on this event's matches
        </span>
      </h2>
      <div className="ev-desk__streamcols">
        <div className="ev-desk__well">
          <h3 className="ev-desk__h">
            <span>Reported streams</span>
            <span className="ev-num">{data.reports.length}</span>
          </h3>
          {data.reports.length === 0 ? (
            <p className="ev-desk__quiet">
              No reports. A stream that {data.limits.reportsToHide} different
              people report is hidden until you keep or remove it.
            </p>
          ) : (
            <ul className="ev-desk__qlist">
              {data.reports.map((stream) => {
                const open = onOpenMatch?.(stream.matchId);
                return (
                  <li
                    className="ev-desk__qi"
                    data-reported-stream={stream.id}
                    key={stream.id}
                  >
                    <StreamLine setting={data.setting} stream={stream} />
                    <span className="ev-desk__quiet">
                      {streamReportWords(stream)}
                    </span>
                    <span className="ev-desk__row">
                      {canManage ? (
                        <>
                          <Button
                            onClick={() => void resolve(stream, "keep")}
                            size="sm"
                            variant="secondary"
                          >
                            Keep
                          </Button>
                          <Button
                            onClick={() => void resolve(stream, "remove")}
                            size="sm"
                            variant="ghost"
                          >
                            Remove
                          </Button>
                        </>
                      ) : null}
                      {open ? (
                        <Button onClick={open} size="sm" variant="ghost">
                          Open its court
                        </Button>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="ev-desk__well">
          <h3 className="ev-desk__h">
            <span>Who may add streams</span>
          </h3>
          <StreamSettingChoice
            disabled={!canManage || set.pending}
            onChange={(setting) => {
              if (setting !== data.setting) void set.run(setting);
            }}
            value={data.setting}
          />
          {canManage ? null : (
            <p className="ev-desk__quiet">
              Your role can see streams. The club's owner, a director, a manager
              or the front desk can change them.
            </p>
          )}
        </div>
      </div>
      {confirm.dialog}
    </section>
  );
}
