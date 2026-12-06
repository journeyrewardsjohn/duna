/**
 * A thread (M-P6). The header says who it is with and what kind of thread it
 * is, with Back to the list (one pane at a time) and the thread's menu. A
 * youth-safe thread keeps its notice under the header, always: Duna checks
 * every message first and it names who else can read it. Messages are
 * grouped by day and by sender; cards are designed objects with their one
 * action; the player's own messages show their delivery state. The composer
 * sits above the keyboard and the newest message is never behind it (the
 * list is anchored at the bottom).
 *
 * A match's own conversation (context `match`, `pickup-<id>`) also carries
 * its requests to join (SPLIT): each request is a card in the thread, after
 * the system message that announced it, with the requester's note, the
 * tally and Approve / Decline for those who may decide.
 */
import type {
  ConversationMessage,
  MessagingPrincipal,
} from "@duna/messaging-client";
import {
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import {
  ErrorState,
  Icon,
  LoadingState,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import * as Crypto from "expo-crypto";
import { StatusBar } from "expo-status-bar";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { EdgeSwipeBack } from "../../app/EdgeSwipeBack";
import { useShell } from "../../app/ShellContext";
import {
  pickDocuments,
  pickPhotosOrVideos,
  type PickResult,
} from "./attachments";
import { Composer, ReadOnlyBar } from "./Composer";
import { ThreadRow } from "./MessageBubble";
import {
  admitAttachments,
  audienceSentence,
  buildThreadItems,
  matchOfConversation,
  otherPeople,
  placeJoinRequests,
  THREAD_KIND_LABELS,
  threadAudience,
  threadCounterpart,
  threadKind,
  type ChosenAttachment,
} from "./messages-model";
import { GroupMark, HeaderButton, PrincipalMark, useLargeText } from "./parts";
import { NoticeBar } from "./ThreadList";
import { ReportSheet, ThreadMenuSheet } from "./ThreadSheets";
import type { MessagesModel } from "./use-messages";
import { BackControl } from "../../shared/BackControl";
import { JoinRequestCard } from "../shared-bookings/MatchCourt";
import { useMatchStatus } from "../shared-bookings/use-shared-bookings";

function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setShown(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setShown(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}

export function ThreadView({
  model,
  sideBySide,
  onBack,
  onOpenAi,
}: {
  readonly model: MessagesModel;
  readonly sideBySide: boolean;
  readonly onBack: () => void;
  readonly onOpenAi: () => void;
}) {
  const { colors, tokens, scheme } = useTheme();
  const haptics = useHaptics();
  const pane = usePane();
  const shell = useShell();
  const keyboardShown = useKeyboardShown();
  const large = useLargeText();
  const { detail, me } = model;
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<readonly ChosenAttachment[]>(
    [],
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState<ConversationMessage | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const seenFor = useRef<string | undefined>(undefined);

  // A new thread starts with an empty composer.
  useEffect(() => {
    setDraft("");
    setAttachments([]);
    setMenuOpen(false);
    setReporting(null);
  }, [model.selectedId]);

  // A match's conversation carries its requests to join.
  const conversationId = detail?.conversation.id;
  const match = useMatchStatus(
    detail ? matchOfConversation(detail.conversation) : undefined,
  );
  const joinRequests = match.data?.joinRequests;
  // A card once shown stays for this visit, so an answer is seen landing.
  const shownRequests = useRef<{ thread?: string; ids: Set<string> }>({
    ids: new Set(),
  });
  if (shownRequests.current.thread !== conversationId)
    shownRequests.current = { thread: conversationId, ids: new Set() };

  const items = useMemo(() => {
    if (!detail) return [];
    const rows = buildThreadItems(
      detail.messages,
      model.localForThread,
      detail.participants,
      me,
      new Date(),
    );
    const placed = placeJoinRequests(
      rows,
      joinRequests ?? [],
      detail.conversation.id,
      shownRequests.current.ids,
    );
    for (const item of placed)
      if (item.type === "join-request")
        shownRequests.current.ids.add(item.request.id);
    return placed;
  }, [detail, joinRequests, me, model.localForThread]);

  // Rows present at first load sit still; rows that arrive later rise in.
  if (detail && seenFor.current !== detail.conversation.id) {
    seenFor.current = detail.conversation.id;
    seen.current = new Set(items.map((item) => item.key));
  }
  const arrivedKeys = useMemo(() => {
    const known = seen.current;
    const arrived = new Set<string>();
    if (!known) return arrived;
    for (const item of items) {
      if (item.type !== "day" && !known.has(item.key)) arrived.add(item.key);
    }
    return arrived;
  }, [items]);
  useEffect(() => {
    const known = seen.current;
    if (!known) return;
    const timer = setTimeout(() => {
      for (const item of items) known.add(item.key);
    }, 800);
    return () => clearTimeout(timer);
  }, [items]);

  const reversed = useMemo(() => [...items].reverse(), [items]);

  const attach = useCallback(() => {
    const take = async (pick: () => Promise<PickResult>) => {
      try {
        const result = await pick();
        if (result.kind === "denied") {
          haptics.refused();
          Alert.alert(
            "Photos are off for Duna",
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
        setAttachments((current) => {
          const { added, problem } = admitAttachments(
            current,
            result.files,
            () => Crypto.randomUUID(),
          );
          if (problem) Alert.alert("Some files weren't added", problem);
          return [...current, ...added];
        });
      } catch {
        haptics.refused();
        Alert.alert("That file couldn't be added", "Try a different file.");
      }
    };
    Alert.alert("Add to your message", undefined, [
      {
        text: "Photos or videos",
        onPress: () => void take(() => pickPhotosOrVideos(attachments.length)),
      },
      { text: "Document", onPress: () => void take(pickDocuments) },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [attachments.length, haptics]);

  const send = useCallback(async () => {
    const body = draft;
    const files = attachments;
    haptics.confirmed(1);
    setDraft("");
    const ok = await model.send(body, files, (id, progress) =>
      setAttachments((current) =>
        current.map((item) => (item.id === id ? { ...item, progress } : item)),
      ),
    );
    if (ok) {
      setAttachments([]);
      return;
    }
    haptics.refused();
    if (files.length > 0) {
      // Attachments cannot wait in the outbox: keep them and the words.
      setDraft(body);
      setAttachments(files.map((item) => ({ ...item, progress: 0 })));
    }
  }, [attachments, draft, haptics, model]);

  const cardHandlers = useCallback(
    (message: ConversationMessage) => ({
      onAct: (
        actionId: string,
        actionType: "acknowledge" | "quick-action" | "poll-vote",
      ) => {
        void model.act(message.id, actionId, actionType).then((ok) => {
          if (ok) {
            if (actionType === "acknowledge") haptics.confirmed(2);
          } else haptics.refused();
        });
      },
      onOpen: (href: string) => shell.openPath(href),
      onPrefill: (text: string) => setDraft(text),
      isDone: (actionId: string) =>
        model.acted.has(`${message.id}:${actionId}`),
    }),
    [haptics, model, shell],
  );

  const header = () => {
    if (!detail) {
      return (
        <View
          style={[
            styles.header,
            {
              paddingTop: pane.insets.top + tokens.space["2"],
              paddingHorizontal: tokens.space["3"],
              paddingBottom: tokens.space["2"],
              borderBottomColor: colors.line,
              backgroundColor: colors.surface,
            },
          ]}
        >
          {!sideBySide ? (
            <BackControl onPress={onBack} testID="thread-back" to="Messages" />
          ) : null}
        </View>
      );
    }
    const conversation = detail.conversation;
    const kind = threadKind(conversation);
    const people = otherPeople(conversation, me);
    const counterpart: MessagingPrincipal | undefined = threadCounterpart(
      conversation,
      me,
    );
    const subtitle = [
      THREAD_KIND_LABELS[kind],
      conversation.context && conversation.context.label !== conversation.title
        ? conversation.context.label
        : `${detail.participants.length} people`,
      conversation.muted ? "Muted" : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <View
        style={[
          styles.header,
          {
            paddingTop: pane.insets.top + tokens.space["2"],
            paddingLeft: pane.insets.left + tokens.space["3"],
            paddingRight: pane.insets.right + tokens.space["3"],
            paddingBottom: tokens.space["3"],
            gap: tokens.space["3"],
            borderBottomColor: colors.line,
            backgroundColor: colors.surface,
          },
        ]}
      >
        {!sideBySide ? (
          <BackControl onPress={onBack} testID="thread-back" to="Messages" />
        ) : null}
        {kind === "people" && people.length > 1 ? (
          <GroupMark people={people} size={40} />
        ) : (
          <PrincipalMark principal={counterpart} size={40} />
        )}
        <View accessibilityRole="header" accessible style={styles.fill}>
          <Text numberOfLines={2} variant="phone-body" weight={600}>
            {conversation.title}
          </Text>
          <Text numberOfLines={1} tone="text-2" variant="micro">
            {subtitle}
          </Text>
        </View>
        <HeaderButton
          icon="more"
          label="Thread options"
          hint="Who is here, mute, report and block"
          onPress={() => {
            Keyboard.dismiss();
            setMenuOpen(true);
          }}
          testID="thread-menu-button"
        />
      </View>
    );
  };

  const safety = detail?.conversation.safety.minorPresent ? (
    <Pressable
      accessibilityHint="Shows who else can see this thread"
      accessibilityRole="button"
      onPress={() => setMenuOpen(true)}
      style={[
        styles.safety,
        {
          backgroundColor: colors["positive-wash"],
          paddingHorizontal: tokens.space["4"],
          paddingVertical: tokens.space["3"],
          gap: tokens.space["3"],
        },
      ]}
      testID="youth-safe-notice"
    >
      <Icon name="junior-guardian" size="control" tone="positive" />
      <View style={styles.fill}>
        <Text variant="phone-meta" weight={600}>
          Youth-safe thread
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {large
            ? "Tap to see who else can read it."
            : `Duna checks every message before it is delivered. ${audienceSentence(threadAudience(detail, me))}`}
        </Text>
      </View>
      <Icon name="chevron-right" size="inline" tone="text-3" />
    </Pressable>
  ) : null;

  const support =
    detail?.conversation.type === "support" ? (
      <View
        style={[
          styles.safety,
          {
            backgroundColor: colors["surface-sunken"],
            paddingHorizontal: tokens.space["4"],
            paddingVertical: tokens.space["3"],
            gap: tokens.space["3"],
          },
        ]}
      >
        <View style={styles.fill}>
          <Text variant="phone-meta" weight={600}>
            Duna Support
          </Text>
          <Text tone="text-2" variant="phone-meta">
            Questions about a booking, a payment or your account. For your games
            and plans, ask Duna AI.
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Open Duna AI"
          accessibilityRole="button"
          onPress={() => {
            haptics.selection();
            onOpenAi();
          }}
          style={({ pressed }) => [
            styles.pill,
            {
              backgroundColor: colors.action,
              borderRadius: tokens.radius.pill,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <Text
            style={{ color: colors["on-action"] }}
            variant="phone-meta"
            weight={600}
          >
            Duna AI
          </Text>
        </Pressable>
      </View>
    ) : null;

  let body: ReactNode;
  if (!model.selectedId) {
    body = null;
  } else if (model.threadFailure && !detail) {
    body = (
      <ErrorState
        onRetry={model.reloadThread}
        reference={model.threadFailure.reference}
        secondary={
          sideBySide
            ? undefined
            : { label: "Back to messages", onPress: onBack }
        }
        text="It may have been removed, or the connection dropped."
        title="This conversation didn't open"
      />
    );
  } else if (!detail) {
    body = (
      <LoadingState
        count={4}
        label="Opening conversation"
        loading
        skeleton="lines"
      />
    );
  } else {
    const direct =
      detail.participants.filter(
        (participant) => participant.principal.type !== "agent",
      ).length <= 2;
    body = (
      <FlatList
        contentContainerStyle={{
          paddingHorizontal: tokens.space["3"],
          paddingVertical: tokens.space["3"],
        }}
        data={reversed}
        inverted
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.key}
        ListFooterComponent={
          reversed.length === 0 ? (
            <View
              style={[
                styles.emptyThread,
                { padding: tokens.space["6"], gap: tokens.space["2"] },
              ]}
            >
              <Icon name="message" size="nav" tone="text-2" />
              <Text variant="phone-heading">Say hello</Text>
              <Text tone="text-2" variant="phone-meta">
                Messages you send here reach everyone in this thread.
              </Text>
            </View>
          ) : undefined
        }
        renderItem={({ item }) =>
          item.type === "join-request" ? (
            <View style={{ paddingVertical: tokens.space["2"] }}>
              <JoinRequestCard
                onContinue={(request) =>
                  shell.openPath(
                    `/events/${encodeURIComponent(request.matchSlug)}`,
                  )
                }
                onFindGames={() =>
                  shell.open("discover", { intent: "find-match" })
                }
                request={item.request}
              />
            </View>
          ) : (
            <ThreadRow
              arrived={arrivedKeys.has(item.key)}
              cards={cardHandlers}
              direct={direct}
              item={item}
              me={me}
              onLongPress={(message) => setReporting(message)}
              onRetry={() => {
                haptics.selection();
                void model.retry().then((ok) => {
                  if (!ok) haptics.refused();
                });
              }}
            />
          )
        }
        style={styles.fill}
        testID="thread-messages"
      />
    );
  }

  const composerInset = keyboardShown ? 0 : pane.insets.bottom;
  const content = (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.fill, { backgroundColor: colors.ground }]}
    >
      {/* The thread's header is a light surface: dark status bar text. */}
      {!sideBySide ? (
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      ) : null}
      {header()}
      {safety}
      {support}
      <View style={styles.fill}>{body}</View>
      {model.notice ? (
        <View
          style={{
            paddingHorizontal: tokens.space["3"],
            paddingBottom: tokens.space["2"],
          }}
        >
          <NoticeBar notice={model.notice} onDismiss={model.clearNotice} />
        </View>
      ) : null}
      {detail ? (
        detail.permissions.canPost ? (
          <Composer
            attachments={attachments}
            bottomInset={composerInset}
            canAttach={model.live && detail.conversation.type !== "support"}
            draft={draft}
            onAttach={attach}
            onChangeDraft={setDraft}
            onRemoveAttachment={(id) =>
              setAttachments((current) =>
                current.filter((item) => item.id !== id),
              )
            }
            onSend={() => void send()}
            placeholder={
              detail.conversation.type === "support"
                ? "Ask Duna Support"
                : `Message ${detail.conversation.title}`
            }
            sending={model.sending}
          />
        ) : (
          <ReadOnlyBar
            bottomInset={pane.insets.bottom}
            reason={
              detail.permissions.reason ?? "Only the organisers can post here."
            }
          />
        )
      ) : null}
      {detail ? (
        <ThreadMenuSheet
          detail={detail}
          me={me}
          onBlock={(target) => {
            setMenuOpen(false);
            void model.block(target).then((ok) => {
              if (ok) haptics.confirmed(1);
              else haptics.refused();
            });
          }}
          onClose={() => setMenuOpen(false)}
          onReport={(message) => {
            setMenuOpen(false);
            setTimeout(() => setReporting(message), 350);
          }}
          onToggleMute={() => {
            const muted = !detail.conversation.muted;
            void model.setMuted(detail.conversation.id, muted).then((ok) => {
              if (ok) haptics.confirmed(0);
              else haptics.refused();
            });
          }}
          visible={menuOpen}
        />
      ) : null}
      <ReportSheet
        message={reporting}
        onClose={() => setReporting(null)}
        onSubmit={model.reportMessage}
      />
    </KeyboardAvoidingView>
  );

  return (
    <EdgeSwipeBack enabled={!sideBySide} onBack={onBack} testID="thread-swipe">
      {content}
    </EdgeSwipeBack>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 56,
  },
  safety: { flexDirection: "row", alignItems: "center" },
  pill: { minHeight: 36, paddingHorizontal: 14, justifyContent: "center" },
  emptyThread: { alignItems: "center" },
});
