/**
 * Messages' data (M-P6): the inbox, the open thread, the offline outbox,
 * sends, card actions, mute, report and block. One hook so the list and the
 * thread (side by side on iPad and the open Duo) share one source.
 *
 * - Reads come from Duna Messaging (`messaging.inbox`, `.conversation`):
 *   it carries the cards, attachments, safety and permissions a thread shows.
 * - A text message to a club goes through the Concierge
 *   (`player.concierge.reply`); member chats use `messaging.send`; Duna
 *   Support uses `messaging.askDuna`. Every text send is queued in the
 *   on-device outbox first, so a lost connection never loses it. Nothing is
 *   sent until the player presses Send (or Retry on a failed message).
 * - Mute is the Concierge's `setThreadMute`; report and block are Duna
 *   Messaging's (the server's rules apply unchanged).
 * - Logs carry ids and counts only, never a message body or a name.
 */
import type {
  ConversationDetail,
  MessagingComposeOptions,
  MessagingInbox,
  MessagingPrincipal,
  OutboxItem,
  SendMessageInput,
} from "@duna/messaging-client";
import { log, report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import { AppState } from "react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPlayerMessagingOutbox } from "../../../messaging-outbox";
import {
  messagingNotificationsEnabled,
  registerMessagingNotifications,
} from "../../../messaging-notifications";
import { usePlayerRuntime } from "../../../runtime";
import { uploadAttachments } from "./attachments";
import {
  localFromOutbox,
  pairedResponseId,
  routesThroughConcierge,
  sortThreads,
  type ChosenAttachment,
  type LocalMessage,
  type ReportCategory,
} from "./messages-model";
import {
  PREVIEW_COMPOSE_CANDIDATES,
  previewConversation,
  previewInbox,
} from "./preview-fixtures";

/** A failure to show: the words and the reference behind Details. */
export interface MessagesFailure {
  readonly message: string;
  readonly reference: string;
}

function failure(reason: unknown, event: string, fallback: string) {
  const reference = report(reason, { event });
  return {
    message:
      reason instanceof Error && reason.message ? reason.message : fallback,
    reference,
  };
}

export type ActionType = "acknowledge" | "quick-action" | "poll-vote";

export function useMessages({
  initialConversationId,
  initialSupport,
  onUnreadCountChange,
}: {
  readonly initialConversationId?: string;
  readonly initialSupport: boolean;
  readonly onUnreadCountChange?: (count: number) => void;
}) {
  const runtime = usePlayerRuntime();
  const { client, dashboard, messagingDelivery, mode } = runtime;
  const live = mode === "live" && Boolean(client);
  const player = dashboard?.player;
  const me = useMemo<MessagingPrincipal>(
    () => ({
      type: "user",
      id: player?.id ?? "10000000-0000-4000-8000-000000000010",
      displayName: player?.displayName ?? "You",
      ...(player?.avatarUrl ? { avatarUrl: player.avatarUrl } : {}),
    }),
    [player?.avatarUrl, player?.displayName, player?.id],
  );
  const outbox = useMemo(() => createPlayerMessagingOutbox(me.id), [me.id]);

  const [inbox, setInbox] = useState<MessagingInbox>();
  const [inboxFailure, setInboxFailure] = useState<MessagesFailure>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | undefined>(
    initialSupport ? undefined : initialConversationId,
  );
  const [detail, setDetail] = useState<ConversationDetail>();
  const [threadFailure, setThreadFailure] = useState<MessagesFailure>();
  const [notice, setNotice] = useState<MessagesFailure>();
  const [outboxItems, setOutboxItems] = useState<readonly OutboxItem[]>([]);
  const [inflight, setInflight] = useState<readonly LocalMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [acted, setActed] = useState<ReadonlySet<string>>(new Set());
  const [composeOptions, setComposeOptions] =
    useState<MessagingComposeOptions>();
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>();
  const [enablingNotifications, setEnablingNotifications] = useState(false);
  const [lastFreshAt, setLastFreshAt] = useState<Date | null>(null);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const supportOpened = useRef(false);

  // ---- Reads ----

  const loadInbox = useCallback(async (): Promise<MessagingInbox> => {
    if (!live || !client) {
      const next = previewInbox(me);
      setInbox(next);
      return next;
    }
    let next = await client.messaging.inbox.query({ asPrincipal: "user" });
    if (
      initialSupport &&
      !next.conversations.some((item) => item.type === "support")
    ) {
      await client.messaging.create.mutate({
        asPrincipal: "user",
        conversation: {
          type: "support",
          title: "Duna Support",
          recipientPersonIds: [],
          announcementOnly: false,
          followerBroadcast: false,
        },
      });
      next = await client.messaging.inbox.query({ asPrincipal: "user" });
    }
    setInbox(next);
    setLastFreshAt(new Date());
    return next;
  }, [client, initialSupport, live, me]);

  const loadConversation = useCallback(
    async (conversationId: string): Promise<ConversationDetail> => {
      const next =
        !live || !client
          ? previewConversation(conversationId, me)
          : await client.messaging.conversation.query({
              asPrincipal: "user",
              conversationId,
            });
      if (selectedRef.current === conversationId) {
        setDetail(next);
        setThreadFailure(undefined);
      }
      setInbox((current) => {
        if (!current) return current;
        const opened = current.conversations.find(
          (conversation) => conversation.id === conversationId,
        );
        if (!opened?.unreadCount) return current;
        return {
          ...current,
          conversations: current.conversations.map((conversation) =>
            conversation.id === conversationId
              ? { ...conversation, unreadCount: 0 }
              : conversation,
          ),
          totalUnread: Math.max(0, current.totalUnread - opened.unreadCount),
        };
      });
      const lastSequence = next.messages.reduce(
        (highest, message) => Math.max(highest, message.seq),
        0,
      );
      if (live && client && lastSequence > 0) {
        if (messagingDelivery)
          messagingDelivery.queueRead(conversationId, lastSequence);
        else
          void client.messaging.markRead
            .mutate({
              asPrincipal: "user",
              conversationId,
              sequence: lastSequence,
            })
            .catch(() => undefined);
      }
      return next;
    },
    [client, live, me, messagingDelivery],
  );

  useEffect(() => {
    if (inbox) onUnreadCountChange?.(inbox.totalUnread);
  }, [inbox, onUnreadCountChange]);

  // ---- The outbox: queued text sends, retried on every refresh ----

  const flushOutbox = useCallback(
    async (snapshot?: MessagingInbox): Promise<number> => {
      const queued = await outbox.pending();
      setOutboxItems(queued);
      if (!live || !client || queued.length === 0) return 0;
      let sent = 0;
      for (const item of queued) {
        await outbox.markSending(item.input.clientMessageId);
        const conversation = snapshot?.conversations.find(
          (candidate) => candidate.id === item.input.conversationId,
        );
        try {
          if (conversation?.type === "support" && item.input.body) {
            await client.messaging.askDuna.mutate({
              conversationId: item.input.conversationId,
              question: item.input.body,
              clientMessageId: item.input.clientMessageId,
              responseClientMessageId: pairedResponseId(
                item.input.clientMessageId,
              ),
            });
          } else if (
            conversation &&
            item.input.body &&
            routesThroughConcierge(conversation)
          ) {
            await client.player.concierge.reply.mutate({
              conversationId: item.input.conversationId,
              body: item.input.body,
              idempotencyKey: item.input.clientMessageId,
            });
          } else {
            await client.messaging.send.mutate({
              asPrincipal: "user",
              message: item.input,
            });
          }
          await outbox.acknowledge(item.input.clientMessageId);
          sent += 1;
          log.info("player.messages.sent", {
            via:
              conversation?.type === "support"
                ? "support"
                : conversation && routesThroughConcierge(conversation)
                  ? "concierge"
                  : "messaging",
          });
        } catch (reason) {
          report(reason, { event: "player.messages.send_failed" });
          await outbox.markFailed(
            item.input.clientMessageId,
            "Connection unavailable",
          );
        }
      }
      setOutboxItems(await outbox.pending());
      return sent;
    },
    [client, live, outbox],
  );

  const refreshAll = useCallback(async () => {
    try {
      const next = await loadInbox();
      setInboxFailure(undefined);
      await flushOutbox(next);
      const open = selectedRef.current;
      if (open) await loadConversation(open);
    } catch (reason) {
      setInboxFailure(
        failure(
          reason,
          "player.messages.sync_failed",
          "Messages could not sync. Anything you wrote is still saved.",
        ),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [flushOutbox, loadConversation, loadInbox]);

  const refreshRef = useRef(refreshAll);
  refreshRef.current = refreshAll;

  useEffect(() => {
    void refreshRef.current();
  }, [live]);

  // Duna Support opens on its own when Messages was opened for it.
  useEffect(() => {
    if (!initialSupport || supportOpened.current || !inbox) return;
    const support = inbox.conversations.find((item) => item.type === "support");
    if (!support) return;
    supportOpened.current = true;
    setSelectedId(support.id);
  }, [inbox, initialSupport]);

  // Live delivery: the socket wakes a refresh; otherwise poll every 15 s.
  useEffect(() => {
    const wake = () => void refreshRef.current();
    if (live && messagingDelivery) {
      const unsubscribe = messagingDelivery.onWakeUp(wake);
      messagingDelivery.connect();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state !== "active") return;
        void messagingDelivery.syncAll().catch(() => undefined);
        wake();
      });
      return () => {
        subscription.remove();
        unsubscribe();
        messagingDelivery.disconnect();
      };
    }
    if (!live) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") wake();
    });
    const interval = setInterval(wake, 15_000);
    return () => {
      subscription.remove();
      clearInterval(interval);
    };
  }, [live, messagingDelivery]);

  useEffect(() => {
    setDetail(undefined);
    setThreadFailure(undefined);
    setActed(new Set());
    if (!selectedId) return;
    if (live && messagingDelivery)
      void messagingDelivery
        .syncConversation(selectedId)
        .catch(() => undefined);
    void loadConversation(selectedId).catch((reason: unknown) => {
      if (selectedRef.current !== selectedId) return;
      setThreadFailure(
        failure(
          reason,
          "player.messages.thread_failed",
          "This conversation could not be opened.",
        ),
      );
    });
  }, [live, loadConversation, messagingDelivery, selectedId]);

  // ---- Notifications, compose options ----

  useEffect(() => {
    if (!live) return;
    void messagingNotificationsEnabled()
      .then(setNotificationsEnabled)
      .catch(() => setNotificationsEnabled(false));
  }, [live]);

  const enableNotifications = useCallback(async () => {
    if (!client || enablingNotifications) return;
    setEnablingNotifications(true);
    try {
      const enabled = await registerMessagingNotifications(client, true);
      setNotificationsEnabled(enabled);
      if (!enabled)
        setNotice({
          message:
            "Message alerts are off for Duna. Turn them on in Settings to hear from your clubs.",
          reference: "",
        });
    } catch (reason) {
      setNotice(
        failure(
          reason,
          "player.messages.alerts_failed",
          "Duna could not turn on message alerts.",
        ),
      );
    } finally {
      setEnablingNotifications(false);
    }
  }, [client, enablingNotifications]);

  const loadComposeOptions = useCallback(() => {
    if (!live || !client) {
      setComposeOptions({
        candidates: PREVIEW_COMPOSE_CANDIDATES,
        canBroadcastFollowers: false,
        followerCount: 0,
      });
      return;
    }
    void client.messaging.composeOptions
      .query()
      .then(setComposeOptions)
      .catch((reason: unknown) =>
        setNotice(
          failure(
            reason,
            "player.messages.compose_options_failed",
            "Duna could not load who you can message.",
          ),
        ),
      );
  }, [client, live]);

  // ---- Sending ----

  const send = useCallback(
    async (
      body: string,
      attachments: readonly ChosenAttachment[],
      onProgress: (attachmentId: string, progress: number) => void,
    ): Promise<boolean> => {
      const text = body.trim();
      const conversation = detail?.conversation;
      if ((!text && attachments.length === 0) || !conversation || sending)
        return false;
      setSending(true);
      const clientMessageId = Crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const local: LocalMessage = {
        clientMessageId,
        conversationId: conversation.id,
        ...(text ? { body: text } : {}),
        attachments: attachments.map((attachment) => ({
          id: attachment.id,
          kind: attachment.kind,
          mediaType: attachment.mediaType,
          fileName: attachment.fileName,
          byteSize: attachment.byteSize,
          safetyStatus: "pending",
          downloadUrl: attachment.uri,
        })),
        state: "sending",
        createdAt,
      };
      try {
        if (!live || !client) {
          // Preview: the message appears as sent; Duna Support answers.
          setDetail((current) =>
            current
              ? {
                  ...current,
                  messages: [
                    ...current.messages,
                    {
                      id: clientMessageId,
                      conversationId: conversation.id,
                      clientMessageId,
                      seq:
                        current.messages.reduce(
                          (top, message) => Math.max(top, message.seq),
                          0,
                        ) + 1,
                      sender: me,
                      kind: "text",
                      ...(text ? { body: text } : {}),
                      widgets: [],
                      attachments: [...local.attachments],
                      status: conversation.safety.screeningRequired
                        ? "screening"
                        : "published",
                      moderationState: conversation.safety.screeningRequired
                        ? "screening"
                        : "not-required",
                      createdAt,
                    },
                  ],
                }
              : current,
          );
          if (conversation.type === "support" && text) {
            setTimeout(() => {
              setDetail((current) =>
                current && current.conversation.id === conversation.id
                  ? {
                      ...current,
                      messages: [
                        ...current.messages,
                        {
                          id: pairedResponseId(clientMessageId),
                          conversationId: conversation.id,
                          clientMessageId: pairedResponseId(clientMessageId),
                          seq: current.messages.length + 2,
                          sender: {
                            type: "agent",
                            id: "duna-ai-support",
                            displayName: "Duna Support",
                          },
                          kind: "support-response",
                          body: "This is a preview. Signed in, Duna Support answers from your events, lessons, rentals and payments, and a person from Duna follows up when it needs one.",
                          widgets: [],
                          attachments: [],
                          status: "published",
                          moderationState: "not-required",
                          createdAt: new Date().toISOString(),
                        },
                      ],
                    }
                  : current,
              );
            }, 700);
          }
          return true;
        }
        if (attachments.length > 0) {
          setInflight((current) => [...current, local]);
          const uploadIds = await uploadAttachments(
            client,
            conversation.id,
            attachments,
            onProgress,
          );
          const input: SendMessageInput = {
            conversationId: conversation.id,
            clientMessageId,
            kind: "text",
            ...(text ? { body: text } : {}),
            widgets: [],
            attachmentUploadIds: uploadIds,
          };
          await client.messaging.send.mutate({
            asPrincipal: "user",
            message: input,
          });
          log.info("player.messages.sent", {
            via: "messaging",
            attachments: attachments.length,
          });
          await Promise.all([loadConversation(conversation.id), loadInbox()]);
          setInflight((current) =>
            current.filter((item) => item.clientMessageId !== clientMessageId),
          );
          return true;
        }
        await outbox.enqueue({
          conversationId: conversation.id,
          clientMessageId,
          kind: "text",
          body: text,
          widgets: [],
          attachmentUploadIds: [],
        });
        setOutboxItems(await outbox.pending());
        const snapshot = inbox ?? (await loadInbox());
        const sent = await flushOutbox(snapshot);
        if (sent > 0)
          await Promise.all([loadConversation(conversation.id), loadInbox()]);
        // Still queued (offline or refused): the bubble says so and retries.
        return sent > 0;
      } catch (reason) {
        setInflight((current) =>
          current.map((item) =>
            item.clientMessageId === clientMessageId
              ? { ...item, state: "failed" }
              : item,
          ),
        );
        setNotice(
          failure(
            reason,
            "player.messages.send_failed",
            "Duna could not send this message.",
          ),
        );
        return false;
      } finally {
        setSending(false);
      }
    },
    [
      client,
      detail?.conversation,
      flushOutbox,
      inbox,
      live,
      loadConversation,
      loadInbox,
      me,
      outbox,
      sending,
    ],
  );

  /** Try every queued message again (a tap on a failed bubble). */
  const retry = useCallback(async () => {
    const sent = await flushOutbox(inbox);
    const open = selectedRef.current;
    if (sent > 0 && open) await loadConversation(open);
    return sent > 0;
  }, [flushOutbox, inbox, loadConversation]);

  /** Remove a failed message that has attachments (it cannot be queued). */
  const discardInflight = useCallback((clientMessageId: string) => {
    setInflight((current) =>
      current.filter((item) => item.clientMessageId !== clientMessageId),
    );
  }, []);

  // ---- Card actions (acknowledge, a poll vote, a quick action) ----

  const act = useCallback(
    async (
      messageId: string,
      actionId: string,
      actionType: ActionType,
    ): Promise<boolean> => {
      const key = `${messageId}:${actionId}`;
      if (!live || !client) {
        setActed((current) => new Set(current).add(key));
        if (actionType === "poll-vote") {
          const [, , optionId] = actionId.split(":");
          setDetail((current) =>
            current
              ? {
                  ...current,
                  messages: current.messages.map((message) =>
                    message.id !== messageId
                      ? message
                      : {
                          ...message,
                          widgets: message.widgets.map((widget) =>
                            widget.kind !== "poll"
                              ? widget
                              : {
                                  ...widget,
                                  options: widget.options.map((option) =>
                                    option.id !== optionId
                                      ? option
                                      : {
                                          ...option,
                                          selected: !option.selected,
                                          voteCount: Math.max(
                                            0,
                                            (option.voteCount ?? 0) +
                                              (option.selected ? -1 : 1),
                                          ),
                                        },
                                  ),
                                },
                          ),
                        },
                  ),
                }
              : current,
          );
        }
        return true;
      }
      try {
        await client.messaging.act.mutate({ messageId, actionId, actionType });
        setActed((current) => new Set(current).add(key));
        log.info("player.messages.card_action", { actionType });
        const open = selectedRef.current;
        if (open) void loadConversation(open).catch(() => undefined);
        return true;
      } catch (reason) {
        setNotice(
          failure(
            reason,
            "player.messages.card_action_failed",
            "Duna could not record that response.",
          ),
        );
        return false;
      }
    },
    [client, live, loadConversation],
  );

  // ---- Mute, report, block ----

  const setMuted = useCallback(
    async (conversationId: string, muted: boolean): Promise<boolean> => {
      const apply = () => {
        const patch = <T extends { id: string; muted: boolean }>(item: T): T =>
          item.id === conversationId ? { ...item, muted } : item;
        setInbox((current) =>
          current
            ? { ...current, conversations: current.conversations.map(patch) }
            : current,
        );
        setDetail((current) =>
          current && current.conversation.id === conversationId
            ? { ...current, conversation: { ...current.conversation, muted } }
            : current,
        );
      };
      if (!live || !client) {
        apply();
        return true;
      }
      try {
        await client.player.concierge.setThreadMute.mutate({
          conversationId,
          muted,
        });
        apply();
        log.info("player.messages.muted", { muted });
        return true;
      } catch (reason) {
        setNotice(
          failure(
            reason,
            "player.messages.mute_failed",
            "Duna could not change this thread's alerts.",
          ),
        );
        return false;
      }
    },
    [client, live],
  );

  const reportMessage = useCallback(
    async (
      messageId: string,
      category: ReportCategory,
      details: string,
    ): Promise<{
      readonly ok: boolean;
      readonly reference?: string;
      readonly preview?: boolean;
    }> => {
      if (!live || !client) return { ok: true, preview: true };
      try {
        await client.messaging.report.mutate({
          messageId,
          category,
          details: details.trim(),
        });
        log.info("player.messages.reported", { category });
        return { ok: true };
      } catch (reason) {
        const reference = report(reason, {
          event: "player.messages.report_failed",
        });
        return { ok: false, reference };
      }
    },
    [client, live],
  );

  const block = useCallback(
    async (target: MessagingPrincipal): Promise<boolean> => {
      if (target.type === "agent") return false;
      if (!live || !client) {
        setSelectedId(undefined);
        return true;
      }
      try {
        await client.messaging.block.mutate({
          blockedPrincipalType: target.type,
          blockedPrincipalId: target.id,
          blocked: true,
          reason: "Blocked by member in Duna Messaging",
        });
        log.info("player.messages.blocked", { principalType: target.type });
        setSelectedId(undefined);
        await loadInbox();
        return true;
      } catch (reason) {
        setNotice(
          failure(
            reason,
            "player.messages.block_failed",
            "Duna could not update this preference.",
          ),
        );
        return false;
      }
    },
    [client, live, loadInbox],
  );

  // ---- New conversation ----

  const createConversation = useCallback(
    async (input: {
      readonly recipientIds: readonly string[];
      readonly followerBroadcast: boolean;
      readonly title: string;
    }): Promise<string | undefined> => {
      if (!live || !client) return undefined;
      try {
        const result = await client.messaging.create.mutate({
          asPrincipal: "user",
          conversation: {
            type: input.followerBroadcast
              ? "broadcast"
              : input.recipientIds.length === 1
                ? "dm"
                : "group",
            title: input.title,
            recipientPersonIds: input.followerBroadcast
              ? []
              : [...input.recipientIds],
            announcementOnly: input.followerBroadcast,
            followerBroadcast: input.followerBroadcast,
          },
        });
        log.info("player.messages.conversation_created", {
          recipients: input.recipientIds.length,
        });
        await loadInbox();
        setSelectedId(result.id);
        return result.id;
      } catch (reason) {
        setNotice(
          failure(
            reason,
            "player.messages.create_failed",
            "Duna could not start this conversation.",
          ),
        );
        return undefined;
      }
    },
    [client, live, loadInbox],
  );

  const conversations = useMemo(
    () => sortThreads(inbox?.conversations ?? []),
    [inbox?.conversations],
  );

  const localForThread = useMemo(() => {
    if (!selectedId) return [];
    return [
      ...localFromOutbox(outboxItems, selectedId),
      ...inflight.filter((item) => item.conversationId === selectedId),
    ];
  }, [inflight, outboxItems, selectedId]);

  return {
    me,
    live,
    preview: !live,
    offline: Boolean(runtime.isOffline),
    lastFreshAt,
    inbox,
    conversations,
    loading,
    refreshing,
    inboxFailure,
    selectedId,
    select: setSelectedId,
    detail,
    threadFailure,
    localForThread,
    queuedCount: outboxItems.length,
    sending,
    acted,
    notice,
    clearNotice: () => setNotice(undefined),
    notificationsEnabled,
    enablingNotifications,
    enableNotifications,
    composeOptions,
    loadComposeOptions,
    refresh: () => {
      setRefreshing(true);
      return refreshAll();
    },
    reloadThread: () => {
      const open = selectedRef.current;
      if (!open) return;
      setThreadFailure(undefined);
      void loadConversation(open).catch((reason: unknown) =>
        setThreadFailure(
          failure(
            reason,
            "player.messages.thread_failed",
            "This conversation could not be opened.",
          ),
        ),
      );
    },
    send,
    retry,
    discardInflight,
    act,
    setMuted,
    reportMessage,
    block,
    createConversation,
  };
}

export type MessagesModel = ReturnType<typeof useMessages>;
