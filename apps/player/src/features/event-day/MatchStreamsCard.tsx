/**
 * "Watch" on an event match (STREAMS, docs/design/duna-live-streams.md): the
 * match's streams as the server lists them (the club first, Fan videos
 * last), one ready to play. Pressing play opens the stream in the system's
 * in-app browser; until then nothing is asked of the video service. A
 * signed-in person the server allows adds a stream by link, removes their
 * own and reports one. Sheets close with the shared close control.
 *
 * A camera in the Duna app plays its recording in Duna's own player
 * (`VideoPlayerModal`) when the server lets this person watch it; else its
 * byline says "Recording on its way" or "Recording kept private".
 *
 * "Record or stream with Duna" is not here: it belongs to the video work
 * (see CAPTURE_ENTRY_BUILT in ./streams-model.ts).
 */
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  AdaptiveSheet,
  Icon,
  Rise,
  StatusChip,
  Text,
  UpdatingLine,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import type { DunaApiClient } from "../../../mobile-api";
import { VideoPlayerModal, type VideoSummary } from "../../../video-studio";
import { SheetTopRow } from "../../shared/BackControl";
import { RouteFocusContext } from "../../app/ShellContext";
import { Card } from "../../app/ui";
import { PremiumDoor } from "../premium/PremiumDoor";
import { Button } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import {
  NO_LOCAL_CHANGES,
  REPORT_REASONS,
  addingAsWords,
  captureAnswerOf,
  captureState,
  captureWords,
  isOpenable,
  selectedStream,
  settingWords,
  streamCredit,
  streamName,
  streamOpen,
  streamStatusWords,
  streamsHeading,
  withLocalChanges,
  type CaptureState,
  type LocalStreamChanges,
  type MatchStream,
  type MatchStreams,
  type StreamReportReason,
} from "./streams-model";

type StreamsApi = DunaApiClient["player"]["live"]["streams"];
type Options = Awaited<ReturnType<StreamsApi["options"]["query"]>>;
type Check = Awaited<ReturnType<StreamsApi["checkLink"]["query"]>>;

const PRESSED = { opacity: 0.6 } as const;
const CHECK_AFTER_MS = 350;

const wordsOf = (reason: unknown, fallback: string) =>
  reason instanceof Error && reason.message ? reason.message : fallback;

export function MatchStreamsCard({
  matchId,
  streams,
  client,
  preview,
  refreshKey,
}: {
  readonly matchId: string;
  readonly streams: MatchStreams;
  /** The signed-in person's client; absent when signed out. */
  readonly client: DunaApiClient | undefined;
  readonly preview: boolean;
  /** Moves when the event moves: what this person may do is asked again. */
  readonly refreshKey: string | undefined;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [options, setOptions] = useState<Options>();
  // Coming back to the match (from the Premium screen, say) asks again.
  const focused = useContext(RouteFocusContext);
  const [local, setLocal] = useState<LocalStreamChanges>(NO_LOCAL_CHANGES);
  const [chosen, setChosen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [reporting, setReporting] = useState<MatchStream>();
  const [reported, setReported] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState<string>();
  // A Duna camera after play was pressed: the recording, or why there is none.
  const [camera, setCamera] = useState<{
    readonly streamId: string;
    readonly state: CaptureState | "opening";
    readonly video?: VideoSummary;
  }>();
  const [note, setNote] = useState<{
    readonly tone: "ok" | "warn";
    readonly text: string;
  }>();

  useEffect(() => {
    if (preview) {
      setOptions({
        setting: "on",
        relation: "participant",
        allowed: true,
        services: ["YouTube", "Vimeo", "Volleyball World", "AVP"],
        limits: {
          perMatch: 8,
          perPerson: 2,
          labelMaximum: 40,
          reportsToHide: 3,
        },
        mine: [],
        reported: [],
        moderator: false,
      });
      return;
    }
    if (!client) {
      setOptions(undefined);
      return;
    }
    let active = true;
    void client.player.live.streams.options
      .query({ matchId })
      .then((answer) => {
        if (!active) return;
        setOptions(answer);
        setReported((current) => [
          ...new Set([...current, ...answer.reported]),
        ]);
      })
      .catch(() => {
        // Watching still works; adding is simply not offered.
        if (active) setOptions(undefined);
      });
    return () => {
      active = false;
    };
  }, [client, focused, matchId, preview, refreshKey]);

  const items = useMemo(
    () =>
      streams.setting === "off" ? [] : withLocalChanges(streams.items, local),
    [streams, local],
  );
  const current = selectedStream(items, chosen);
  const mine = new Set([
    ...(options?.mine ?? []),
    ...local.added.map((stream) => stream.id),
  ]);
  const signedIn = preview || Boolean(client);

  if (streams.setting === "off") return null;
  // Nothing to watch and nothing this person can add: say nothing.
  if (items.length === 0 && !signedIn) return null;

  const play = (stream: MatchStream) => {
    const open = streamOpen(stream);
    if (open.kind !== "open" || !isOpenable(open.url)) return;
    haptics.confirmed(1);
    void WebBrowser.openBrowserAsync(open.url).catch((reason: unknown) => {
      report(reason, { event: "player.live.streams.open_failed" });
      setNote({ tone: "warn", text: "The stream could not open." });
    });
  };

  const playCamera = (stream: MatchStream, videoId: string) => {
    haptics.confirmed(1);
    if (!preview && !client) {
      setNote({
        tone: "warn",
        text: "Sign in to play this camera's recording.",
      });
      return;
    }
    if (preview || !client) {
      // Preview: the camera is filming, so its recording is on its way.
      setCamera({
        streamId: stream.id,
        state: captureState(stream.status, "refused"),
      });
      return;
    }
    setCamera({ streamId: stream.id, state: "opening" });
    void client.public.videoPlayback
      .query({ videoId, platform: "ios" })
      .then((playback) =>
        setCamera({
          streamId: stream.id,
          state: captureState(stream.status, "ready"),
          video: playback.video,
        }),
      )
      .catch((reason: unknown) =>
        setCamera({
          streamId: stream.id,
          state: captureState(stream.status, captureAnswerOf(reason)),
        }),
      );
  };

  const change = (kind: "remove" | "end", stream: MatchStream) => {
    if (busy) return;
    setBusy(`${kind}:${stream.id}`);
    setNote(undefined);
    const idempotencyKey = Crypto.randomUUID();
    const done = () => {
      setLocal((value) =>
        kind === "remove"
          ? { ...value, removed: [...value.removed, stream.id] }
          : { ...value, ended: [...value.ended, stream.id] },
      );
      haptics.confirmed(1);
      setNote({
        tone: "ok",
        text:
          kind === "remove"
            ? "Stream removed."
            : "Marked as ended. It stays here as a recording.",
      });
    };
    if (preview || !client) {
      done();
      setBusy(undefined);
      return;
    }
    const api = client.player.live.streams;
    void (
      kind === "remove"
        ? api.remove.mutate({ streamId: stream.id, idempotencyKey })
        : api.end.mutate({ streamId: stream.id, idempotencyKey })
    )
      .then(done)
      .catch((reason: unknown) => {
        setNote({
          tone: "warn",
          text: wordsOf(reason, "That didn't work. Nothing changed."),
        });
      })
      .finally(() => setBusy(undefined));
  };

  const open = current ? streamOpen(current) : undefined;
  const canChange = (stream: MatchStream) =>
    mine.has(stream.id) || options?.moderator === true;

  return (
    <Card testID="match-streams">
      <View style={styles.head}>
        <Text accessibilityRole="header" variant="phone-heading">
          Watch
        </Text>
        {items.length > 1 ? (
          <Text tone="text-2" variant="phone-meta">
            {streamsHeading(items.length)}
          </Text>
        ) : null}
      </View>

      {current && open ? (
        <Rise>
          <View style={{ gap: tokens.space["2"] }} testID="match-stream-now">
            <Text variant="phone-body" weight={600}>
              {streamName(current)}
            </Text>
            <View style={[styles.chips, { gap: tokens.space["2"] }]}>
              {current.fan ? (
                <StatusChip tone="neutral">Fan video</StatusChip>
              ) : null}
              {streamStatusWords(current.status) ? (
                <StatusChip tone="neutral">
                  {streamStatusWords(current.status) ?? ""}
                </StatusChip>
              ) : null}
              <Text
                style={styles.flex}
                testID="match-stream-credit"
                tone="text-2"
                variant="phone-meta"
              >
                {streamCredit(current)}
              </Text>
            </View>
            {open.kind === "open" ? (
              <>
                <Button
                  icon="media-play"
                  label={open.label}
                  onPress={() => play(current)}
                  testID="match-stream-play"
                />
                <Text tone="text-3" variant="phone-meta">
                  Opens here in the app when you press play. Nothing loads from{" "}
                  {current.service ?? "the service"} before that.
                </Text>
              </>
            ) : open.kind === "lost" ? (
              <Text
                testID="match-stream-lost"
                tone="text-2"
                variant="phone-meta"
              >
                {open.words}
              </Text>
            ) : camera?.streamId === current.id &&
              camera.state !== "opening" &&
              camera.state !== "play" ? (
              <View
                accessibilityLiveRegion="polite"
                style={{ gap: tokens.space["1"] }}
                testID={`match-stream-camera-${camera.state}`}
              >
                <Text variant="phone-body" weight={600}>
                  {captureWords(camera.state, current.status).title}
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  {captureWords(camera.state, current.status).note}
                </Text>
                {camera.state === "failed" ? (
                  <Button
                    kind="quiet"
                    label="Try again"
                    onPress={() => playCamera(current, open.videoId)}
                    testID="match-stream-camera-retry"
                  />
                ) : null}
              </View>
            ) : (
              <>
                <Button
                  busy={
                    camera?.streamId === current.id &&
                    camera.state === "opening"
                  }
                  icon="media-play"
                  label={open.label}
                  onPress={() => playCamera(current, open.videoId)}
                  testID="match-stream-play"
                />
                <Text tone="text-3" variant="phone-meta">
                  Filmed with the Duna app. Nothing loads until you press play.
                </Text>
              </>
            )}
            <View style={[styles.chips, { gap: tokens.space["2"] }]}>
              {canChange(current) && current.status !== "ended" ? (
                <Button
                  busy={busy === `end:${current.id}`}
                  kind="quiet"
                  label="Mark as ended"
                  onPress={() => change("end", current)}
                  testID="match-stream-end"
                />
              ) : null}
              {canChange(current) ? (
                <Button
                  busy={busy === `remove:${current.id}`}
                  icon="delete"
                  kind="quiet"
                  label={mine.has(current.id) ? "Remove my stream" : "Remove"}
                  onPress={() => change("remove", current)}
                  testID="match-stream-remove"
                />
              ) : null}
              {mine.has(current.id) ? null : reported.includes(current.id) ? (
                <Text
                  testID="match-stream-reported"
                  tone="text-2"
                  variant="phone-meta"
                >
                  Reported to the club
                </Text>
              ) : signedIn ? (
                <Button
                  icon="alert"
                  kind="quiet"
                  label="Report this stream"
                  onPress={() => setReporting(current)}
                  testID="match-stream-report"
                />
              ) : null}
            </View>
          </View>
        </Rise>
      ) : (
        <Text testID="match-streams-empty" tone="text-2" variant="phone-body">
          No one is filming this match yet.
        </Text>
      )}

      {items.length > 1 ? (
        <View
          accessibilityLabel="Streams of this match"
          style={{ gap: tokens.space["2"] }}
        >
          {items.map((stream) => {
            const selected = stream.id === current?.id;
            return (
              <Pressable
                accessibilityLabel={`${streamName(stream)}. ${streamCredit(stream)}${streamStatusWords(stream.status) ? `. ${streamStatusWords(stream.status)}` : ""}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                key={stream.id}
                onPress={() => {
                  haptics.confirmed(0);
                  setChosen(stream.id);
                }}
                style={({ pressed }) => [
                  styles.option,
                  {
                    gap: tokens.space["3"],
                    padding: tokens.space["3"],
                    borderRadius: tokens.radius.lg,
                    borderColor: selected ? colors.text : colors.line,
                    backgroundColor: colors.surface,
                  },
                  pressed ? PRESSED : null,
                ]}
                testID={`match-stream-${stream.id}`}
              >
                <Icon name="film" size="control" />
                <View style={styles.flex}>
                  <Text variant="phone-body" weight={600}>
                    {streamName(stream)}
                  </Text>
                  <Text tone="text-2" variant="phone-meta">
                    {streamCredit(stream)}
                  </Text>
                </View>
                {streamStatusWords(stream.status) ? (
                  <StatusChip tone="neutral">
                    {streamStatusWords(stream.status) ?? ""}
                  </StatusChip>
                ) : stream.fan ? (
                  <StatusChip tone="neutral">Fan video</StatusChip>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {note ? (
        <Text
          accessibilityLiveRegion="polite"
          testID="match-streams-note"
          tone={note.tone === "ok" ? "positive" : "danger"}
          variant="phone-meta"
        >
          {note.text}
        </Text>
      ) : null}

      {options?.allowed ? (
        <Button
          icon="plus"
          kind="quiet"
          label="Add a stream by link"
          onPress={() => setAdding(true)}
          testID="match-stream-add"
        />
      ) : options?.message ? (
        <>
          <Text
            testID="match-stream-refusal"
            tone="text-2"
            variant="phone-meta"
          >
            {options.message}
          </Text>
          {options.refusal === "premium_required" ? (
            <PremiumDoor reason="stream" testID="match-stream-premium" />
          ) : null}
        </>
      ) : !signedIn ? (
        <Text tone="text-2" variant="phone-meta">
          Sign in to add a stream or report one.
        </Text>
      ) : null}
      <Text tone="text-3" variant="phone-meta">
        {settingWords(streams.setting)}
      </Text>

      {options ? (
        <AddStreamSheet
          client={client}
          matchId={matchId}
          onAdded={(stream) => {
            setLocal((value) => ({
              ...value,
              added: [...value.added, stream],
            }));
            setChosen(stream.id);
            setNote({ tone: "ok", text: "Stream added to this match." });
          }}
          onClose={() => setAdding(false)}
          options={options}
          preview={preview}
          visible={adding}
        />
      ) : null}
      {client && camera?.state === "play" && camera.video ? (
        <VideoPlayerModal
          client={client}
          onClose={() => setCamera(undefined)}
          video={camera.video}
        />
      ) : null}
      <ReportSheet
        client={client}
        onClose={() => setReporting(undefined)}
        onReported={(id) => {
          setReported((value) => [...value, id]);
          setNote({ tone: "ok", text: "Thanks, the club will look." });
        }}
        preview={preview}
        stream={reporting}
      />
    </Card>
  );
}

function AddStreamSheet({
  visible,
  onClose,
  matchId,
  options,
  client,
  preview,
  onAdded,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly matchId: string;
  readonly options: Options;
  readonly client: DunaApiClient | undefined;
  readonly preview: boolean;
  readonly onAdded: (stream: MatchStream) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [check, setCheck] = useState<Check>();
  const [checking, setChecking] = useState(false);
  const [refusal, setRefusal] = useState<string>();
  const [saving, setSaving] = useState(false);
  const key = useRef(Crypto.randomUUID());
  const typed = url.trim();

  // "Is this link accepted?" a moment after typing stops. The newest wins.
  useEffect(() => {
    setRefusal(undefined);
    setCheck(undefined);
    if (!typed || !visible) {
      setChecking(false);
      return;
    }
    let stale = false;
    setChecking(true);
    const timer = setTimeout(() => {
      const answer: Promise<Check> =
        preview || !client
          ? Promise.resolve(
              /^https:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com)\//.test(
                typed,
              )
                ? { accepted: true, service: "YouTube", mode: "embed" }
                : {
                    accepted: false,
                    refusal: "link_refused",
                    message: `Links from that site aren't accepted. Links from ${options.services.join(", ")} are accepted.`,
                    services: options.services,
                  },
            )
          : client.player.live.streams.checkLink.query({ matchId, url: typed });
      void answer
        .then((value) => {
          if (!stale) setCheck(value);
        })
        .catch((reason: unknown) => {
          if (!stale)
            setRefusal(wordsOf(reason, "The link could not be checked."));
        })
        .finally(() => {
          if (!stale) setChecking(false);
        });
    }, CHECK_AFTER_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [client, matchId, options.services, preview, typed, visible]);

  const close = () => {
    setUrl("");
    setLabel("");
    setCheck(undefined);
    setRefusal(undefined);
    key.current = Crypto.randomUUID();
    onClose();
  };

  const accepted = !checking && check?.accepted === true;
  const why =
    refusal ?? (!checking && check && !check.accepted ? check.message : null);

  const add = () => {
    if (!accepted || saving) return;
    setSaving(true);
    const answer =
      preview || !client
        ? Promise.resolve({
            added: true as const,
            stream: {
              id: `pv-${key.current}`,
              matchId,
              source: "link" as const,
              relation: options.relation,
              fan: options.relation === "fan",
              invited: false,
              byline: "From Mara L. (playing)",
              service: "YouTube",
              ...(label.trim() ? { label: label.trim() } : {}),
              status: "live" as const,
              addedAt: new Date().toISOString(),
              play: { mode: "open-outside" as const, url: typed },
            },
          })
        : client.player.live.streams.add.mutate({
            matchId,
            source: { kind: "link", url: typed },
            ...(label.trim() ? { label: label.trim() } : {}),
            confirmed: true,
            idempotencyKey: key.current,
          });
    void answer
      .then((value) => {
        if (!value.added) {
          // Refused in the server's words; a new try is a new request.
          key.current = Crypto.randomUUID();
          setRefusal(value.message);
          return;
        }
        haptics.confirmed(1);
        onAdded(value.stream);
        close();
      })
      .catch((reason: unknown) => {
        setRefusal(wordsOf(reason, "That didn't work. Nothing was added."));
      })
      .finally(() => setSaving(false));
  };

  const input = {
    backgroundColor: colors["surface-sunken"],
    borderRadius: tokens.radius.lg,
    paddingHorizontal: tokens.space["3"],
  };
  return (
    <AdaptiveSheet
      accessibilityLabel="Add a stream"
      kind="dialog"
      onClose={close}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["3"],
        }}
        keyboardShouldPersistTaps="handled"
        testID="stream-add-sheet"
      >
        <SheetTopRow onClose={close} title="Add a stream" />
        <Text tone="text-2" variant="phone-body">
          Paste the link to a stream or a video of this match. Duna only links
          to it: the video stays with the service it is on.
        </Text>
        <DunaTextInput
          accessibilityLabel="Stream link"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          maxLength={2048}
          onChangeText={setUrl}
          placeholder="https://"
          style={[styles.input, input]}
          testID="stream-link-input"
          value={url}
        />
        <UpdatingLine active={checking} label="Checking the link" />
        {accepted && check?.accepted ? (
          <Text
            testID="stream-link-accepted"
            tone="positive"
            variant="phone-meta"
          >
            {check.service} link accepted.{" "}
            {check.mode === "embed"
              ? "It plays from the match."
              : `It opens on ${check.service}.`}
          </Text>
        ) : why ? (
          <Text
            accessibilityLiveRegion="polite"
            testID="stream-link-refused"
            tone="danger"
            variant="phone-meta"
          >
            {why}
          </Text>
        ) : (
          <Text tone="text-3" variant="phone-meta">
            Accepted: {options.services.join(", ")}.
          </Text>
        )}
        <DunaTextInput
          accessibilityLabel="Label, optional"
          maxLength={options.limits.labelMaximum}
          onChangeText={setLabel}
          placeholder="Label, for example Baseline (optional)"
          style={[styles.input, input]}
          testID="stream-label-input"
          value={label}
        />
        <Text tone="text-2" variant="phone-meta">
          {addingAsWords(options.relation)} The club can remove any stream.
        </Text>
        <Button
          busy={saving}
          disabled={!accepted}
          icon="plus"
          label="Add stream"
          onPress={add}
          testID="stream-add-confirm"
        />
      </ScrollView>
    </AdaptiveSheet>
  );
}

function ReportSheet({
  stream,
  onClose,
  onReported,
  client,
  preview,
}: {
  readonly stream: MatchStream | undefined;
  readonly onClose: () => void;
  readonly onReported: (streamId: string) => void;
  readonly client: DunaApiClient | undefined;
  readonly preview: boolean;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [reason, setReason] = useState<StreamReportReason>("not_this_match");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string>();
  const send = () => {
    if (!stream || sending) return;
    setSending(true);
    setFailure(undefined);
    const answer =
      preview || !client
        ? Promise.resolve({ reported: true, hidden: false })
        : client.player.live.streams.report.mutate({
            streamId: stream.id,
            reason,
            idempotencyKey: Crypto.randomUUID(),
          });
    void answer
      .then(() => {
        haptics.confirmed(1);
        onReported(stream.id);
        onClose();
      })
      .catch((error: unknown) => {
        setFailure(wordsOf(error, "The report could not be sent."));
      })
      .finally(() => setSending(false));
  };
  return (
    <AdaptiveSheet
      accessibilityLabel="Report this stream"
      kind="dialog"
      onClose={onClose}
      visible={stream !== undefined}
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["3"],
        }}
        testID="stream-report-sheet"
      >
        <SheetTopRow onClose={onClose} title="Report this stream" />
        <Text tone="text-2" variant="phone-body">
          The club running this event sees your report and decides. If several
          people report a stream it is hidden until the club has looked.
        </Text>
        <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
          {REPORT_REASONS.map((option) => {
            const selected = option.value === reason;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                key={option.value}
                onPress={() => {
                  haptics.confirmed(0);
                  setReason(option.value);
                }}
                style={({ pressed }) => [
                  styles.option,
                  {
                    gap: tokens.space["3"],
                    padding: tokens.space["3"],
                    borderRadius: tokens.radius.lg,
                    borderColor: selected ? colors.text : colors.line,
                    backgroundColor: colors.surface,
                  },
                  pressed ? PRESSED : null,
                ]}
                testID={`stream-report-${option.value}`}
              >
                <Icon name={selected ? "check" : "minus"} size="control" />
                <Text style={styles.flex} variant="phone-body">
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {failure ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="danger"
            variant="phone-meta"
          >
            {failure}
          </Text>
        ) : null}
        <Button
          busy={sending}
          label="Send report"
          onPress={send}
          testID="stream-report-send"
        />
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  option: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    borderWidth: 1,
  },
  input: { minHeight: 56 },
});
