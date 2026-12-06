/**
 * The thread list (M-P6). A Night Court band holds the way out (Close), the
 * Messages / Duna AI switch, New message, the one title and search; the
 * threads sit on the reading ground below it. Each row says who it is with
 * (club monogram, a person's photo or initials, a pair of avatars for a
 * group, the Duna mark for Duna Support), the last line, the time, unread,
 * and what kind of thread it is. Pull to refresh. Designed loading, empty,
 * search-empty, offline and error states.
 */
import type { ConversationSummary } from "@duna/messaging-client";
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import {
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  OfflineState,
  Rise,
  Text,
  ThemeOverride,
  Title,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DunaTextInput } from "../score/duna-text";
import {
  filterThreads,
  listTimeLabel,
  otherPeople,
  THREAD_KIND_LABELS,
  threadCounterpart,
  threadKind,
  threadPreview,
  type ThreadKind,
} from "./messages-model";
import {
  Chip,
  GroupMark,
  HeaderButton,
  PrincipalMark,
  SpaceSwitch,
  UnreadBadge,
  useLargeText,
} from "./parts";
import type { MessagesModel } from "./use-messages";
import { CloseControl } from "../../shared/BackControl";

export const KIND_ICONS: Readonly<Record<ThreadKind, GlyphName>> = {
  club: "venue",
  lesson: "lesson",
  match: "ball",
  tournament: "tournament",
  league: "league",
  people: "users",
  duna: "thread",
};

function ThreadRow({
  conversation,
  model,
  selected,
  onPress,
  index,
  intro,
}: {
  readonly conversation: ConversationSummary;
  readonly model: MessagesModel;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly index: number;
  readonly intro: boolean;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const large = useLargeText();
  const kind = threadKind(conversation);
  const counterpart = threadCounterpart(conversation, model.me);
  const people = otherPeople(conversation, model.me);
  const unread = conversation.unreadCount > 0;
  const time = conversation.lastMessage
    ? listTimeLabel(conversation.lastMessage.createdAt, new Date())
    : "";
  const preview = threadPreview(conversation, model.me);
  const showGroup = kind === "people" && people.length > 1;
  const contextLabel =
    conversation.context && conversation.context.label !== conversation.title
      ? conversation.context.label
      : undefined;
  const label = [
    conversation.title,
    THREAD_KIND_LABELS[kind],
    unread ? `${conversation.unreadCount} unread` : null,
    conversation.safety.minorPresent ? "Youth-safe" : null,
    conversation.muted ? "Muted" : null,
    preview,
    time,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <Rise
      appear={intro && index < 8}
      delay={intro ? index * 60 : 0}
      mode="lift"
    >
      <Pressable
        accessibilityHint="Opens the conversation"
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => {
          haptics.selection();
          onPress();
        }}
        style={({ pressed }) => [
          styles.row,
          {
            gap: tokens.space["3"],
            paddingHorizontal: tokens.space["3"],
            paddingVertical: tokens.space["3"],
            borderRadius: tokens.radius.xl,
            backgroundColor: selected
              ? colors["action-soft"]
              : pressed
                ? colors["surface-sunken"]
                : "transparent",
          },
        ]}
        testID={`thread-row-${conversation.id}`}
      >
        {showGroup ? (
          <GroupMark people={people} size={52} />
        ) : (
          <PrincipalMark principal={counterpart} size={52} />
        )}
        <View style={styles.rowBody}>
          <View style={large ? styles.rowStack : styles.rowTop}>
            <Text
              numberOfLines={large ? 3 : 1}
              style={styles.shrink}
              tone={selected ? "on-action-soft" : "text"}
              variant="phone-body"
              weight={unread ? 700 : 600}
            >
              {conversation.title}
            </Text>
            <Text
              tabular
              tone={unread ? "action" : "text-3"}
              variant="phone-meta"
              weight={unread ? 600 : 400}
            >
              {time}
            </Text>
          </View>
          <View style={styles.rowTop}>
            <Text
              numberOfLines={2}
              style={styles.shrink}
              tone={unread ? "text" : "text-2"}
              variant="phone-meta"
            >
              {preview}
            </Text>
            {unread ? <UnreadBadge count={conversation.unreadCount} /> : null}
          </View>
          <View style={[styles.chips, { gap: tokens.space["1"] }]}>
            <Chip icon={KIND_ICONS[kind]} label={THREAD_KIND_LABELS[kind]} />
            {contextLabel ? <Chip label={contextLabel} /> : null}
            {conversation.safety.minorPresent ? (
              <Chip
                icon="junior-guardian"
                label="Youth-safe"
                tone="positive"
                wash="positive-wash"
              />
            ) : null}
            {conversation.muted ? <Chip icon="minus" label="Muted" /> : null}
          </View>
        </View>
      </Pressable>
    </Rise>
  );
}

export function ThreadList({
  model,
  sideBySide,
  onClose,
  onOpenAi,
  onCompose,
  pinned,
}: {
  readonly model: MessagesModel;
  /** A row above every thread ("Match requests"). */
  readonly pinned?: ReactNode;
  readonly sideBySide: boolean;
  readonly onClose: () => void;
  readonly onOpenAi: () => void;
  readonly onCompose: () => void;
}) {
  const { colors, tokens, scheme } = useTheme();
  const pane = usePane();
  const [query, setQuery] = useState("");
  const intro = useRef(true);
  useEffect(() => {
    const timer = setTimeout(() => {
      intro.current = false;
    }, 1500);
    return () => clearTimeout(timer);
  }, []);
  const shown = useMemo(
    () => filterThreads(model.conversations, query),
    [model.conversations, query],
  );
  const unread = model.inbox?.totalUnread ?? 0;
  const band =
    scheme === "dark" ? colors["surface-raised"] : tokens.brand["night-court"];

  const header = (
    <ThemeOverride theme="dark">
      <View
        style={[
          styles.band,
          {
            backgroundColor: band,
            paddingTop: pane.insets.top + tokens.space["2"],
            paddingLeft: pane.insets.left + tokens.space["4"],
            paddingRight: pane.insets.right + tokens.space["4"],
            paddingBottom: tokens.space["4"],
            gap: tokens.space["4"],
          },
        ]}
      >
        <View style={styles.bandTop}>
          <CloseControl
            label="Close Messages"
            onPress={onClose}
            testID="messages-close"
            tone="surface"
          />
          <SpaceSwitch
            onChange={(space) => {
              if (space === "ai") onOpenAi();
            }}
            onDark
            value="messages"
          />
          <HeaderButton
            icon="plus"
            label="New message"
            onDark
            onPress={onCompose}
            testID="messages-compose"
          />
        </View>
        <View style={{ gap: tokens.space["1"] }}>
          <Title style={{ color: tokens.brand.salt }}>Messages</Title>
          <Text style={{ color: tokens.brand.dune }} variant="phone-meta">
            {(model.loading && !model.inbox) || model.conversations.length === 0
              ? "Clubs, coaches and the people you play with"
              : unread > 0
                ? `${unread} unread · Clubs, coaches and your groups`
                : "You're all caught up"}
          </Text>
        </View>
        <View
          style={[
            styles.search,
            {
              backgroundColor: "rgba(244,242,236,0.10)",
              borderRadius: tokens.radius.pill,
              paddingHorizontal: tokens.space["4"],
              gap: tokens.space["2"],
            },
          ]}
        >
          <Icon color={tokens.brand.dune} name="search" size="control" />
          <DunaTextInput
            accessibilityLabel="Search messages"
            autoCorrect={false}
            clearButtonMode="while-editing"
            onChangeText={setQuery}
            placeholder="Search people, clubs and threads"
            placeholderTextColor="rgba(244,242,236,0.6)"
            returnKeyType="search"
            style={[styles.fill, { color: tokens.brand.salt }]}
            testID="messages-search"
            value={query}
          />
        </View>
      </View>
    </ThemeOverride>
  );

  const banners = (
    <View style={{ gap: tokens.space["2"] }}>
      {model.offline ? (
        <OfflineState
          compact
          lastFreshAt={model.lastFreshAt}
          onRetry={() => void model.refresh()}
          queued={model.queuedCount}
        />
      ) : model.queuedCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void model.retry()}
          style={[
            styles.notice,
            {
              backgroundColor: colors["warning-wash"],
              borderRadius: tokens.radius.lg,
              padding: tokens.space["3"],
              gap: tokens.space["2"],
            },
          ]}
        >
          <Icon name="clock" size="control" tone="warning" />
          <Text style={styles.fill} variant="phone-meta" weight={600}>
            {`${model.queuedCount} message${model.queuedCount === 1 ? "" : "s"} waiting to send · Tap to retry`}
          </Text>
        </Pressable>
      ) : null}
      {model.live && model.notificationsEnabled === false ? (
        <View
          style={[
            styles.notice,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
              borderWidth: StyleSheet.hairlineWidth,
              borderRadius: tokens.radius.lg,
              padding: tokens.space["3"],
              gap: tokens.space["3"],
            },
          ]}
        >
          <Icon name="message" size="control" />
          <View style={styles.fill}>
            <Text variant="phone-meta" weight={600}>
              Message alerts
            </Text>
            <Text tone="text-2" variant="phone-meta">
              Hear from your clubs and coaches when Duna is closed.
            </Text>
          </View>
          <Pressable
            accessibilityLabel="Turn on message alerts"
            accessibilityRole="button"
            disabled={model.enablingNotifications}
            onPress={() => void model.enableNotifications()}
            style={({ pressed }) => [
              styles.smallButton,
              {
                backgroundColor: colors.action,
                borderRadius: tokens.radius.pill,
                opacity: pressed || model.enablingNotifications ? 0.7 : 1,
              },
            ]}
          >
            <Text
              style={{ color: colors["on-action"] }}
              variant="phone-meta"
              weight={600}
            >
              {model.enablingNotifications ? "Turning on" : "Turn on"}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {model.inboxFailure && model.inbox ? (
        <ErrorState
          compact
          onRetry={() => void model.refresh()}
          reference={model.inboxFailure.reference}
          text="Showing what was last synced. Anything you wrote is saved."
          title="Messages didn't refresh"
        />
      ) : null}
    </View>
  );

  let empty: ReactNode;
  if (model.loading && !model.inbox) {
    empty = (
      <LoadingState count={5} label="Loading messages" loading skeleton="row" />
    );
  } else if (model.inboxFailure && !model.inbox) {
    empty = (
      <ErrorState
        onRetry={() => void model.refresh()}
        reference={model.inboxFailure.reference}
        text="Check your connection and try again. Anything you wrote is saved."
        title="Messages didn't load"
      />
    );
  } else if (query.trim()) {
    empty = (
      <EmptyState
        action={{ label: "Clear search", onPress: () => setQuery("") }}
        text="Try a club, a coach, a player or an event."
        title={`Nothing matches "${query.trim()}"`}
      />
    );
  } else {
    empty = (
      <EmptyState
        action={{ label: "New message", onPress: onCompose }}
        text="Threads start when you book, register, take a lesson or follow someone who follows you back."
        title="No conversations yet"
      />
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.ground }]}>
      {header}
      <FlatList
        contentContainerStyle={{
          paddingTop: tokens.space["3"],
          paddingBottom: pane.insets.bottom + tokens.space["8"],
          paddingLeft: pane.insets.left + tokens.space["2"],
          paddingRight: pane.insets.right + tokens.space["2"],
          gap: tokens.space["1"],
          flexGrow: 1,
        }}
        data={model.inbox ? shown : []}
        keyExtractor={(item) => item.id}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={empty}
        ListHeaderComponent={
          <>
            {pinned}
            <View style={{ paddingHorizontal: tokens.space["2"] }}>
              {banners}
            </View>
          </>
        }
        refreshControl={
          <RefreshControl
            accessibilityLabel="Refresh messages"
            onRefresh={() => void model.refresh()}
            refreshing={model.refreshing}
            tintColor={colors.action}
          />
        }
        renderItem={({ item, index }) => (
          <ThreadRow
            conversation={item}
            index={index}
            intro={intro.current}
            model={model}
            onPress={() => model.select(item.id)}
            selected={sideBySide && model.selectedId === item.id}
          />
        )}
        style={styles.fill}
        testID="thread-list"
      />
      {model.notice && !model.selectedId ? (
        <View
          style={{
            paddingHorizontal: tokens.space["4"],
            paddingBottom: pane.insets.bottom + tokens.space["3"],
          }}
        >
          <NoticeBar notice={model.notice} onDismiss={model.clearNotice} />
        </View>
      ) : null}
    </View>
  );
}

/** A failure or a note, with its reference, that the person dismisses. */
export function NoticeBar({
  notice,
  onDismiss,
}: {
  readonly notice: { readonly message: string; readonly reference: string };
  readonly onDismiss: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        {
          backgroundColor: colors["danger-wash"],
          borderRadius: tokens.radius.lg,
          padding: tokens.space["3"],
          gap: tokens.space["2"],
        },
      ]}
      testID="messages-notice"
    >
      <Icon name="alert" size="control" tone="danger" />
      <View style={styles.fill}>
        <Text variant="phone-meta" weight={600}>
          {notice.message}
        </Text>
        {notice.reference ? (
          <Text family="mono" tone="text-2" variant="micro">
            {`Reference ${notice.reference}`}
          </Text>
        ) : null}
      </View>
      <Pressable
        accessibilityLabel="Dismiss"
        accessibilityRole="button"
        hitSlop={10}
        onPress={onDismiss}
        style={styles.dismiss}
      >
        <Icon name="close" size="inline" tone="text-2" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  band: {},
  bandTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  search: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  row: { flexDirection: "row", alignItems: "flex-start" },
  rowBody: { flex: 1, gap: 4, minWidth: 0 },
  rowStack: { gap: 2 },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", marginTop: 2 },
  notice: { flexDirection: "row", alignItems: "center" },
  smallButton: {
    minHeight: 36,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
  dismiss: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
});
