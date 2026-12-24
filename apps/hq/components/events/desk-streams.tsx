"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  Field,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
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
  NO_DESK_CHANGES,
  streamHiddenWords,
  streamReportWords,
  streamTitle,
  withDeskChanges,
  type DeskStream,
  type DeskStreamChanges,
  type EventStreams,
  type StreamSetting,
} from "./live-words";
import { WatchStream } from "./desk-watch";
import { StreamSettingChoice } from "./studio-live-parts";

/**
 * Streams on the event-day desk (STREAMS, docs/design/duna-live-streams.md):
 * on each court's match its streams with who added each, Watch, the club's
 * own stream by link and Remove; the reported ones in "Needs you" with keep
 * and remove; and the event's community-streams setting in Desk settings.
 * The server decides who may change any of it; nothing is asked of a video
 * service until someone presses Watch.
 */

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
  const [local, setLocal] = useState<DeskStreamChanges>(NO_DESK_CHANGES);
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

/** What a stream is, who added it, and anything wrong with it. */
function StreamLine({
  stream,
  setting,
}: {
  readonly stream: DeskStream;
  readonly setting: StreamSetting;
}) {
  const hidden = streamHiddenWords(stream, setting);
  const chips =
    stream.fan || stream.status !== "live" || hidden ? (
      <span className="ev-desk__row">
        {stream.fan ? (
          <StatusChip size="sm" tone="neutral">
            Fan video
          </StatusChip>
        ) : null}
        {stream.status === "ended" ? (
          <StatusChip size="sm" tone="neutral">
            Ended
          </StatusChip>
        ) : stream.status === "lost" ? (
          <StatusChip size="sm" tone="warn">
            Camera lost signal
          </StatusChip>
        ) : null}
        {hidden ? (
          <StatusChip size="sm" tone="warn">
            {hidden}
          </StatusChip>
        ) : null}
      </span>
    ) : null;
  return (
    <span className="ev-desk__streamwho">
      <strong>{streamTitle(stream)}</strong>
      <span data-stream-byline>{stream.byline}</span>
      {chips}
    </span>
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
            <li
              className="ev-desk__stream"
              data-stream={stream.id}
              key={stream.id}
            >
              <StreamLine setting={data.setting} stream={stream} />
              <span className="ev-desk__streamacts">
                <WatchStream stream={stream} />
                {canManage ? (
                  <Menu onAction={() => void remove(stream)}>
                    <MenuTrigger
                      aria-label={`More for ${streamTitle(stream)}`}
                      iconOnly
                      size="sm"
                      variant="ghost"
                    >
                      <Icon name="more" />
                    </MenuTrigger>
                    <MenuContent>
                      <MenuItem value="remove">Remove stream</MenuItem>
                    </MenuContent>
                  </Menu>
                ) : null}
              </span>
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
          <Button
            className="ev-desk__addset"
            onClick={() => setAdding(true)}
            size="sm"
            variant="ghost"
          >
            Add a stream by link
          </Button>
        )
      ) : null}
      {confirm.dialog}
    </div>
  );
}

/** Who may add streams to this event's matches, in Desk settings. */
export function DeskStreamSetting({
  eventId,
  state,
  canManage,
  onDone,
}: {
  readonly eventId: string;
  readonly state: DeskStreamsState;
  readonly canManage: boolean;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const { data } = state;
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

  if (!data) return null;
  return (
    <section
      aria-labelledby="desk-stream-setting"
      data-stream-setting={data.setting}
    >
      <h3 className="ev-desk__h" id="desk-stream-setting">
        Who may add streams
      </h3>
      <StreamSettingChoice
        disabled={!canManage || set.pending}
        onChange={(setting) => {
          if (setting !== data.setting) void set.run(setting);
        }}
        value={data.setting}
      />
      <p className="ev-desk__quiet">
        A stream that {data.limits.reportsToHide} different people report is
        hidden until you keep or remove it.
      </p>
    </section>
  );
}

/** Streams viewers reported, as rows of the desk's "Needs you" list. */
export function ReportedStreams({
  eventId,
  state,
  canManage,
  onDone,
  where,
}: {
  readonly eventId: string;
  readonly state: DeskStreamsState;
  readonly canManage: boolean;
  readonly onDone: (words: string) => Promise<void>;
  /** The court a match is on, when it has one: "Court 7". */
  readonly where: (matchId: string) => string | undefined;
}) {
  const { data } = state;
  const confirm = useConfirm();
  if (!data) return null;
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
    <>
      {data.reports.map((stream) => {
        const court = where(stream.matchId);
        return (
          <li
            className="ev-desk__need"
            data-reported-stream={stream.id}
            key={stream.id}
          >
            <span className="ev-desk__needwords">
              <strong>
                Reported stream{court ? ` on ${court}` : ""}: {stream.byline}
              </strong>
              <span className="ev-desk__quiet">
                {[
                  streamReportWords(stream),
                  streamHiddenWords(stream, data.setting),
                ]
                  .filter(Boolean)
                  .join(". ")}
                .
              </span>
            </span>
            <span className="ev-desk__row">
              <WatchStream stream={stream} />
              {canManage ? (
                <>
                  <Button
                    onClick={() => void resolve(stream, "keep")}
                    size="sm"
                    variant="ghost"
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
            </span>
          </li>
        );
      })}
      {confirm.dialog}
    </>
  );
}
