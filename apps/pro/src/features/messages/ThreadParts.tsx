/**
 * The parts of a Pro thread, mirroring the Player's Messages: a day line,
 * someone's message (their mark at the end of a run, their name at its
 * start), the club's own message with what it still says about itself, the
 * cards a message carries (read as results: the club does not vote), its
 * attachments, the composer and the bar shown when the club cannot post.
 */
import type {
  ConversationMessage,
  MessageAttachment,
  MessageWidget,
} from "@duna/messaging-client";
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Icon, Rise, Text, useHaptics, useTheme } from "@duna/ui/native";
import { Avatar } from "../../shared/Avatar";
import { DunaTextInput } from "../session/duna-text";
import {
  attachmentSizeLabel,
  attachmentStatusWords,
  dateTimeWords,
  isSendable,
  localStateWords,
  messageStatusWords,
  messageTime,
  moneyWords,
  pollFootnote,
  pollRows,
  requestStatusWords,
  widgetLabel,
  type ChosenAttachment,
  type ThreadItem,
} from "./messages-model";

export function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function AttachmentView({
  attachment,
  mine,
}: {
  readonly attachment: MessageAttachment;
  readonly mine: boolean;
}) {
  const { colors, tokens } = useTheme();
  const url = attachment.downloadUrl;
  const open = () => {
    if (url) void Linking.openURL(url);
  };
  if (attachment.kind === "image" && url) {
    return (
      <Pressable
        accessibilityLabel={`Photo ${attachment.fileName}. Opens it`}
        accessibilityRole="imagebutton"
        onPress={open}
      >
        <Image
          accessibilityIgnoresInvertColors
          resizeMode="cover"
          source={{ uri: url }}
          style={[styles.image, { borderRadius: tokens.radius.lg }]}
        />
      </Pressable>
    );
  }
  const status = attachmentStatusWords(attachment);
  const ink = mine ? colors["on-action"] : colors.text;
  return (
    <Pressable
      accessibilityLabel={`${attachment.fileName}, ${attachmentSizeLabel(attachment.byteSize)}. ${status}`}
      accessibilityRole="button"
      disabled={!url}
      onPress={open}
      style={[
        styles.file,
        {
          borderRadius: tokens.radius.lg,
          borderColor: mine ? colors["glass-edge"] : colors.line,
          gap: tokens.space["3"],
          padding: tokens.space["3"],
        },
      ]}
    >
      <Icon
        color={ink}
        name={attachment.kind === "video" ? "film" : "upload"}
        size="control"
      />
      <View style={styles.fill}>
        <Text style={{ color: ink }} variant="phone-meta" weight={600}>
          {attachment.fileName}
        </Text>
        <Text
          style={{ color: ink }}
          variant="micro"
        >{`${attachmentSizeLabel(attachment.byteSize)} · ${status}`}</Text>
      </View>
    </Pressable>
  );
}

/** A card in a message, read as the club sees it. */
export function WidgetCard({ widget }: { readonly widget: MessageWidget }) {
  const { colors, tokens } = useTheme();
  const frame = {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: tokens.radius.xl,
    padding: tokens.space["3"],
    gap: tokens.space["2"],
  };
  const head = (
    <Text tone="text-2" variant="phone-meta" weight={600}>
      {widgetLabel(widget)}
    </Text>
  );
  const title =
    "title" in widget && widget.title ? (
      <Text variant="phone-body" weight={600}>
        {widget.title}
      </Text>
    ) : null;

  if (widget.kind === "poll") {
    return (
      <View style={[styles.card, frame]} testID="message-poll">
        {head}
        {title}
        {pollRows(widget).map((row) => (
          <View
            accessibilityLabel={`${row.label}: ${row.votes} ${row.votes === 1 ? "vote" : "votes"}${row.voters ? `. ${row.voters}` : ""}`}
            accessible
            key={row.id}
            style={{ gap: tokens.space["1"] }}
          >
            <View style={[styles.between, { gap: tokens.space["2"] }]}>
              <Text style={styles.fill} variant="phone-meta">
                {row.label}
              </Text>
              <Text tabular variant="phone-meta" weight={600}>
                {row.share === undefined
                  ? String(row.votes)
                  : `${row.votes} · ${row.share}%`}
              </Text>
            </View>
            <View
              style={[
                styles.track,
                { backgroundColor: colors["surface-sunken"] },
              ]}
            >
              <View
                style={[
                  styles.trackFill,
                  {
                    backgroundColor: colors.action,
                    width: `${row.share ?? 0}%`,
                  },
                ]}
              />
            </View>
            {row.voters ? (
              <Text tone="text-2" variant="micro">
                {row.voters}
              </Text>
            ) : null}
          </View>
        ))}
        <Text tone="text-2" variant="micro">
          {pollFootnote(widget)}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.card, frame]}>
      {head}
      {title}
      {widget.kind === "schedule-change" ? (
        <Text variant="phone-meta">
          {widget.previousStartsAt
            ? `${dateTimeWords(widget.previousStartsAt)} moves to ${dateTimeWords(widget.startsAt)}`
            : dateTimeWords(widget.startsAt)}
        </Text>
      ) : null}
      {widget.kind === "event-update" ? (
        <>
          {widget.detail ? (
            <Text variant="phone-meta">{widget.detail}</Text>
          ) : null}
          {widget.startsAt || widget.location ? (
            <Text tone="text-2" variant="phone-meta">
              {[
                widget.startsAt ? dateTimeWords(widget.startsAt) : undefined,
                widget.location,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          ) : null}
        </>
      ) : null}
      {widget.kind === "resource-card" && widget.detail ? (
        <Text variant="phone-meta">{widget.detail}</Text>
      ) : null}
      {widget.kind === "payment-request" ? (
        <View style={[styles.between, { gap: tokens.space["2"] }]}>
          <Text tabular variant="phone-body" weight={600}>
            {moneyWords(widget.amountMinor, widget.currency)}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {requestStatusWords(widget.status)}
          </Text>
        </View>
      ) : null}
      {widget.kind === "form-request" ? (
        <>
          {widget.description ? (
            <Text variant="phone-meta">{widget.description}</Text>
          ) : null}
          <Text tone="text-2" variant="phone-meta">
            {requestStatusWords(widget.status)}
          </Text>
        </>
      ) : null}
      {widget.kind === "score-update" ? (
        <Text
          accessibilityLabel={`${widget.homeLabel} ${widget.homeScore}, ${widget.awayLabel} ${widget.awayScore}`}
          family="mono"
          tabular
          variant="phone-body"
          weight={600}
        >
          {`${widget.homeLabel} ${widget.homeScore} – ${widget.awayScore} ${widget.awayLabel}`}
        </Text>
      ) : null}
      {widget.kind === "quick-actions" ? (
        <Text tone="text-2" variant="phone-meta">
          {widget.actions.map((action) => action.label).join(" · ")}
        </Text>
      ) : null}
    </View>
  );
}

export function ThreadRow({
  item,
  showNames,
  arrived,
  onRetry,
}: {
  readonly item: ThreadItem;
  /** A group: the sender's name sits over the first bubble of a run. */
  readonly showNames: boolean;
  /** Arrived while the thread was open: rises in. */
  readonly arrived: boolean;
  readonly onRetry: () => void;
}) {
  const { colors, tokens } = useTheme();

  if (item.type === "day") {
    return (
      <View
        accessibilityRole="header"
        style={[styles.day, { paddingVertical: tokens.space["3"] }]}
      >
        <Text tone="text-2" variant="micro" weight={600}>
          {item.label}
        </Text>
      </View>
    );
  }

  const mine = item.type === "local" || item.mine;
  const message: ConversationMessage | undefined =
    item.type === "message" ? item.message : undefined;
  const removed = message?.status === "removed";
  const body = message
    ? removed
      ? undefined
      : message.body
    : item.type === "local"
      ? item.item.input.body
      : undefined;
  const attachments = message && !removed ? message.attachments : [];
  const widgets = message && !removed ? message.widgets : [];
  const createdAt =
    message?.createdAt ?? (item.type === "local" ? item.item.queuedAt : "");
  const firstInRun = item.type === "message" ? item.firstInRun : false;
  const status = message
    ? messageStatusWords(message)
    : item.type === "local"
      ? localStateWords(item.state)
      : undefined;
  const failed = item.type === "local" && item.state === "failed";
  const ink = mine ? colors["on-action"] : colors.text;
  const sender = message?.sender.displayName ?? "Your club";
  const spoken = `${mine ? "Your club" : sender}: ${
    removed
      ? "Message removed"
      : (body ??
        (attachments.length
          ? `${attachments.length} ${attachments.length === 1 ? "attachment" : "attachments"}`
          : ""))
  }. ${messageTime(createdAt)}${status ? `. ${status}` : ""}`;

  const content = (
    <View
      style={[
        styles.row,
        mine ? styles.rowMine : null,
        {
          gap: tokens.space["2"],
          marginTop: firstInRun ? tokens.space["3"] : tokens.space["1"],
        },
      ]}
      testID={message ? `message-${message.id}` : "local-message"}
    >
      {!mine ? (
        <View style={styles.avatarSlot}>
          {item.lastInRun && message ? (
            <Avatar
              id={message.sender.id}
              initials={initialsOf(sender)}
              size={32}
            />
          ) : null}
        </View>
      ) : null}
      <View
        style={[
          styles.column,
          mine ? styles.columnMine : null,
          widgets.length > 0 ? styles.columnWide : null,
          { gap: tokens.space["1"] },
        ]}
      >
        {!mine && showNames && firstInRun ? (
          <Text tone="text-2" variant="micro" weight={600}>
            {sender}
          </Text>
        ) : null}
        {body || removed || attachments.length > 0 ? (
          <View
            accessibilityLabel={spoken}
            accessible
            style={{
              backgroundColor: mine ? colors.action : colors.surface,
              borderColor: mine ? colors.action : colors.line,
              borderWidth: StyleSheet.hairlineWidth,
              borderRadius: tokens.radius["2xl"],
              borderBottomRightRadius:
                mine && item.lastInRun ? 6 : tokens.radius["2xl"],
              borderBottomLeftRadius:
                !mine && item.lastInRun ? 6 : tokens.radius["2xl"],
              paddingHorizontal: tokens.space["4"],
              paddingVertical: tokens.space["3"],
              gap: tokens.space["2"],
            }}
          >
            {removed ? (
              <Text style={{ color: ink }} variant="phone-body">
                Message removed
              </Text>
            ) : body ? (
              <Text selectable style={{ color: ink }} variant="phone-body">
                {body}
              </Text>
            ) : null}
            {attachments.map((attachment) => (
              <AttachmentView
                attachment={attachment}
                key={attachment.id}
                mine={mine}
              />
            ))}
          </View>
        ) : null}
        {widgets.length > 0 ? (
          <View style={[styles.cards, { gap: tokens.space["2"] }]}>
            {widgets.map((widget, index) => (
              <WidgetCard key={`${item.key}:${index}`} widget={widget} />
            ))}
          </View>
        ) : null}
        {item.lastInRun || status ? (
          <View style={[styles.metaRow, { gap: tokens.space["2"] }]}>
            {item.lastInRun && createdAt ? (
              <Text tabular tone="text-2" variant="micro">
                {messageTime(createdAt)}
              </Text>
            ) : null}
            {status ? (
              failed ? (
                <Pressable
                  accessibilityLabel="Not sent. Try again"
                  accessibilityRole="button"
                  hitSlop={12}
                  onPress={onRetry}
                  style={[styles.metaRow, { gap: tokens.space["1"] }]}
                  testID="message-retry"
                >
                  <Icon name="alert" size="chip" tone="danger" />
                  <Text tone="danger" variant="micro" weight={600}>
                    {status}
                  </Text>
                </Pressable>
              ) : (
                <View style={[styles.metaRow, { gap: tokens.space["1"] }]}>
                  <Icon name="clock" size="chip" tone="text-2" />
                  <Text tone="text-2" variant="micro">
                    {status}
                  </Text>
                </View>
              )
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );

  if (!arrived) return content;
  return (
    <Rise from="bottom" mode="lift">
      {content}
    </Rise>
  );
}

export function Composer({
  draft,
  onChangeDraft,
  attachments,
  onAttach,
  onRemoveAttachment,
  onSend,
  sending,
  bottomInset,
  canAttach,
  sendLabel,
}: {
  readonly draft: string;
  readonly onChangeDraft: (text: string) => void;
  readonly attachments: readonly ChosenAttachment[];
  readonly onAttach: () => void;
  readonly onRemoveAttachment: (id: string) => void;
  readonly onSend: () => void;
  readonly sending: boolean;
  readonly bottomInset: number;
  readonly canAttach: boolean;
  /** "Send", or "Review and send" when more than one person receives it. */
  readonly sendLabel: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ready = isSendable(draft, attachments.length) && !sending;
  return (
    <View
      style={[
        styles.shell,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          paddingTop: tokens.space["2"],
          paddingBottom: bottomInset + tokens.space["2"],
          paddingHorizontal: tokens.space["3"],
          gap: tokens.space["2"],
        },
      ]}
      testID="composer"
    >
      {attachments.length > 0 ? (
        <ScrollView
          contentContainerStyle={{ gap: tokens.space["2"] }}
          horizontal
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={false}
        >
          {attachments.map((attachment) => (
            <View
              key={attachment.id}
              style={[
                styles.chosen,
                {
                  backgroundColor: colors["surface-sunken"],
                  borderRadius: tokens.radius.lg,
                  padding: tokens.space["2"],
                  gap: tokens.space["2"],
                },
              ]}
            >
              {attachment.kind === "image" ? (
                <Image
                  accessibilityIgnoresInvertColors
                  source={{ uri: attachment.uri }}
                  style={[styles.thumb, { borderRadius: tokens.radius.md }]}
                />
              ) : (
                <View
                  style={[
                    styles.thumb,
                    styles.center,
                    {
                      borderRadius: tokens.radius.md,
                      backgroundColor: colors.surface,
                    },
                  ]}
                >
                  <Icon
                    name={attachment.kind === "video" ? "film" : "upload"}
                    size="control"
                  />
                </View>
              )}
              <View style={styles.chosenText}>
                <Text numberOfLines={1} variant="phone-meta" weight={600}>
                  {attachment.fileName}
                </Text>
                <Text tabular tone="text-2" variant="micro">
                  {sending
                    ? `${Math.round(attachment.progress * 100)}% uploaded`
                    : attachmentSizeLabel(attachment.byteSize)}
                </Text>
              </View>
              {!sending ? (
                <Pressable
                  accessibilityLabel={`Remove ${attachment.fileName}`}
                  accessibilityRole="button"
                  hitSlop={10}
                  onPress={() => {
                    haptics.selection();
                    onRemoveAttachment(attachment.id);
                  }}
                  style={styles.remove}
                >
                  <Icon name="close" size="inline" tone="text-2" />
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      ) : null}
      <View style={[styles.composeRow, { gap: tokens.space["2"] }]}>
        {canAttach ? (
          <Pressable
            accessibilityHint="Choose photos, videos or a document"
            accessibilityLabel="Add an attachment"
            accessibilityRole="button"
            disabled={sending}
            onPress={() => {
              haptics.selection();
              onAttach();
            }}
            style={({ pressed }) => [
              styles.round,
              {
                backgroundColor: colors["surface-sunken"],
                opacity: sending ? 0.4 : pressed ? 0.7 : 1,
              },
            ]}
            testID="composer-attach"
          >
            <Icon name="plus" size="control" />
          </Pressable>
        ) : null}
        <View style={styles.fill}>
          <DunaTextInput
            accessibilityLabel="Message"
            maxLength={4000}
            multiline
            onChangeText={onChangeDraft}
            placeholder="Write a message"
            style={[styles.input, { borderRadius: tokens.radius.xl }]}
            testID="composer-input"
            value={draft}
          />
        </View>
        <Pressable
          accessibilityLabel={sending ? "Sending" : sendLabel}
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready, busy: sending }}
          disabled={!ready}
          onPress={onSend}
          style={({ pressed }) => [
            styles.round,
            {
              backgroundColor: ready ? colors.action : colors["surface-sunken"],
              opacity: pressed ? 0.75 : 1,
            },
          ]}
          testID="composer-send"
        >
          <Icon
            color={ready ? colors["on-action"] : colors["text-3"]}
            name="send"
            size="control"
          />
        </Pressable>
      </View>
    </View>
  );
}

/** Where the composer would be when the club cannot post here. */
export function ReadOnlyBar({
  reason,
  bottomInset,
}: {
  readonly reason: string;
  readonly bottomInset: number;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={[
        styles.shell,
        styles.readOnly,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          paddingTop: tokens.space["3"],
          paddingBottom: bottomInset + tokens.space["3"],
          paddingHorizontal: tokens.space["4"],
          gap: tokens.space["2"],
        },
      ]}
      testID="thread-read-only"
    >
      <Icon name="info" size="control" tone="text-2" />
      <Text style={styles.fill} tone="text-2" variant="phone-meta">
        {reason}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  day: { alignItems: "center" },
  row: { flexDirection: "row", alignItems: "flex-end" },
  rowMine: { justifyContent: "flex-end" },
  avatarSlot: { width: 32 },
  column: { maxWidth: "82%", alignItems: "flex-start", flexShrink: 1 },
  columnMine: { alignItems: "flex-end" },
  columnWide: { width: "82%" },
  cards: { alignSelf: "stretch" },
  card: { borderWidth: StyleSheet.hairlineWidth, alignSelf: "stretch" },
  between: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  trackFill: { height: 6, borderRadius: 3 },
  image: { width: 220, height: 160 },
  file: {
    flexDirection: "row",
    alignItems: "center",
    minWidth: 200,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  shell: { borderTopWidth: StyleSheet.hairlineWidth },
  readOnly: { flexDirection: "row", alignItems: "center" },
  composeRow: { flexDirection: "row", alignItems: "flex-end" },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  input: { maxHeight: 132, minHeight: 48 },
  chosen: { flexDirection: "row", alignItems: "center", minWidth: 180 },
  chosenText: { flex: 1, minWidth: 0 },
  thumb: { width: 44, height: 44 },
  center: { alignItems: "center", justifyContent: "center" },
  remove: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
