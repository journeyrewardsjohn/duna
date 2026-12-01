/**
 * Messages (the whole-window route): the club's conversations, one thread,
 * and a new conversation, mirroring the Player's Messages on the Duna
 * Design System. A phone shows one pane at a time; a wide window shows the
 * list beside the thread.
 *
 * - The club writes as itself. A message that reaches more than one person
 *   is read back and confirmed by a person before it goes.
 * - Words wait on this phone when there is no signal and are sent in order
 *   when it returns; a file cannot wait, so a failed upload keeps the words
 *   and the files in the composer.
 * - What is typed in a thread or in a new conversation stays while moving
 *   between panes.
 */
import {
  demoConversationDetail,
  demoMessagingInbox,
  type ConversationDetail,
  type ConversationMessage,
  type ConversationSummary,
  type MessagingInbox,
  type MessagingPrincipal,
  type OutboxItem,
  type SendMessageInput,
} from "@duna/messaging-client";
import { log } from "@duna/observability";
import * as Crypto from "expo-crypto";
import {
  Alert,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BackControl,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  OfflineState,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { createProMessagingOutbox } from "../../../messaging-outbox";
import {
  messagingNotificationsEnabled,
  registerMessagingNotifications,
} from "../../../messaging-notifications";
import { useProRuntime } from "../../../runtime";
import { Band, GlassIconButton, WindowBand } from "../../app/Band";
import { StatusChip } from "../../app/ui";
import { Avatar } from "../../shared/Avatar";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { classifyFailure, errorCode, type Failure } from "../session/failure";
import { Notice } from "../session/parts";
import {
  pickDocuments,
  pickPhotosOrVideos,
  uploadAttachments,
  type PickResult,
} from "./attachments";
import { NewConversation } from "./NewConversation";
import { Composer, ReadOnlyBar, ThreadRow, initialsOf } from "./ThreadParts";
import {
  SPECIFIC_PEOPLE,
  admitAttachments,
  buildAudiences,
  buildRelatedPeople,
  buildThreadItems,
  createInput,
  emptyNewDraft,
  listTimeLabel,
  newDraftReach,
  pendingLine,
  rowPreview,
  threadMeta,
  threadReach,
  type AudienceOption,
  type ChosenAttachment,
  type NewDraft,
} from "./messages-model";

const WIDE = 820;
const LIST_WIDTH = 380;
/** The demonstration club's id, used only when no club is loaded (preview). */
const PREVIEW_ORGANIZATION_ID = "37f7252f-e9c6-4bf9-8286-4d06eb4767ea";
const PRESSED = { opacity: 0.82 } as const;

interface ThreadCompose {
  readonly text: string;
  readonly files: readonly ChosenAttachment[];
}
const EMPTY_COMPOSE: ThreadCompose = { text: "", files: [] };

function failureWords(
  failure: Failure,
  kept: string,
): {
  readonly title: string;
  readonly text: string;
  readonly reference?: string;
} {
  switch (failure.kind) {
    case "offline":
      return { title: "No connection", text: kept };
    case "denied":
      return {
        title: "You don't have permission for this",
        text: failure.message ?? "Ask a director at your club.",
      };
    case "not-configured":
      return { title: "Messages are not set up yet", text: kept };
    default:
      return {
        title: "That didn't work",
        text: [failure.message, kept].filter(Boolean).join(" "),
        ...(failure.reference ? { reference: failure.reference } : {}),
      };
  }
}

function ConversationRow({
  conversation,
  selected,
  onPress,
}: {
  readonly conversation: ConversationSummary;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const unread = conversation.unreadCount;
  const preview = rowPreview(conversation);
  const context =
    conversation.context?.label ??
    `${conversation.participants.length} ${conversation.participants.length === 1 ? "person" : "people"}`;
  const time = conversation.lastMessage
    ? listTimeLabel(conversation.lastMessage.createdAt, new Date())
    : "";
  return (
    <Pressable
      accessibilityLabel={[
        conversation.title,
        unread ? `${unread} unread` : undefined,
        preview,
        time,
        context,
        conversation.safety.minorPresent ? "Guardians are copied" : undefined,
      ]
        .filter(Boolean)
        .join(". ")}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.conversation,
        {
          gap: tokens.space["3"],
          padding: tokens.space["3"],
          borderRadius: tokens.radius.xl,
          borderColor: selected ? colors.action : colors.line,
          backgroundColor: selected ? colors["surface-sunken"] : colors.surface,
        },
        pressed ? PRESSED : null,
      ]}
      testID={`conversation-${conversation.id}`}
    >
      <Avatar
        id={conversation.id}
        initials={initialsOf(conversation.title)}
        size={44}
      />
      <View style={[styles.grow, { gap: tokens.space["1"] }]}>
        <View style={[styles.between, { gap: tokens.space["2"] }]}>
          <Text style={styles.grow} variant="phone-body" weight={600}>
            {conversation.title}
          </Text>
          <Text tabular tone="text-2" variant="micro">
            {time}
          </Text>
        </View>
        <Text
          numberOfLines={2}
          tone={unread ? "text" : "text-2"}
          variant="phone-meta"
          weight={unread ? 600 : 400}
        >
          {preview}
        </Text>
        <View style={[styles.chips, { gap: tokens.space["2"] }]}>
          <Text style={styles.shrink} tone="text-2" variant="micro">
            {context}
          </Text>
          {conversation.safety.minorPresent ? (
            <StatusChip icon="junior-guardian" label="Guardians copied" />
          ) : null}
        </View>
      </View>
      {unread > 0 ? (
        <View style={[styles.unread, { backgroundColor: colors.action }]}>
          <Text
            maxFontSizeMultiplier={1.4}
            tabular
            tone="on-action"
            variant="micro"
            weight={600}
          >
            {unread > 99 ? "99+" : String(unread)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function MessagesScreen({
  initialAudienceKey,
  initialConversationId,
  initialPersonId,
  onClose,
}: {
  readonly initialAudienceKey?: string;
  readonly initialConversationId?: string;
  readonly initialPersonId?: string;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const { width } = usePane();
  const wide = width >= WIDE;
  const runtime = useProRuntime();
  const live = runtime.mode === "live" && Boolean(runtime.client);
  const organization = runtime.dashboard?.organization;
  const organizationId = organization?.id ?? PREVIEW_ORGANIZATION_ID;
  const me = useMemo<MessagingPrincipal>(
    () => ({
      type: "organization",
      id: organizationId,
      displayName: organization?.name ?? "Duna Beach Club",
    }),
    [organization?.name, organizationId],
  );
  const outbox = useMemo(
    () => createProMessagingOutbox(organizationId),
    [organizationId],
  );

  const [inbox, setInbox] = useState<MessagingInbox>();
  const [selectedId, setSelectedId] = useState<string>();
  const [detail, setDetail] = useState<ConversationDetail>();
  const [pending, setPending] = useState<readonly OutboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [syncFailure, setSyncFailure] = useState<Failure>();
  const [threadFailure, setThreadFailure] = useState<Failure>();
  const [sendFailure, setSendFailure] = useState<Failure>();
  const [lastFresh, setLastFresh] = useState<Date>();
  const [compose, setCompose] = useState<
    Readonly<Record<string, ThreadCompose>>
  >({});
  const [confirmSend, setConfirmSend] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  const [newDraft, setNewDraft] = useState<NewDraft>(emptyNewDraft);
  const [creating, setCreating] = useState(false);
  const [createFailure, setCreateFailure] = useState<Failure>();
  const [confirmCreate, setConfirmCreate] = useState<AudienceOption>();
  const [previewNote, setPreviewNote] = useState(false);

  const [alertsOn, setAlertsOn] = useState<boolean>();
  const [alertsBusy, setAlertsBusy] = useState(false);
  const [alertsNote, setAlertsNote] = useState<string>();

  const threadScroll = useRef<ScrollViewInstance>(null);
  const personApplied = useRef(false);
  const audienceApplied = useRef(false);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  const audiences = useMemo(
    () =>
      buildAudiences({
        organizationId,
        organizationName: organization?.name,
        events: runtime.events ?? [],
        sessions: runtime.workspace?.sessions ?? [],
        entries: runtime.workspace?.calendar.entries ?? [],
      }),
    [organization?.name, organizationId, runtime.events, runtime.workspace],
  );
  const people = useMemo(
    () => buildRelatedPeople(runtime.workspace),
    [runtime.workspace],
  );

  // Opened for a person or for a group: the new conversation, filled in.
  useEffect(() => {
    if (!initialPersonId || personApplied.current) return;
    const person = people.find((item) => item.personId === initialPersonId);
    if (!person) return;
    personApplied.current = true;
    setNewDraft((current) => ({
      ...current,
      audienceKey: SPECIFIC_PEOPLE,
      personIds: [person.personId],
      title: current.title || person.displayName,
    }));
    setNewOpen(true);
  }, [initialPersonId, people]);
  useEffect(() => {
    if (!initialAudienceKey || audienceApplied.current) return;
    const audience = audiences.find((item) => item.key === initialAudienceKey);
    if (!audience) return;
    audienceApplied.current = true;
    setNewDraft((current) => ({
      ...current,
      audienceKey: audience.key,
      title: current.title || audience.label,
    }));
    setNewOpen(true);
  }, [audiences, initialAudienceKey]);

  const loadInbox = useCallback(async () => {
    const next =
      !live || !runtime.client
        ? demoMessagingInbox(me)
        : await runtime.client.messaging.inbox.query({
            asPrincipal: "organization",
          });
    setInbox(next);
    setLastFresh(new Date());
    setSelectedId((current) => {
      if (current && next.conversations.some((item) => item.id === current))
        return current;
      return initialConversationId &&
        next.conversations.some((item) => item.id === initialConversationId)
        ? initialConversationId
        : undefined;
    });
    return next;
  }, [initialConversationId, live, me, runtime.client]);

  const loadConversation = useCallback(
    async (conversationId: string) => {
      const next =
        !live || !runtime.client
          ? demoConversationDetail(conversationId)
          : await runtime.client.messaging.conversation.query({
              asPrincipal: "organization",
              conversationId,
            });
      if (selectedRef.current !== conversationId) return next;
      setDetail(next);
      setThreadFailure(undefined);
      const sequence = next.messages.at(-1)?.seq ?? 0;
      if (sequence > 0 && live && runtime.client) {
        if (runtime.messagingDelivery)
          runtime.messagingDelivery.queueRead(conversationId, sequence);
        else
          void runtime.client.messaging.markRead
            .mutate({ asPrincipal: "organization", conversationId, sequence })
            .catch(() => undefined);
      }
      return next;
    },
    [live, runtime.client, runtime.messagingDelivery],
  );

  const flushOutbox = useCallback(async () => {
    const items = await outbox.pending();
    setPending(items);
    if (!live || !runtime.client || items.length === 0) return 0;
    let sent = 0;
    for (const item of items) {
      await outbox.markSending(item.input.clientMessageId);
      try {
        await runtime.client.messaging.send.mutate({
          asPrincipal: "organization",
          message: item.input,
        });
        await outbox.acknowledge(item.input.clientMessageId);
        sent += 1;
      } catch (reason) {
        // Stays on the phone and is tried again; only a code is kept.
        await outbox.markFailed(
          item.input.clientMessageId,
          errorCode(reason) ?? "not-sent",
        );
      }
    }
    setPending(await outbox.pending());
    if (sent > 0) log.info("pro.messages.sent", { count: sent });
    return sent;
  }, [live, outbox, runtime.client]);

  const refreshAll = useCallback(async () => {
    try {
      await loadInbox();
      await flushOutbox();
      const current = selectedRef.current;
      if (current) await loadConversation(current);
      setSyncFailure(undefined);
    } catch (reason) {
      setSyncFailure(classifyFailure(reason, "pro.messages.sync"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [flushOutbox, loadConversation, loadInbox]);

  useEffect(() => void refreshAll(), [refreshAll]);

  useEffect(() => {
    if (!live) return;
    void messagingNotificationsEnabled()
      .then(setAlertsOn)
      .catch(() => setAlertsOn(false));
  }, [live]);

  const turnOnAlerts = async () => {
    if (!runtime.client || alertsBusy) return;
    setAlertsBusy(true);
    setAlertsNote(undefined);
    try {
      const enabled = await registerMessagingNotifications(
        runtime.client,
        true,
      );
      setAlertsOn(enabled);
      if (enabled) haptics.confirmed(1);
      else
        setAlertsNote(
          "Alerts are off for Duna Pro on this phone. Turn them on in Settings.",
        );
    } catch (reason) {
      const failure = classifyFailure(reason, "pro.messages.alerts");
      setAlertsNote(
        failureWords(failure, "Alerts were not turned on. Try again.").text,
      );
    } finally {
      setAlertsBusy(false);
    }
  };

  useEffect(() => {
    setDetail(undefined);
    setThreadFailure(undefined);
    setSendFailure(undefined);
    if (!selectedId) return;
    void loadConversation(selectedId).catch((reason: unknown) =>
      setThreadFailure(classifyFailure(reason, "pro.messages.thread.load")),
    );
  }, [loadConversation, selectedId]);

  useEffect(() => {
    if (live && runtime.messagingDelivery) {
      const delivery = runtime.messagingDelivery;
      const unsubscribe = delivery.onWakeUp(() => void refreshAll());
      delivery.connect();
      if (selectedId)
        void delivery.syncConversation(selectedId).catch(() => undefined);
      const subscription = AppState.addEventListener("change", (state) => {
        if (state !== "active") return;
        void delivery.syncAll().catch(() => undefined);
        const current = selectedRef.current;
        if (current)
          void delivery.syncConversation(current).catch(() => undefined);
      });
      return () => {
        subscription.remove();
        unsubscribe();
        delivery.disconnect();
      };
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshAll();
    });
    const interval = setInterval(() => void refreshAll(), 15_000);
    return () => {
      subscription.remove();
      clearInterval(interval);
    };
  }, [live, refreshAll, runtime.messagingDelivery, selectedId]);

  const current = selectedId
    ? (compose[selectedId] ?? EMPTY_COMPOSE)
    : EMPTY_COMPOSE;
  const setCurrent = useCallback(
    (conversationId: string, update: (value: ThreadCompose) => ThreadCompose) =>
      setCompose((all) => ({
        ...all,
        [conversationId]: update(all[conversationId] ?? EMPTY_COMPOSE),
      })),
    [],
  );

  const attach = () => {
    const conversationId = selectedId;
    if (!conversationId) return;
    const take = async (pick: () => Promise<PickResult>) => {
      try {
        const result = await pick();
        if (result.kind === "denied") {
          haptics.refused();
          Alert.alert(
            "Photos are off for Duna Pro",
            "Allow photo access in Settings to attach photos and videos.",
            [
              { text: "Not now", style: "cancel" },
              {
                text: "Open Settings",
                onPress: () => void Linking.openSettings(),
              },
            ],
          );
          return;
        }
        if (result.kind !== "picked") return;
        setCurrent(conversationId, (value) => {
          const { added, problem } = admitAttachments(
            value.files,
            result.files,
            () => Crypto.randomUUID(),
          );
          if (problem) Alert.alert("Some files weren't added", problem);
          return { ...value, files: [...value.files, ...added] };
        });
      } catch {
        haptics.refused();
        Alert.alert("That file couldn't be added", "Try a different file.");
      }
    };
    Alert.alert("Add to the message", undefined, [
      {
        text: "Photos or videos",
        onPress: () =>
          void take(() => pickPhotosOrVideos(current.files.length)),
      },
      { text: "Document", onPress: () => void take(pickDocuments) },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  /** Sends what is in the composer. Throws only when files could not go. */
  const sendNow = async () => {
    const conversationId = selectedId;
    const body = current.text.trim();
    const files = current.files;
    if (!conversationId || sending || (!body && files.length === 0)) return;
    const clientMessageId = Crypto.randomUUID();
    setSendFailure(undefined);

    if (!live || !runtime.client) {
      // Preview: the message shows in the thread and goes nowhere.
      const shown: ConversationMessage = {
        id: clientMessageId,
        conversationId,
        clientMessageId,
        seq: (detail?.messages.at(-1)?.seq ?? 0) + 1,
        sender: me,
        kind: "text",
        ...(body ? { body } : {}),
        widgets: [],
        attachments: [],
        status: "published",
        moderationState: "not-required",
        createdAt: new Date().toISOString(),
      };
      setCurrent(conversationId, () => EMPTY_COMPOSE);
      setDetail((value) =>
        value ? { ...value, messages: [...value.messages, shown] } : value,
      );
      return;
    }

    setSending(true);
    try {
      if (files.length > 0) {
        // A file cannot wait on the phone: upload, then send, or keep it all.
        const uploadIds = await uploadAttachments(
          runtime.client,
          conversationId,
          files,
          (id, progress) =>
            setCurrent(conversationId, (value) => ({
              ...value,
              files: value.files.map((file) =>
                file.id === id ? { ...file, progress } : file,
              ),
            })),
        );
        await runtime.client.messaging.send.mutate({
          asPrincipal: "organization",
          message: {
            conversationId,
            clientMessageId,
            kind: "text",
            ...(body ? { body } : {}),
            widgets: [],
            attachmentUploadIds: uploadIds,
          },
        });
        log.info("pro.messages.sent", { count: 1, attachments: files.length });
        setCurrent(conversationId, () => EMPTY_COMPOSE);
        haptics.confirmed(1);
        await Promise.all([loadConversation(conversationId), loadInbox()]);
        return;
      }
      const input: SendMessageInput = {
        conversationId,
        clientMessageId,
        kind: "text",
        body,
        widgets: [],
        attachmentUploadIds: [],
      };
      await outbox.enqueue(input);
      setCurrent(conversationId, () => EMPTY_COMPOSE);
      setPending(await outbox.pending());
      if ((await flushOutbox()) > 0) {
        haptics.confirmed(1);
        await Promise.all([
          loadConversation(conversationId),
          loadInbox(),
        ]).catch(() => undefined);
      }
    } catch (reason) {
      haptics.refused();
      setCurrent(conversationId, (value) => ({
        ...value,
        files: value.files.map((file) => ({ ...file, progress: 0 })),
      }));
      throw reason;
    } finally {
      setSending(false);
    }
  };

  const reach = detail ? threadReach(detail, me) : undefined;
  const pressSend = () => {
    if (reach?.confirm) {
      setConfirmSend(true);
      return;
    }
    void sendNow().catch((reason: unknown) =>
      setSendFailure(classifyFailure(reason, "pro.messages.send")),
    );
  };

  const createNow = async (audience: AudienceOption) => {
    if (!live || !runtime.client) {
      setNewOpen(false);
      setNewDraft(emptyNewDraft());
      setPreviewNote(true);
      return;
    }
    const result = await runtime.client.messaging.create.mutate({
      asPrincipal: "organization",
      conversation: createInput(newDraft, audience, {
        pollId: Crypto.randomUUID(),
        clientMessageId: Crypto.randomUUID(),
      }),
    });
    log.info("pro.messages.created", { audience: audience.conversationType });
    setNewOpen(false);
    setNewDraft(emptyNewDraft());
    await loadInbox().catch(() => undefined);
    setSelectedId(result.id);
  };

  const submitNew = (audience: AudienceOption) => {
    setCreateFailure(undefined);
    if (newDraftReach(newDraft, audience, people).confirm) {
      setConfirmCreate(audience);
      return;
    }
    setCreating(true);
    void createNow(audience)
      .then(() => haptics.confirmed(1))
      .catch((reason: unknown) => {
        haptics.refused();
        setCreateFailure(classifyFailure(reason, "pro.messages.create"));
      })
      .finally(() => setCreating(false));
  };

  // Rows that arrive while a thread is open rise in; the first paint does not.
  const items = useMemo(
    () =>
      detail && selectedId
        ? buildThreadItems(detail.messages, pending, selectedId, me, new Date())
        : [],
    [detail, me, pending, selectedId],
  );
  const seen = useRef<{ id?: string; keys: Set<string> }>({ keys: new Set() });
  if (seen.current.id !== detail?.conversation.id) {
    seen.current = {
      id: detail?.conversation.id,
      keys: new Set(items.map((item) => item.key)),
    };
  }
  const arrived = new Set(
    items
      .filter((item) => item.type !== "day" && !seen.current.keys.has(item.key))
      .map((item) => item.key),
  );
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const item of items) seen.current.keys.add(item.key);
    }, 800);
    return () => clearTimeout(timer);
  }, [items]);

  const pad = {
    paddingLeft: insets.left + tokens.space["4"],
    paddingRight: insets.right + tokens.space["4"],
  };
  const sync = syncFailure
    ? failureWords(syncFailure, "What is on screen may be out of date.")
    : undefined;
  const conversations = inbox?.conversations ?? [];

  const inboxPane = (
    <View
      style={[
        styles.fill,
        wide
          ? {
              flexGrow: 0,
              width: LIST_WIDTH,
              borderRightWidth: StyleSheet.hairlineWidth,
              borderRightColor: colors.line,
            }
          : null,
      ]}
    >
      <WindowBand
        closeLabel="Close Messages"
        closeTestID="messages-close"
        line="Club updates for the people connected to your club"
        onClose={onClose}
        title="Messages"
        trailing={
          <GlassIconButton
            icon="plus"
            label="New conversation"
            onPress={() => setNewOpen(true)}
            testID="messages-new"
          />
        }
      />
      <ScrollView
        contentContainerStyle={[
          wide ? null : pad,
          {
            gap: tokens.space["2"],
            paddingTop: tokens.space["3"],
            paddingBottom: insets.bottom + tokens.space["5"],
          },
          wide
            ? {
                paddingLeft: insets.left + tokens.space["3"],
                paddingRight: tokens.space["3"],
              }
            : null,
        ]}
        refreshControl={
          <RefreshControl
            onRefresh={() => {
              setRefreshing(true);
              void refreshAll();
            }}
            refreshing={refreshing}
            tintColor={colors["text-2"]}
          />
        }
        testID="messages-list"
      >
        {!live ? (
          <Notice
            text="These are sample conversations. Nothing is sent."
            title="Preview"
            tone="info"
          />
        ) : null}
        {previewNote ? (
          <Notice
            testID="messages-preview-note"
            title="Preview: nothing was sent"
            tone="info"
          />
        ) : null}
        {live && alertsOn === false ? (
          <Notice
            action={alertsBusy ? undefined : "Turn on"}
            onAction={() => void turnOnAlerts()}
            testID="messages-alerts"
            text={
              alertsNote ?? "Hear about new messages when Duna Pro is closed."
            }
            title="Message alerts are off"
            tone="info"
          />
        ) : null}
        {pending.length > 0 ? (
          <Notice
            action="Send now"
            onAction={() => void refreshAll()}
            testID="messages-pending"
            text="They are kept on this phone and go when there is signal."
            title={pendingLine(pending.length)}
            tone="warning"
          />
        ) : null}
        {sync && inbox ? (
          syncFailure?.kind === "offline" ? (
            <OfflineState
              compact
              lastFreshAt={lastFresh}
              onRetry={() => void refreshAll()}
            />
          ) : (
            <Notice
              action="Try again"
              onAction={() => void refreshAll()}
              testID="messages-sync-failed"
              text={[
                sync.text,
                sync.reference ? `Reference ${sync.reference}` : undefined,
              ]
                .filter(Boolean)
                .join(" ")}
              title={sync.title}
              tone="danger"
            />
          )
        ) : null}
        <LoadingState
          count={5}
          label="Opening Messages"
          loading={loading && !inbox}
          skeleton="row"
        >
          {!inbox && sync ? (
            syncFailure?.kind === "offline" ? (
              <OfflineState onRetry={() => void refreshAll()} />
            ) : (
              <ErrorState
                onRetry={() => void refreshAll()}
                reference={sync.reference}
                text={sync.text}
                title={sync.title}
              />
            )
          ) : conversations.length === 0 ? (
            <EmptyState
              action={{
                label: "New conversation",
                onPress: () => setNewOpen(true),
              }}
              text="Write to a few people, an event, a division or the whole club."
              title="No conversations yet"
            />
          ) : (
            conversations.map((conversation) => (
              <ConversationRow
                conversation={conversation}
                key={conversation.id}
                onPress={() => setSelectedId(conversation.id)}
                selected={wide && conversation.id === selectedId}
              />
            ))
          )}
        </LoadingState>
      </ScrollView>
    </View>
  );

  const threadTop = (title: string, meta?: string) => (
    <Band
      style={{
        paddingTop: insets.top + tokens.space["1"],
        paddingLeft: (wide ? 0 : insets.left) + tokens.space["4"],
        paddingRight: insets.right + tokens.space["4"],
        paddingBottom: tokens.space["3"],
        gap: tokens.space["1"],
      }}
    >
      {wide ? null : (
        <BackControl
          onPress={() => setSelectedId(undefined)}
          testID="thread-back"
          to="Messages"
          tone="surface"
        />
      )}
      <Text
        accessibilityRole="header"
        style={{ color: colors["on-sf"] }}
        variant="phone-heading"
      >
        {title}
      </Text>
      {meta ? (
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
          {meta}
        </Text>
      ) : null}
    </Band>
  );

  const threadFailed = threadFailure
    ? failureWords(threadFailure, "The conversation could not be opened.")
    : undefined;
  const sendFailed = sendFailure
    ? failureWords(
        sendFailure,
        "Nothing was sent. Your words and files are still here.",
      )
    : undefined;
  const selectedSummary = conversations.find((item) => item.id === selectedId);

  const threadPane = detail ? (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.fill}
      testID="thread"
    >
      {threadTop(
        detail.conversation.title,
        [
          threadMeta(detail),
          reach && reach.count > 0
            ? `${reach.count} ${reach.count === 1 ? "person" : "people"}`
            : undefined,
        ]
          .filter(Boolean)
          .join(" · "),
      )}
      {detail.conversation.safety.minorPresent ? (
        <View
          style={[
            styles.safety,
            {
              gap: tokens.space["2"],
              paddingVertical: tokens.space["2"],
              paddingHorizontal: tokens.space["4"],
              backgroundColor: colors["surface-sunken"],
            },
          ]}
        >
          <Icon name="junior-guardian" size="inline" tone="text-2" />
          <Text style={styles.grow} tone="text-2" variant="phone-meta">
            A junior is here. Every message is screened before delivery and
            copied to verified guardians.
          </Text>
        </View>
      ) : null}
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: tokens.space["4"],
          paddingVertical: tokens.space["3"],
        }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() =>
          threadScroll.current?.scrollToEnd({ animated: true })
        }
        ref={threadScroll}
        style={styles.fill}
      >
        {items.length === 0 ? (
          <EmptyState
            compact
            text="Write the first message below."
            title="No messages yet"
          />
        ) : (
          items.map((item) => (
            <ThreadRow
              arrived={arrived.has(item.key)}
              item={item}
              key={item.key}
              onRetry={() => void refreshAll()}
              showNames={(reach?.count ?? 0) > 1}
            />
          ))
        )}
      </ScrollView>
      {sendFailed ? (
        <View style={{ padding: tokens.space["3"] }}>
          <Notice
            action="Try again"
            onAction={pressSend}
            testID="thread-send-failed"
            text={[
              sendFailed.text,
              sendFailed.reference
                ? `Reference ${sendFailed.reference}`
                : undefined,
            ]
              .filter(Boolean)
              .join(" ")}
            title={sendFailed.title}
            tone="danger"
          />
        </View>
      ) : null}
      {detail.permissions.canPost ? (
        <Composer
          attachments={current.files}
          bottomInset={insets.bottom}
          canAttach={live}
          draft={current.text}
          onAttach={attach}
          onChangeDraft={(text) => {
            setSendFailure(undefined);
            setCurrent(detail.conversation.id, (value) => ({ ...value, text }));
          }}
          onRemoveAttachment={(id) =>
            setCurrent(detail.conversation.id, (value) => ({
              ...value,
              files: value.files.filter((file) => file.id !== id),
            }))
          }
          onSend={pressSend}
          sendLabel={reach?.confirm ? "Review and send" : "Send"}
          sending={sending}
        />
      ) : (
        <ReadOnlyBar
          bottomInset={insets.bottom}
          reason={
            detail.permissions.reason ??
            "Your club cannot post in this conversation."
          }
        />
      )}
    </KeyboardAvoidingView>
  ) : selectedId ? (
    <View style={styles.fill} testID="thread">
      {threadTop(selectedSummary?.title ?? "Conversation")}
      <View style={[styles.fill, { padding: tokens.space["4"] }]}>
        {threadFailed ? (
          threadFailure?.kind === "offline" ? (
            <OfflineState
              onRetry={() =>
                void loadConversation(selectedId).catch((reason: unknown) =>
                  setThreadFailure(
                    classifyFailure(reason, "pro.messages.thread.load"),
                  ),
                )
              }
            />
          ) : (
            <ErrorState
              onRetry={() =>
                void loadConversation(selectedId).catch((reason: unknown) =>
                  setThreadFailure(
                    classifyFailure(reason, "pro.messages.thread.load"),
                  ),
                )
              }
              reference={threadFailed.reference}
              text={threadFailed.text}
              title={threadFailed.title}
            />
          )
        ) : (
          <LoadingState
            count={4}
            label="Opening the conversation"
            loading
            skeleton="row"
          />
        )}
      </View>
    </View>
  ) : (
    <View style={[styles.fill, styles.center]}>
      <EmptyState
        text="Its history stays with the event, division, lesson or booking it belongs to."
        title="Choose a conversation"
      />
    </View>
  );

  const createFailed = createFailure
    ? failureWords(createFailure, "Nothing was sent. Your draft is still here.")
    : undefined;
  const createReach = confirmCreate
    ? newDraftReach(newDraft, confirmCreate, people)
    : undefined;

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="messages-screen"
    >
      {newOpen ? (
        <NewConversation
          audiences={audiences}
          busy={creating}
          draft={newDraft}
          failure={
            createFailed
              ? {
                  title: createFailed.title,
                  text: [
                    createFailed.text,
                    createFailed.reference
                      ? `Reference ${createFailed.reference}`
                      : undefined,
                  ]
                    .filter(Boolean)
                    .join(" "),
                }
              : undefined
          }
          onBack={() => setNewOpen(false)}
          onChange={(patch) => {
            setCreateFailure(undefined);
            setNewDraft((value) => ({ ...value, ...patch }));
          }}
          onClose={onClose}
          onSubmit={submitNew}
          people={people}
          preview={!live}
        />
      ) : wide ? (
        <View style={[styles.fill, styles.wide]}>
          {inboxPane}
          {threadPane}
        </View>
      ) : selectedId ? (
        threadPane
      ) : (
        inboxPane
      )}
      <ConfirmSheet
        description="Everyone in this conversation receives it. Guardians are copied where a junior is present."
        event="pro.messages.send"
        onClose={() => setConfirmSend(false)}
        perform={sendNow}
        rows={[
          { label: "To", value: reach?.to ?? "" },
          ...(current.text.trim()
            ? [{ label: "Message", value: current.text.trim() }]
            : []),
          ...(current.files.length
            ? [
                {
                  label: "Attached",
                  value: current.files.map((file) => file.fileName).join(", "),
                },
              ]
            : []),
        ]}
        testID="messages-send-confirm"
        tier={2}
        title={`Send to ${reach?.count ?? 0} people?`}
        verb="Send"
        visible={confirmSend}
      />
      <ConfirmSheet
        description="This starts the conversation and sends the first message to everyone it reaches."
        event="pro.messages.create"
        onClose={() => setConfirmCreate(undefined)}
        perform={async () => {
          if (confirmCreate) await createNow(confirmCreate);
        }}
        rows={[
          { label: "To", value: createReach?.to ?? "" },
          { label: "Name", value: newDraft.title.trim() },
          { label: "Message", value: newDraft.body.trim() },
          ...(newDraft.poll.enabled
            ? [{ label: "Poll", value: newDraft.poll.title.trim() }]
            : []),
        ]}
        testID="messages-create-confirm"
        tier={2}
        title="Send this to the group?"
        verb="Send"
        visible={Boolean(confirmCreate)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wide: { flexDirection: "row" },
  center: { alignItems: "center", justifyContent: "center" },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  shrink: { flexShrink: 1 },
  between: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  conversation: {
    flexDirection: "row",
    alignItems: "flex-start",
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 72,
  },
  chips: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  unread: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  safety: { flexDirection: "row", alignItems: "flex-start" },
});
