/**
 * Streams on the event's matches (docs/design/duna-live-streams.md): every
 * match's streams with who added each, the reported ones waiting for the
 * desk, who may add streams at this event, the club's own stream by link
 * and a camera code that puts a second phone on a match. Staff who do not
 * moderate (a coach, a scorekeeper, an accountant) read the same list and
 * add a stream by link as the club, with no other control. Every change is
 * confirmed by a person, and the server refuses what a role may not do in
 * its own words.
 */
import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { Pressable, Share, View } from "react-native";
import {
  BackControl,
  EmptyState,
  Icon,
  Rise,
  StatusChip,
  Text,
  UpdatingLine,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { QrCode } from "@duna/ui/native/identity";
import { report } from "@duna/observability";
import { dunaWebUrl } from "../../../../mobile-api";
import { useProRuntime } from "../../../../runtime";
import { peekDevParam } from "../../dev/dev-params";
import { ConfirmSheet } from "../../session/ConfirmSheet";
import { ActionButton, Notice } from "../../session/parts";
import { ChoiceChips } from "../parts";
import type { LiveDesk } from "../types";
import { COPY } from "./event-model";
import {
  PREVIEW_JOIN_SECRET,
  previewAdd,
  previewKeep,
  previewNoStreams,
  previewRemove,
  previewSetting,
  previewStreams,
  previewToken,
  previewTokens,
} from "./preview-streams";
import {
  EventSheet,
  Label,
  Panel,
  PressRow,
  ReadStates,
  WordsField,
  classifyRead,
  refusalOf,
  useRead,
  useRefusable,
} from "./sheet-parts";
import {
  SETTING_OPTIONS,
  STREAM_COPY,
  cameraLink,
  codeState,
  codeUses,
  linkWorthChecking,
  matchChoices,
  matchTitle,
  reportState,
  reportWords,
  settingChangeWords,
  settingWords,
  streamChips,
  streamCredit,
  streamName,
  streamsCount,
  type DeskStream,
  type JoinToken,
  type JoinTokens,
  type LinkCheck,
  type StreamSetting,
  type StreamsAnswer,
} from "./streams-model";

type View_ =
  | { readonly kind: "home" }
  | { readonly kind: "pick"; readonly purpose: "add" | "code" }
  | { readonly kind: "add"; readonly matchId: string }
  | { readonly kind: "code"; readonly matchId: string };

interface MadeCode {
  readonly token: JoinToken;
  readonly secret: string;
}

type Pending =
  | { readonly kind: "remove"; readonly stream: DeskStream }
  | { readonly kind: "keep"; readonly stream: DeskStream }
  | { readonly kind: "setting"; readonly to: StreamSetting }
  | { readonly kind: "withdraw"; readonly token: JoinToken };

const HOME: View_ = { kind: "home" };
const CHECK_AFTER_MS = 350;

export function StreamsSheet({
  desk,
  visible,
  onClose,
  onChanged,
  manage,
  add = manage,
  focusMatchId,
}: {
  readonly desk: LiveDesk;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onChanged: (note: string) => void;
  /** Whether this person moderates streams (`streamActions().manage`). */
  readonly manage: boolean;
  /** Whether this person adds a stream by link (`streamActions().add`). */
  readonly add?: boolean;
  /** Opened from one court: only that match, and no match to choose. */
  readonly focusMatchId?: string;
}) {
  const { client, mode } = useProRuntime();
  const { tokens } = useTheme();
  const preview = mode === "preview";
  const sessionId = desk.event.id;
  const [view, setView] = useState<View_>(HOME);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState<string>();
  // A code's secret is answered once: it is kept here, in memory, only
  // while this sheet is open.
  const [made, setMade] = useState<MadeCode>();
  const [codesKey, setCodesKey] = useState(0);
  const refusable = useRefusable();

  useEffect(() => {
    if (!visible) {
      setMade(undefined);
      return;
    }
    setPending(null);
    setNote(undefined);
    refusable.clear();
    // Preview builds: a dev link opens one view for a screenshot.
    const asked = preview ? peekDevParam("streams") : undefined;
    const matchId = focusMatchId ?? peekDevParam("match") ?? "pv-m1";
    setView(
      (manage || add) && asked === "add"
        ? { kind: "add", matchId }
        : manage && asked === "code"
          ? { kind: "code", matchId }
          : manage && asked === "pick"
            ? { kind: "pick", purpose: "code" }
            : HOME,
    );
    // Reset once each time the sheet opens.
  }, [visible]);

  // Preview builds: the example list with the changes made in this sheet.
  const held = useRef<StreamsAnswer | undefined>(undefined);
  const read = useRead<StreamsAnswer>(
    visible,
    `${sessionId}:${desk.version}`,
    async () =>
      preview || !client
        ? peekDevParam("streams") === "empty"
          ? previewNoStreams(Date.now())
          : (held.current ?? previewStreams(Date.now()))
        : client.operator.live.streams.query({ sessionId }),
    "pro.live.event.streams.load-failed",
  );

  held.current = read.data;

  const said = (words: string) => {
    setNote(words);
    onChanged(words);
  };
  const start = (purpose: "add" | "code") => {
    setNote(undefined);
    refusable.clear();
    setView(
      focusMatchId
        ? { kind: purpose, matchId: focusMatchId }
        : { kind: "pick", purpose },
    );
  };
  const choices = matchChoices(desk);
  const title =
    view.kind === "add"
      ? STREAM_COPY.addByLink
      : view.kind === "code"
        ? "Camera code"
        : view.kind === "pick"
          ? "Choose a match"
          : STREAM_COPY.row.title;

  const confirm = pending ? confirmWords(pending) : null;
  return (
    <>
      <EventSheet
        onClose={onClose}
        testID="event-streams-sheet"
        title={title}
        visible={visible && !pending}
      >
        {view.kind === "home" ? null : (
          <BackControl
            onPress={() => setView(HOME)}
            testID="streams-back"
            to={STREAM_COPY.row.title}
          />
        )}
        {view.kind === "pick" ? (
          <View style={{ gap: tokens.space["2"] }} testID="streams-pick">
            <Text tone="text-2" variant="phone-body">
              {view.purpose === "add"
                ? STREAM_COPY.pickAdd
                : STREAM_COPY.pickCode}
            </Text>
            {choices.length === 0 ? (
              <EmptyState compact title={STREAM_COPY.noMatches} />
            ) : null}
            {choices.map((choice) => (
              <PressRow
                icon="court"
                key={choice.matchId}
                onPress={() =>
                  setView({ kind: view.purpose, matchId: choice.matchId })
                }
                testID={`streams-pick-${choice.matchId}`}
                text={choice.text}
                title={choice.title}
              />
            ))}
          </View>
        ) : view.kind === "add" ? (
          <AddByLink
            desk={desk}
            matchId={view.matchId}
            moderates={manage}
            onAdded={(input) => {
              if (preview && read.data)
                read.set(previewAdd(read.data, input, Date.now()));
              else read.reload();
              setView(HOME);
              said(preview ? COPY.preview : "Stream added to the match.");
            }}
            services={read.data?.services ?? []}
            labelMaximum={read.data?.limits.labelMaximum ?? 40}
          />
        ) : view.kind === "code" && manage ? (
          <CameraCode
            desk={desk}
            made={made?.token.matchId === view.matchId ? made : undefined}
            matchId={view.matchId}
            onMade={setMade}
            onWithdraw={(token) => setPending({ kind: "withdraw", token })}
            refreshKey={codesKey}
            visible={visible && !pending}
          />
        ) : (
          <ReadStates
            label="Loading the streams"
            preview={preview}
            read={read}
            what="this event's streams"
          >
            {(answer) => (
              <Home
                add={add}
                answer={answer}
                desk={desk}
                focusMatchId={focusMatchId}
                manage={manage}
                note={note}
                onAsk={setPending}
                onStart={start}
                refused={refusable.notice}
              />
            )}
          </ReadStates>
        )}
      </EventSheet>
      {pending && confirm ? (
        <ConfirmSheet
          description={confirm.description}
          destructive={confirm.destructive}
          event="pro.live.event.streams.change-failed"
          onClose={() => setPending(null)}
          onDone={() => {
            if (!refusable.succeeded()) return;
            if (pending.kind === "withdraw") {
              if (made?.token.id === pending.token.id) setMade(undefined);
              setCodesKey((value) => value + 1);
            }
            said(preview ? COPY.preview : confirm.done);
          }}
          perform={(idempotencyKey) =>
            refusable.attempt(async () => {
              if (preview || !client) {
                if (!read.data) return;
                if (pending.kind === "remove")
                  read.set(previewRemove(read.data, pending.stream.id));
                else if (pending.kind === "keep")
                  read.set(previewKeep(read.data, pending.stream.id));
                else if (pending.kind === "setting")
                  read.set(previewSetting(read.data, pending.to));
                return;
              }
              const live = client.operator.live;
              if (pending.kind === "remove") {
                // A reported stream is removed through its reports, so they close with it.
                if (pending.stream.reports.open > 0)
                  await live.resolveStreamReports.mutate({
                    streamId: pending.stream.id,
                    decision: "remove",
                    confirmed: true,
                    idempotencyKey,
                  });
                else
                  await live.removeStream.mutate({
                    streamId: pending.stream.id,
                    confirmed: true,
                    idempotencyKey,
                  });
              } else if (pending.kind === "keep") {
                await live.resolveStreamReports.mutate({
                  streamId: pending.stream.id,
                  decision: "keep",
                  confirmed: true,
                  idempotencyKey,
                });
              } else if (pending.kind === "setting") {
                await live.setCommunityStreams.mutate({
                  sessionId,
                  setting: pending.to,
                  confirmed: true,
                  idempotencyKey,
                });
              } else {
                await client.player.live.streams.revokeJoinToken.mutate({
                  tokenId: pending.token.id,
                  idempotencyKey,
                });
              }
              read.reload();
            }, read.reload)
          }
          rows={confirm.rows}
          testID="event-streams-confirm"
          tier={1}
          title={confirm.title}
          verb={confirm.verb}
          visible={visible}
        />
      ) : null}
    </>
  );
}

function confirmWords(pending: Pending): {
  readonly title: string;
  readonly description: string;
  readonly verb: string;
  readonly destructive: boolean;
  readonly done: string;
  readonly rows: { readonly label: string; readonly value: string }[];
} {
  switch (pending.kind) {
    case "remove":
      return {
        title: "Remove this stream?",
        description: STREAM_COPY.removeText,
        verb: "Remove stream",
        destructive: true,
        done: "Stream removed.",
        rows: [
          { label: "Stream", value: streamName(pending.stream) },
          { label: "Added by", value: pending.stream.addedBy.name },
        ],
      };
    case "keep":
      return {
        title: "Keep this stream?",
        description: STREAM_COPY.keepText,
        verb: "Keep stream",
        destructive: false,
        done: "Stream kept. It shows again.",
        rows: [
          { label: "Stream", value: streamName(pending.stream) },
          { label: "Reports", value: reportWords(pending.stream) },
        ],
      };
    case "setting": {
      const label =
        SETTING_OPTIONS.find((option) => option.value === pending.to)?.label ??
        "On";
      return {
        title: `Set streams to ${label}?`,
        description: settingChangeWords(pending.to),
        verb: `Set to ${label}`,
        destructive: pending.to === "off",
        done: `Streams are ${label.toLowerCase()} for this event.`,
        rows: [],
      };
    }
    case "withdraw":
      return {
        title: "Withdraw this camera code?",
        description: STREAM_COPY.withdrawText,
        verb: "Withdraw code",
        destructive: true,
        done: "Camera code withdrawn.",
        rows: [],
      };
  }
}

function Chips({ stream }: { readonly stream: DeskStream }) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        gap: tokens.space["2"],
      }}
    >
      {streamChips(stream).map((chip) => (
        <StatusChip key={chip.text} size="sm" tone={chip.tone}>
          {chip.text}
        </StatusChip>
      ))}
    </View>
  );
}

/** One stream: what it is, who added it, its state, and Remove for the desk. */
export function StreamLine({
  stream,
  onRemove,
}: {
  readonly stream: DeskStream;
  readonly onRemove?: () => void;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View
      accessibilityLabel={`${streamName(stream)}. ${streamCredit(stream)}. ${streamChips(
        stream,
      )
        .map((chip) => chip.text)
        .join(", ")}`}
      style={{ gap: tokens.space["2"] }}
      testID={`stream-${stream.id}`}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          gap: tokens.space["3"],
        }}
      >
        <View style={{ paddingTop: 2 }}>
          <Icon name="film" size="control" tone="text-2" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="phone-body" weight={600}>
            {streamName(stream)}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {streamCredit(stream)}
          </Text>
        </View>
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: tokens.space["2"],
        }}
      >
        <View style={{ flex: 1 }}>
          <Chips stream={stream} />
        </View>
        {onRemove ? (
          <Pressable
            accessibilityLabel={`Remove ${streamName(stream)}`}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              haptics.selection();
              onRemove();
            }}
            style={({ pressed }) => [
              {
                flexDirection: "row",
                alignItems: "center",
                gap: tokens.space["1"],
                minHeight: 48,
                paddingHorizontal: tokens.space["2"],
              },
              pressed ? { opacity: 0.72 } : null,
            ]}
            testID={`stream-remove-${stream.id}`}
          >
            <Icon name="delete" size="inline" tone="danger" />
            <Text tone="danger" variant="phone-meta" weight={600}>
              Remove
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Home({
  answer,
  desk,
  manage,
  add,
  focusMatchId,
  note,
  refused,
  onAsk,
  onStart,
}: {
  readonly answer: StreamsAnswer;
  readonly desk: LiveDesk;
  readonly manage: boolean;
  readonly add: boolean;
  readonly focusMatchId: string | undefined;
  readonly note: string | undefined;
  readonly refused: string | undefined;
  readonly onAsk: (pending: Pending) => void;
  readonly onStart: (purpose: "add" | "code") => void;
}) {
  const { tokens } = useTheme();
  const matches = focusMatchId
    ? answer.matches.filter((entry) => entry.matchId === focusMatchId)
    : answer.matches;
  const reports = focusMatchId
    ? answer.reports.filter((stream) => stream.matchId === focusMatchId)
    : answer.reports;
  const off = answer.setting === "off";
  return (
    <>
      {note ? (
        <Notice testID="streams-note" title={note} tone="positive" />
      ) : null}
      {refused ? (
        <Notice testID="streams-refused" title={refused} tone="warning" />
      ) : null}
      {manage ? null : (
        <Notice
          testID={add ? "streams-add-only" : "streams-read-only"}
          title={add ? STREAM_COPY.addOnly : STREAM_COPY.readOnly}
          tone="info"
        />
      )}

      {reports.length ? (
        <Rise>
          <View style={{ gap: tokens.space["2"] }} testID="streams-reports">
            <Label>{STREAM_COPY.reports}</Label>
            {reports.map((stream) => {
              const where = matchTitle(desk, stream.matchId);
              return (
                <Panel key={stream.id} testID={`stream-report-${stream.id}`}>
                  <Text tone="text-2" variant="phone-meta" weight={600}>
                    {where.title}
                  </Text>
                  <StreamLine stream={stream} />
                  <Text variant="phone-body">{reportWords(stream)}</Text>
                  <Text tone="text-2" variant="phone-meta">
                    {manage
                      ? reportState(stream, answer.limits.reportsToHide)
                      : stream.hidden
                        ? "Hidden from viewers until the desk decides."
                        : "Waiting for the desk to decide."}
                  </Text>
                  {manage ? (
                    <View
                      style={{ flexDirection: "row", gap: tokens.space["2"] }}
                    >
                      <ActionButton
                        icon="check"
                        label="Keep"
                        onPress={() => onAsk({ kind: "keep", stream })}
                        style={{ flex: 1 }}
                        testID={`stream-keep-${stream.id}`}
                      />
                      <ActionButton
                        icon="delete"
                        kind="danger"
                        label="Remove"
                        onPress={() => onAsk({ kind: "remove", stream })}
                        style={{ flex: 1 }}
                        testID={`stream-report-remove-${stream.id}`}
                      />
                    </View>
                  ) : null}
                </Panel>
              );
            })}
          </View>
        </Rise>
      ) : null}

      <View style={{ gap: tokens.space["2"] }} testID="streams-matches">
        <Label>{STREAM_COPY.matches}</Label>
        {matches.length === 0 ? (
          <EmptyState
            compact
            text={
              off
                ? settingWords("off")
                : manage
                  ? STREAM_COPY.emptyManage
                  : add
                    ? STREAM_COPY.emptyAdd
                    : STREAM_COPY.emptyRead
            }
            title={
              focusMatchId
                ? "No one is filming this match yet."
                : STREAM_COPY.empty
            }
          />
        ) : null}
        {matches.map((entry) => {
          const where = matchTitle(desk, entry.matchId);
          return (
            <Panel
              key={entry.matchId}
              testID={`streams-match-${entry.matchId}`}
            >
              <View style={{ gap: 2 }}>
                <Text variant="phone-body" weight={600}>
                  {where.title}
                </Text>
                {where.text ? (
                  <Text tone="text-2" variant="phone-meta">
                    {`${where.text} · ${streamsCount(entry.streams.length)}`}
                  </Text>
                ) : null}
              </View>
              {entry.streams.map((stream) => (
                <StreamLine
                  key={stream.id}
                  stream={stream}
                  {...(manage && stream.reports.open === 0
                    ? { onRemove: () => onAsk({ kind: "remove", stream }) }
                    : {})}
                />
              ))}
            </Panel>
          );
        })}
      </View>

      {(manage || add) && !off ? (
        <View style={{ gap: tokens.space["2"] }}>
          <ActionButton
            icon="plus"
            label={manage ? STREAM_COPY.addByLink : STREAM_COPY.addStream}
            onPress={() => onStart("add")}
            testID="streams-add"
          />
          {manage ? (
            <ActionButton
              icon="film"
              label={STREAM_COPY.cameraCode}
              onPress={() => onStart("code")}
              testID="streams-code"
            />
          ) : null}
        </View>
      ) : null}

      {focusMatchId ? null : (
        <View style={{ gap: tokens.space["2"] }} testID="streams-setting">
          <Label>{STREAM_COPY.setting}</Label>
          {manage ? (
            <ChoiceChips
              label={STREAM_COPY.setting}
              onChange={(to) => {
                if (to !== answer.setting) onAsk({ kind: "setting", to });
              }}
              options={SETTING_OPTIONS}
              testID="streams-setting-choice"
              value={answer.setting}
            />
          ) : null}
          <Text tone="text-2" variant="phone-meta">
            {settingWords(answer.setting)}
          </Text>
        </View>
      )}
    </>
  );
}

/** The club's own stream on one match, by link. The link is checked as it is typed. */
function AddByLink({
  desk,
  matchId,
  services,
  labelMaximum,
  moderates,
  onAdded,
}: {
  readonly desk: LiveDesk;
  readonly matchId: string;
  /**
   * A moderator adds through the desk (`operator.live.addClubStream`);
   * other staff through `player.live.streams.add`, where the server finds
   * them in the club's staff and adds "From the club" (`addRoute`).
   */
  readonly moderates: boolean;
  readonly services: readonly string[];
  readonly labelMaximum: number;
  readonly onAdded: (input: {
    readonly matchId: string;
    readonly url: string;
    readonly label?: string;
  }) => void;
}) {
  const { client, mode } = useProRuntime();
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const preview = mode === "preview";
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [check, setCheck] = useState<LinkCheck>();
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const key = useRef<string | null>(null);
  const where = matchTitle(desk, matchId);
  const typed = url.trim();

  // "Is this link accepted?" as it is pasted. The newest answer wins.
  useEffect(() => {
    setRefusal(undefined);
    setCheck(undefined);
    key.current = null;
    if (!linkWorthChecking(typed)) {
      setChecking(false);
      return;
    }
    let stale = false;
    setChecking(true);
    const timer = setTimeout(() => {
      const asked =
        preview || !client
          ? Promise.resolve<LinkCheck>(
              /youtube\.com|youtu\.be|vimeo\.com/i.test(typed)
                ? { accepted: true, service: "YouTube", mode: "embed" }
                : {
                    accepted: false,
                    refusal: "link_refused",
                    message: `That link isn't from a service Duna accepts. Accepted: ${services.join(", ")}.`,
                    services: [...services],
                  },
            )
          : client.player.live.streams.checkLink.query({ matchId, url: typed });
      asked
        .then((answer) => {
          if (stale) return;
          setCheck(answer);
          setChecking(false);
        })
        .catch(() => {
          // The add itself still answers; the check is a courtesy.
          if (!stale) setChecking(false);
        });
    }, CHECK_AFTER_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [typed, matchId, client, preview]);

  const refusedByCheck = check && !check.accepted ? check.message : undefined;
  const ready = linkWorthChecking(typed) && !checking && !refusedByCheck;
  const add = async () => {
    if (busy || !ready) return;
    const input = {
      matchId,
      url: typed,
      ...(label.trim() ? { label: label.trim() } : {}),
    };
    if (preview || !client) {
      onAdded(input);
      return;
    }
    key.current ??= Crypto.randomUUID();
    setBusy(true);
    setRefusal(undefined);
    try {
      const answer = moderates
        ? await client.operator.live.addClubStream.mutate({
            ...input,
            confirmed: true,
            idempotencyKey: key.current,
          })
        : await client.player.live.streams.add.mutate({
            matchId,
            source: { kind: "link", url: typed },
            ...(input.label ? { label: input.label } : {}),
            confirmed: true,
            idempotencyKey: key.current,
          });
      key.current = null;
      if (!answer.added) {
        haptics.refused();
        setRefusal(answer.message);
        return;
      }
      haptics.confirmed(1);
      onAdded(input);
    } catch (error) {
      haptics.refused();
      const refused = refusalOf(error);
      const failure = classifyRead(error, "pro.live.event.streams.add-failed");
      setRefusal(
        refused?.message ??
          (failure.kind === "offline"
            ? "No connection. Nothing was added."
            : failure.kind === "denied"
              ? "You don't have permission to add the club's stream."
              : [
                  failure.message ?? "That didn't work. Nothing was added.",
                  failure.reference
                    ? `Reference ${failure.reference}`
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(" ")),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: tokens.space["3"] }} testID="streams-add-form">
      <Panel>
        <Text variant="phone-body" weight={600}>
          {where.title}
        </Text>
        {where.text ? (
          <Text tone="text-2" variant="phone-meta">
            {where.text}
          </Text>
        ) : null}
      </Panel>
      <Text tone="text-2" variant="phone-body">
        {STREAM_COPY.addText}
      </Text>
      <WordsField
        label="Stream link"
        maxLength={2048}
        onChange={setUrl}
        placeholder="https://"
        testID="streams-add-link"
        value={url}
      />
      {checking ? <UpdatingLine label="Checking the link" /> : null}
      {check?.accepted ? (
        <Notice
          testID="streams-add-accepted"
          text={
            check.mode === "embed"
              ? "It plays on the match page."
              : `It opens on ${check.service}.`
          }
          title={`${check.service} link accepted`}
          tone="positive"
        />
      ) : null}
      {(refusal ?? refusedByCheck) ? (
        <Notice
          testID="streams-add-refused"
          title={refusal ?? refusedByCheck ?? ""}
          tone="warning"
        />
      ) : services.length && !check?.accepted ? (
        <Text tone="text-2" variant="phone-meta">
          {`Accepted: ${services.join(", ")}.`}
        </Text>
      ) : null}
      <WordsField
        label="Label (optional)"
        maxLength={labelMaximum}
        onChange={setLabel}
        placeholder="Where it is filmed from, for example Baseline"
        testID="streams-add-label"
        value={label}
      />
      <Text tone="text-2" variant="phone-meta">
        {moderates ? STREAM_COPY.addingAs : STREAM_COPY.addingAsStaff}
      </Text>
      <ActionButton
        busy={busy}
        disabled={!ready}
        icon="plus"
        kind="primary"
        label="Add stream"
        onPress={() => void add()}
        testID="streams-add-submit"
      />
    </View>
  );
}

/**
 * A camera code for one match: made when a person asks, shown once as a QR
 * code with its link to share, with when it stops working. The codes already
 * open are listed without their secret and can be withdrawn.
 */
function CameraCode({
  desk,
  matchId,
  visible,
  made,
  onMade,
  onWithdraw,
  refreshKey,
}: {
  readonly desk: LiveDesk;
  readonly matchId: string;
  readonly visible: boolean;
  readonly made: MadeCode | undefined;
  readonly onMade: (code: MadeCode) => void;
  readonly onWithdraw: (token: JoinToken) => void;
  readonly refreshKey: number;
}) {
  const { client, mode } = useProRuntime();
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const preview = mode === "preview";
  const where = matchTitle(desk, matchId);
  const timezone = desk.event.timezone;
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const [now, setNow] = useState(() => Date.now());
  const key = useRef<string | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const codes = useRead<JoinTokens>(
    visible,
    `${matchId}:${refreshKey}`,
    async () =>
      preview || !client
        ? previewTokens(matchId, Date.now())
        : client.player.live.streams.joinTokens.query({ matchId }),
    "pro.live.event.streams.codes-load-failed",
  );

  const make = async () => {
    if (busy) return;
    setRefusal(undefined);
    if (preview || !client) {
      onMade({
        token: previewToken(matchId, Date.now()),
        secret: PREVIEW_JOIN_SECRET,
      });
      return;
    }
    key.current ??= Crypto.randomUUID();
    setBusy(true);
    try {
      const answer = await client.player.live.streams.mintJoinToken.mutate({
        matchId,
        confirmed: true,
        idempotencyKey: key.current,
      });
      key.current = null;
      if (!answer.minted) {
        haptics.refused();
        setRefusal(answer.message);
      } else if (answer.token) {
        haptics.confirmed(1);
        onMade({ token: answer.joinToken, secret: answer.token });
        codes.reload();
      } else {
        // A repeat of a request already answered: the secret is not sent twice.
        setRefusal("That code was already shown once. Make a new one.");
        codes.reload();
      }
    } catch (error) {
      haptics.refused();
      const refused = refusalOf(error);
      const failure = classifyRead(error, "pro.live.event.streams.code-failed");
      setRefusal(
        refused?.message ??
          (failure.kind === "offline"
            ? "No connection. No code was made."
            : [
                failure.message ?? "That didn't work. No code was made.",
                failure.reference
                  ? `Reference ${failure.reference}`
                  : undefined,
              ]
                .filter(Boolean)
                .join(" ")),
      );
    } finally {
      setBusy(false);
    }
  };

  // Preview builds: a dev link shows the code made, for a screenshot.
  useEffect(() => {
    if (preview && peekDevParam("code") === "made") void make();
    // Once, on mount.
  }, []);

  const state = made ? codeState(made.token, timezone, now) : undefined;
  const link = made
    ? cameraLink({
        webUrl: dunaWebUrl,
        slug: desk.event.slug,
        matchId,
        joinToken: made.secret,
      })
    : undefined;
  const others = (codes.data?.items ?? []).filter(
    (token) => token.id !== made?.token.id,
  );
  const open = others.filter((token) => codeState(token, timezone, now).open);
  return (
    <View style={{ gap: tokens.space["3"] }} testID="streams-code-view">
      <Panel>
        <Text variant="phone-body" weight={600}>
          {where.title}
        </Text>
        {where.text ? (
          <Text tone="text-2" variant="phone-meta">
            {where.text}
          </Text>
        ) : null}
      </Panel>
      <Text tone="text-2" variant="phone-body">
        {STREAM_COPY.codeText}
      </Text>
      {refusal ? (
        <Notice testID="streams-code-refused" title={refusal} tone="warning" />
      ) : null}
      {made && state && link ? (
        <Rise>
          <View
            style={{ alignItems: "center", gap: tokens.space["3"] }}
            testID="streams-code-made"
          >
            {state.open ? (
              <QrCode
                label={`Camera code for ${where.title}`}
                size={224}
                value={link}
              />
            ) : null}
            <Text tabular variant="phone-body" weight={600}>
              {state.words}
            </Text>
            <Text
              style={{ textAlign: "center" }}
              tone="text-2"
              variant="phone-meta"
            >
              {state.open
                ? STREAM_COPY.codeOnce
                : "This code no longer works. Make a new one."}
            </Text>
            {state.open ? (
              <View style={{ alignSelf: "stretch", gap: tokens.space["2"] }}>
                <ActionButton
                  icon="upload"
                  kind="primary"
                  label="Share the link"
                  onPress={() =>
                    void Share.share({
                      message: `Film ${where.text || "this match"} as a second camera in Duna: ${link}`,
                      url: link,
                    }).catch((error: unknown) =>
                      report(error, {
                        event: "pro.live.event.streams.share-failed",
                      }),
                    )
                  }
                  testID="streams-code-share"
                />
                <ActionButton
                  icon="undo"
                  kind="danger"
                  label="Withdraw this code"
                  onPress={() => onWithdraw(made.token)}
                  testID="streams-code-withdraw-made"
                />
              </View>
            ) : null}
          </View>
        </Rise>
      ) : null}
      {made && state?.open ? null : (
        <ActionButton
          busy={busy}
          icon="film"
          kind="primary"
          label={made ? "Make a new code" : STREAM_COPY.cameraCode}
          onPress={() => void make()}
          testID="streams-code-make"
        />
      )}
      <View style={{ gap: tokens.space["2"] }} testID="streams-codes">
        <Label>Codes already open</Label>
        {codes.loading ? <UpdatingLine label="Loading the codes" /> : null}
        {codes.failure ? (
          <Text tone="text-2" variant="phone-meta">
            {codes.failure.kind === "offline"
              ? "No connection. The open codes can't be listed."
              : "The open codes could not be listed."}
          </Text>
        ) : null}
        {codes.data && open.length === 0 ? (
          <Text tone="text-2" variant="phone-meta">
            {STREAM_COPY.noCodes}
          </Text>
        ) : null}
        {open.map((token) => (
          <Panel key={token.id} testID={`streams-code-${token.id}`}>
            <Text tabular variant="phone-body" weight={600}>
              {codeState(token, timezone, now).words}
            </Text>
            <Text tone="text-2" variant="phone-meta">
              {`Made by ${token.mine ? "you" : token.mintedByName} · ${codeUses(token.uses)}`}
            </Text>
            <ActionButton
              icon="undo"
              label="Withdraw"
              onPress={() => onWithdraw(token)}
              testID={`streams-code-withdraw-${token.id}`}
            />
          </Panel>
        ))}
        <Text tone="text-2" variant="phone-meta">
          {`A code works for ${codes.data?.limits.minutes ?? 15} minutes. The picture of a code is shown only when it is made.`}
        </Text>
      </View>
    </View>
  );
}
