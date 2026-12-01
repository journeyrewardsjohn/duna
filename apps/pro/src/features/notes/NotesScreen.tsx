/**
 * Session notes (the whole-window route opened from a session, a person or
 * the calendar): speak or type what happened, edit the transcript and its
 * short summary, choose who can see it, save, and (for a shareable note)
 * share it with the chosen players after a second, explicit confirmation.
 *
 * - The draft is kept on this phone as it is typed or heard
 *   (`notes-model.ts`), so turning the phone, leaving the app, closing the
 *   window or a failed save never loses a word. It is cleared only when
 *   Duna has saved the note.
 * - Recording adds to what is already written; the transcript stays
 *   editable while Duna listens.
 * - Saving never sends anything. Sharing is its own confirmed step.
 */
import { AudioSession } from "@livekit/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { Room, RoomEvent, type TranscriptionSegment } from "livekit-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  Icon,
  LoadingState,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { DunaApiClient } from "../../../mobile-api";
import { useProRuntime } from "../../../runtime";
import { WindowBand } from "../../app/Band";
import { Card } from "../../app/ui";
import { Field, FormSection } from "../../shared/form";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { classifyFailure, type Failure } from "../session/failure";
import { ActionButton, Notice, PersonRow } from "../session/parts";
import {
  clock,
  clockWords,
  detectedPeople,
  draftKey,
  emptyDraft,
  hasWords,
  joinSpoken,
  namesLine,
  noteInput,
  parseDraft,
  saveIssue,
  serializeDraft,
  summarize,
  type NoteDraft,
  type Visibility,
} from "./notes-model";

type SessionDetail = Awaited<
  ReturnType<DunaApiClient["operator"]["sessionDetail"]["query"]>
>;
type RecorderPhase = "ready" | "connecting" | "listening";

const WIDE = 760;
const PAGE_WIDTH = 640;
const WIDE_PAGE_WIDTH = 1040;
const PRESSED = { opacity: 0.82 } as const;
const DRAFT_WRITE_MS = 400;

const ISSUE_WORDS = {
  empty: "Record or type a note before saving.",
  "no-recipient": "Choose at least one player for a note you plan to share.",
} as const;

function failureWords(
  failure: Failure,
  kept: string,
): { readonly title: string; readonly text: string } {
  switch (failure.kind) {
    case "offline":
      return { title: "No connection", text: kept };
    case "denied":
      return {
        title: "You don't have permission for this",
        text: failure.message ?? "Ask a director at your club.",
      };
    case "not-configured":
      return { title: "Not set up yet", text: kept };
    default:
      return {
        title: "That didn't work",
        text: [
          failure.message,
          kept,
          failure.reference ? `Reference ${failure.reference}` : undefined,
        ]
          .filter(Boolean)
          .join(" "),
      };
  }
}

/** One of the two answers to "Who can see it?": a radio with its meaning. */
function VisibilityChoice({
  icon,
  title,
  line,
  selected,
  onPress,
  testID,
}: {
  readonly icon: GlyphName;
  readonly title: string;
  readonly line: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={line}
      accessibilityLabel={title}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.choice,
        {
          gap: tokens.space["3"],
          padding: tokens.space["3"],
          borderRadius: tokens.radius.lg,
          borderColor: selected ? colors.action : colors.line,
          backgroundColor: selected ? colors["surface-sunken"] : colors.surface,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      <Icon name={icon} size="control" tone={selected ? "text" : "text-2"} />
      <View style={styles.grow}>
        <Text variant="phone-body" weight={600}>
          {title}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {line}
        </Text>
      </View>
      <View
        style={[
          styles.radio,
          { borderColor: selected ? colors.action : colors["line-strong"] },
        ]}
      >
        {selected ? (
          <View style={[styles.radioDot, { backgroundColor: colors.action }]} />
        ) : null}
      </View>
    </Pressable>
  );
}

export function NotesScreen({
  sessionId,
  initialPersonId,
  onClose,
  onSaved,
}: {
  readonly sessionId: string;
  readonly initialPersonId?: string;
  readonly onClose: () => void;
  readonly onSaved: () => Promise<void>;
}) {
  const { client, createSessionNoteRoom, mode } = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const { width } = usePane();

  const [detail, setDetail] = useState<SessionDetail>();
  const [loading, setLoading] = useState(mode === "live" && Boolean(client));
  const [loadFailure, setLoadFailure] = useState<Failure>();
  const [loadAttempt, setLoadAttempt] = useState(0);

  const [draft, setDraft] = useState<NoteDraft>(() =>
    emptyDraft(initialPersonId),
  );
  const [restored, setRestored] = useState(false);
  const [draftRead, setDraftRead] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const [phase, setPhase] = useState<RecorderPhase>("ready");
  const [elapsed, setElapsed] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string>();
  const roomRef = useRef<Room | undefined>(undefined);
  const segmentsRef = useRef(new Map<string, string>());
  /** The words in the transcript before the microphone's latest segments. */
  const beforeRef = useRef("");

  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<string>();
  const [saveFailure, setSaveFailure] = useState<Failure>();
  const saveKey = useRef<string | null>(null);
  const [savedNoteId, setSavedNoteId] = useState<string>();
  const [published, setPublished] = useState(false);
  const [confirmShare, setConfirmShare] = useState(false);

  // The session and its roster. A failure here never blocks typing.
  useEffect(() => {
    if (mode !== "live" || !client) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadFailure(undefined);
    void client.operator.sessionDetail
      .query({ sessionId })
      .then((next) => {
        if (active) setDetail(next);
      })
      .catch((reason: unknown) => {
        if (active)
          setLoadFailure(classifyFailure(reason, "pro.notes.session.load"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, mode, sessionId, loadAttempt]);

  // The draft kept on this phone: read once, then written as it changes.
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(draftKey(sessionId))
      .then((raw) => {
        const kept = parseDraft(raw);
        if (!active || !kept) return;
        // Words typed before the read finished win over the stored copy.
        if (hasWords(draftRef.current)) return;
        setDraft({
          ...kept,
          selectedIds: [
            ...new Set([
              ...kept.selectedIds,
              ...(initialPersonId ? [initialPersonId] : []),
            ]),
          ],
        });
        setRestored(true);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setDraftRead(true);
      });
    return () => {
      active = false;
    };
  }, [initialPersonId, sessionId]);

  const savedRef = useRef(false);
  const writeDraft = useCallback(() => {
    if (savedRef.current) return;
    const current = draftRef.current;
    const key = draftKey(sessionId);
    void (
      hasWords(current)
        ? AsyncStorage.setItem(key, serializeDraft(current, new Date()))
        : AsyncStorage.removeItem(key)
    ).catch(() => undefined);
  }, [sessionId]);

  useEffect(() => {
    if (!draftRead) return;
    const timer = setTimeout(writeDraft, DRAFT_WRITE_MS);
    return () => clearTimeout(timer);
  }, [draft, draftRead, writeDraft]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") writeDraft();
    });
    return () => {
      subscription.remove();
      writeDraft();
    };
  }, [writeDraft]);

  useEffect(() => {
    if (phase !== "listening") return;
    const interval = setInterval(() => setElapsed((value) => value + 1), 1_000);
    return () => clearInterval(interval);
  }, [phase]);

  useEffect(
    () => () => {
      const room = roomRef.current;
      roomRef.current = undefined;
      if (room) void room.disconnect();
      void AudioSession.stopAudioSession().catch(() => undefined);
    },
    [],
  );

  const edit = (patch: Partial<NoteDraft>) => {
    saveKey.current = null;
    setIssue(undefined);
    setSaveFailure(undefined);
    setDraft((current) => ({ ...current, ...patch }));
  };

  const attendees = useMemo(() => detail?.attendees ?? [], [detail]);
  const detectedIds = useMemo(
    () => detectedPeople(draft.transcript, attendees),
    [attendees, draft.transcript],
  );
  const recipientIds = useMemo(
    () => [...new Set([...draft.selectedIds, ...detectedIds])],
    [detectedIds, draft.selectedIds],
  );
  const recipientNames = useMemo(
    () =>
      attendees
        .filter((person) => recipientIds.includes(person.personId))
        .map((person) => person.displayName),
    [attendees, recipientIds],
  );

  const heard = () => {
    const next = joinSpoken(beforeRef.current, segmentsRef.current.values());
    if (next !== draftRef.current.transcript)
      edit({ transcript: next, recorded: true });
  };

  const stopRoom = async () => {
    const room = roomRef.current;
    roomRef.current = undefined;
    if (room) {
      await room.localParticipant
        .setMicrophoneEnabled(false)
        .catch(() => undefined);
      await room.disconnect().catch(() => undefined);
    }
    await AudioSession.stopAudioSession().catch(() => undefined);
  };

  const beginVoice = async () => {
    if (!createSessionNoteRoom) {
      setVoiceNotice(
        mode === "live"
          ? "Voice notes are not set up for your club yet. Type the note below."
          : "Preview does not record. Type the note below.",
      );
      return;
    }
    setPhase("connecting");
    setVoiceNotice(undefined);
    setElapsed(0);
    // What is already written stays; the recording is added after it.
    beforeRef.current = draftRef.current.transcript;
    segmentsRef.current.clear();
    try {
      const credentials = await createSessionNoteRoom(sessionId);
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      room.registerTextStreamHandler(
        "lk.transcription",
        (reader, participant) => {
          void reader.readAll().then((text) => {
            if (participant.identity !== room.localParticipant.identity) return;
            const attributes = reader.info.attributes ?? {};
            if (attributes["lk.transcription_final"] !== "true") return;
            const segmentId = attributes["lk.segment_id"] ?? reader.info.id;
            segmentsRef.current.set(segmentId, text.trim());
            heard();
          });
        },
      );
      room.on(
        RoomEvent.TranscriptionReceived,
        (segments: TranscriptionSegment[], participant) => {
          if (participant?.identity !== room.localParticipant.identity) return;
          for (const segment of segments) {
            if (segment.final)
              segmentsRef.current.set(segment.id, segment.text.trim());
          }
          heard();
        },
      );
      room.on(RoomEvent.Disconnected, () => {
        setPhase((value) => (value === "listening" ? "ready" : value));
      });
      await AudioSession.startAudioSession();
      await room.connect(credentials.serverUrl, credentials.participantToken);
      await room.localParticipant.setMicrophoneEnabled(true);
      setPhase("listening");
      haptics.selection();
      AccessibilityInfo.announceForAccessibility("Recording");
    } catch (reason) {
      await stopRoom();
      setPhase("ready");
      const failure = classifyFailure(reason, "pro.notes.voice.start");
      setVoiceNotice(
        failure.kind === "offline"
          ? "No connection, so recording could not start. Type the note below."
          : failure.kind === "not-configured"
            ? "Voice notes are not set up for your club yet. Type the note below."
            : `Recording could not start. Type the note below.${
                failure.reference ? ` Reference ${failure.reference}` : ""
              }`,
      );
    }
  };

  const finishVoice = async () => {
    await stopRoom();
    setPhase("ready");
    const current = draftRef.current;
    if (!current.summary.trim() && current.transcript.trim())
      edit({ summary: summarize(current.transcript) });
    haptics.confirmed(1);
    AccessibilityInfo.announceForAccessibility(
      "Recording finished. Your words are in the transcript.",
    );
  };

  const typeTranscript = (transcript: string) => {
    // Typing while Duna listens: later speech follows what is typed now.
    if (phase === "listening") {
      beforeRef.current = transcript;
      segmentsRef.current.clear();
    }
    edit({ transcript });
  };

  const save = async () => {
    if (busy) return;
    if (mode !== "live" || !client) {
      setIssue("Preview does not save notes. Your words stay on this phone.");
      return;
    }
    const problem = saveIssue(draft, recipientIds.length);
    if (problem) {
      haptics.refused();
      setIssue(ISSUE_WORDS[problem]);
      return;
    }
    saveKey.current ??= Crypto.randomUUID();
    setBusy(true);
    setIssue(undefined);
    setSaveFailure(undefined);
    try {
      const input = noteInput(sessionId, draft, recipientIds, saveKey.current);
      const result = await client.operator.createSessionNote.mutate(input);
      savedRef.current = true;
      saveKey.current = null;
      await AsyncStorage.removeItem(draftKey(sessionId)).catch(() => undefined);
      setDraft((current) => ({ ...current, summary: input.summary ?? "" }));
      setSavedNoteId(result.id);
      haptics.confirmed(1);
      void onSaved().catch(() => undefined);
    } catch (reason) {
      haptics.refused();
      writeDraft();
      setSaveFailure(classifyFailure(reason, "pro.notes.save"));
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (busy) return;
    // A tap on Close while recording ends the recording and keeps the words.
    if (phase !== "ready") {
      void finishVoice();
      return;
    }
    writeDraft();
    onClose();
  };

  const pad = {
    paddingLeft: insets.left + tokens.space["4"],
    paddingRight: insets.right + tokens.space["4"],
  };
  const sessionTitle = detail?.session.title;

  if (savedNoteId) {
    const shareable = draft.visibility === "player";
    return (
      <View
        style={[styles.fill, { backgroundColor: colors.ground }]}
        testID="notes-screen"
      >
        <WindowBand
          closeTestID="notes-close"
          line={sessionTitle}
          onClose={onClose}
          title="Session notes"
        />
        <ScrollView
          contentContainerStyle={[
            styles.page,
            pad,
            {
              gap: tokens.space["4"],
              paddingTop: tokens.space["5"],
              paddingBottom: insets.bottom + tokens.space["5"],
            },
          ]}
        >
          <Card testID="notes-saved">
            <View style={[styles.savedHead, { gap: tokens.space["3"] }]}>
              <Icon
                name={published ? "send" : "check"}
                size="nav"
                tone="positive"
              />
              <View style={styles.grow}>
                <Text accessibilityRole="header" variant="phone-heading">
                  {published
                    ? "Shared with players"
                    : shareable
                      ? "Saved. Nothing has been sent."
                      : "Private note saved"}
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  {published
                    ? `${namesLine(recipientNames) || "The chosen players"} can read the summary on their profile.`
                    : shareable
                      ? "Share it when you have read it through."
                      : "It stays with authorized club staff."}
                </Text>
              </View>
            </View>
            <Text selectable variant="phone-body">
              {draft.summary || draft.transcript}
            </Text>
          </Card>
          {shareable && !published ? (
            <>
              <ActionButton
                icon="send"
                kind="primary"
                label="Review and share"
                onPress={() => setConfirmShare(true)}
                testID="notes-share"
              />
              <ActionButton
                label="Keep as a draft"
                onPress={onClose}
                testID="notes-keep"
              />
            </>
          ) : (
            <ActionButton
              kind="primary"
              label="Done"
              onPress={onClose}
              testID="notes-done"
            />
          )}
        </ScrollView>
        <ConfirmSheet
          cancelLabel="Not yet"
          description="The summary goes to each chosen player's profile. Your full transcript stays with authorized staff."
          event="pro.notes.publish"
          onClose={() => setConfirmShare(false)}
          onDone={() => {
            setPublished(true);
            void onSaved().catch(() => undefined);
          }}
          perform={async (idempotencyKey) => {
            if (!client) throw new Error("Preview does not share notes.");
            await client.operator.publishSessionNote.mutate({
              noteId: savedNoteId,
              confirmed: true,
              idempotencyKey,
            });
          }}
          rows={[
            {
              label: recipientIds.length === 1 ? "Player" : "Players",
              value:
                namesLine(recipientNames) || `${recipientIds.length} chosen`,
            },
            { label: "They see", value: "The summary only" },
          ]}
          testID="notes-share-confirm"
          tier={2}
          title={`Share with ${recipientIds.length} ${
            recipientIds.length === 1 ? "player" : "players"
          }?`}
          verb="Share now"
          visible={confirmShare}
        />
      </View>
    );
  }

  const listening = phase === "listening";
  const recorder = (
    <Card testID="notes-recorder">
      <View style={[styles.recorderHead, { gap: tokens.space["3"] }]}>
        <Icon
          name={listening ? "record" : "microphone"}
          size="nav"
          tone={listening ? "danger" : "text-2"}
        />
        <View style={styles.grow}>
          <Text
            accessibilityLabel={
              listening ? `Recording, ${clockWords(elapsed)}` : undefined
            }
            accessibilityLiveRegion={listening ? "none" : "polite"}
            tabular
            variant="phone-body"
            weight={600}
          >
            {phase === "connecting"
              ? "Starting the microphone"
              : listening
                ? `Recording ${clock(elapsed)}`
                : draft.recorded
                  ? "Recording added to the transcript"
                  : "Speak your note"}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {listening
              ? "Talk through the session or one player at a time. You can type in the transcript as you go."
              : "Duna writes down what you say. Nothing is shared while you record."}
          </Text>
        </View>
      </View>
      {listening ? (
        <ActionButton
          kind="primary"
          label="Finish recording"
          onPress={() => void finishVoice()}
          testID="notes-record-stop"
        />
      ) : (
        <ActionButton
          busy={phase === "connecting"}
          icon="microphone"
          label={draft.recorded ? "Record more" : "Start recording"}
          onPress={() => void beginVoice()}
          testID="notes-record-start"
        />
      )}
      {voiceNotice ? (
        <Notice testID="notes-voice-notice" title={voiceNotice} tone="info" />
      ) : null}
    </Card>
  );

  const words = (
    <FormSection title="The note">
      <Field
        hint="What you said or typed. Staff only."
        label="Transcript"
        multiline
        onChangeText={typeTranscript}
        placeholder="Type the note here"
        scrollEnabled={false}
        testID="notes-transcript"
        value={draft.transcript}
      />
      <Field
        hint="The part a player reads if you share it. Duna drafts it from the transcript; edit it freely."
        label="Short summary"
        multiline
        onChangeText={(summary) => edit({ summary })}
        onFocus={() => {
          if (!draft.summary.trim() && draft.transcript.trim())
            edit({ summary: summarize(draft.transcript) });
        }}
        placeholder="A few sentences"
        scrollEnabled={false}
        testID="notes-summary"
        value={draft.summary}
      />
      <Field
        label="Title (optional)"
        onChangeText={(subject) => edit({ subject })}
        placeholder="Serve-receive follow-up"
        testID="notes-subject"
        value={draft.subject}
      />
    </FormSection>
  );

  const audience = (
    <FormSection
      line="Saving never sends a note. Sharing with players is a separate step you confirm."
      title="Who can see it?"
    >
      <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
        <VisibilityChoice
          icon="key"
          line="Authorized club staff only. Never sent to players."
          onPress={() => edit({ visibility: "private" satisfies Visibility })}
          selected={draft.visibility === "private"}
          testID="notes-visibility-private"
          title="Private coach note"
        />
        <VisibilityChoice
          icon="send"
          line="Saved privately first. You share it after reading it through."
          onPress={() => edit({ visibility: "player" satisfies Visibility })}
          selected={draft.visibility === "player"}
          testID="notes-visibility-player"
          title="To share with players"
        />
      </View>
    </FormSection>
  );

  const people =
    attendees.length > 0 ? (
      <FormSection
        line={
          draft.visibility === "private"
            ? "Optional. The note appears on these people's profiles for staff."
            : "The players who may receive it."
        }
        title={draft.visibility === "private" ? "About" : "Players"}
      >
        <View style={{ gap: tokens.space["1"] }}>
          {attendees.map((attendee) => {
            const detected = detectedIds.has(attendee.personId);
            const selected = recipientIds.includes(attendee.personId);
            const note = detected
              ? "Named in the transcript. Edit the transcript to remove."
              : attendee.attendanceStatus;
            return (
              <Pressable
                accessibilityHint={detected ? note : undefined}
                accessibilityLabel={attendee.displayName}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected, disabled: detected }}
                key={attendee.personId}
                onPress={() => {
                  if (detected) return;
                  haptics.selection();
                  edit({
                    selectedIds: draft.selectedIds.includes(attendee.personId)
                      ? draft.selectedIds.filter(
                          (id) => id !== attendee.personId,
                        )
                      : [...draft.selectedIds, attendee.personId],
                  });
                }}
                style={({ pressed }) => [
                  styles.personPress,
                  pressed && !detected ? PRESSED : null,
                ]}
                testID={`notes-person-${attendee.personId}`}
              >
                <PersonRow
                  name={attendee.displayName}
                  note={note}
                  trailing={
                    <View
                      style={[
                        styles.check,
                        {
                          borderColor: selected
                            ? colors.action
                            : colors["line-strong"],
                          backgroundColor: selected
                            ? colors.action
                            : "transparent",
                        },
                      ]}
                    >
                      {selected ? (
                        <Icon name="check" size="chip" tone="on-action" />
                      ) : null}
                    </View>
                  }
                />
              </Pressable>
            );
          })}
        </View>
      </FormSection>
    ) : null;

  const failed = saveFailure
    ? failureWords(saveFailure, "Your note is kept on this phone.")
    : undefined;
  const footer = (
    <View style={{ gap: tokens.space["3"] }}>
      {issue ? (
        <Notice testID="notes-issue" title={issue} tone="warning" />
      ) : null}
      {failed ? (
        <Notice
          action="Try again"
          onAction={() => void save()}
          testID="notes-save-failed"
          text={failed.text}
          title={failed.title}
          tone="danger"
        />
      ) : null}
      <ActionButton
        busy={busy}
        disabled={phase !== "ready"}
        hint={
          phase !== "ready" ? "Finish the recording before saving" : undefined
        }
        kind="primary"
        label="Save note"
        onPress={() => void save()}
        testID="notes-save"
      />
    </View>
  );

  const notices = (
    <>
      {mode !== "live" ? (
        <Notice
          text="You can try the screen. Nothing is saved to Duna."
          title="Preview"
          tone="info"
        />
      ) : null}
      {restored ? (
        <Notice
          action="Start over"
          onAction={() => {
            setRestored(false);
            beforeRef.current = "";
            segmentsRef.current.clear();
            edit(emptyDraft(initialPersonId));
          }}
          testID="notes-restored"
          text="This is the note you had not saved."
          title="Your words were kept"
          tone="info"
        />
      ) : null}
      {loadFailure ? (
        <Notice
          action="Try again"
          onAction={() => setLoadAttempt((value) => value + 1)}
          testID="notes-load-failed"
          text={
            failureWords(
              loadFailure,
              "You can still write the note; the roster shows once the session opens.",
            ).text
          }
          title={
            loadFailure.kind === "offline"
              ? "Offline. The roster could not be opened."
              : "The session could not be opened"
          }
          tone="warning"
        />
      ) : null}
    </>
  );

  const wide = width >= WIDE;
  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="notes-screen"
    >
      <WindowBand
        closeLabel={listening ? "Finish recording" : undefined}
        closeTestID="notes-close"
        line={sessionTitle}
        onClose={close}
        title="Session notes"
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.fill}
      >
        <ScrollView
          contentContainerStyle={[
            wide ? styles.widePage : styles.page,
            pad,
            {
              gap: tokens.space["4"],
              paddingTop: tokens.space["4"],
              paddingBottom: insets.bottom + tokens.space["5"],
            },
          ]}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          {notices}
          {wide ? (
            <View style={[styles.columns, { gap: tokens.space["5"] }]}>
              <View style={[styles.main, { gap: tokens.space["4"] }]}>
                {recorder}
                {words}
              </View>
              <View style={[styles.side, { gap: tokens.space["4"] }]}>
                {audience}
                <LoadingState
                  label="Opening the roster"
                  loading={loading}
                  skeleton="row"
                >
                  {people}
                </LoadingState>
                {footer}
              </View>
            </View>
          ) : (
            <>
              {recorder}
              {words}
              {audience}
              <LoadingState
                label="Opening the roster"
                loading={loading}
                skeleton="row"
              >
                {people}
              </LoadingState>
              {footer}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: 2 },
  page: { width: "100%", maxWidth: PAGE_WIDTH, alignSelf: "center" },
  widePage: { width: "100%", maxWidth: WIDE_PAGE_WIDTH, alignSelf: "center" },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  main: { flexGrow: 3, flexShrink: 1, flexBasis: 0 },
  side: { flexGrow: 2, flexShrink: 1, flexBasis: 0 },
  recorderHead: { flexDirection: "row", alignItems: "flex-start" },
  savedHead: { flexDirection: "row", alignItems: "flex-start" },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 64,
    borderWidth: 1,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  personPress: { minHeight: 56, justifyContent: "center" },
  check: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
