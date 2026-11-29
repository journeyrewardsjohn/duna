/**
 * One row of a thread (M-P6): a day separator, someone's message (their
 * avatar at the end of a run, their name at its start in a group), or the
 * player's own message with its delivery state. Cards and attachments sit
 * under the words. A message that arrived while the thread was open rises
 * in from the composer; nothing waits on the motion.
 */
import type {
  ConversationMessage,
  MessageAttachment,
  MessagingPrincipal,
} from "@duna/messaging-client";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";
import { Icon, Rise, Text, useHaptics, useTheme } from "@duna/ui/native";
import { MessageCard, type CardHandlers } from "./MessageCards";
import {
  attachmentSizeLabel,
  deliveryLabel,
  messageTime,
  type DeliveryState,
  type LocalMessage,
  type ThreadItem,
} from "./messages-model";
import { PrincipalMark } from "./parts";

function AttachmentView({
  attachment,
  mine,
}: {
  readonly attachment: MessageAttachment;
  readonly mine: boolean;
}) {
  const { colors, tokens } = useTheme();
  const available = Boolean(attachment.downloadUrl);
  const open = () => {
    if (attachment.downloadUrl) void Linking.openURL(attachment.downloadUrl);
  };
  if (attachment.kind === "image" && attachment.downloadUrl) {
    return (
      <Pressable
        accessibilityLabel={`Photo ${attachment.fileName}. Opens it`}
        accessibilityRole="imagebutton"
        onPress={open}
      >
        <Image
          accessibilityIgnoresInvertColors
          resizeMode="cover"
          source={{ uri: attachment.downloadUrl }}
          style={[styles.image, { borderRadius: tokens.radius.lg }]}
        />
      </Pressable>
    );
  }
  const status = !available
    ? attachment.safetyStatus === "blocked"
      ? "Blocked by safety review"
      : attachment.safetyStatus !== "safe"
        ? "In safety review"
        : "Not available right now"
    : attachment.kind === "video"
      ? "Tap to play"
      : "Tap to open";
  const ink = mine ? colors["on-action"] : colors.text;
  return (
    <Pressable
      accessibilityLabel={`${attachment.fileName}, ${attachmentSizeLabel(attachment.byteSize)}. ${status}`}
      accessibilityRole="button"
      disabled={!available}
      onPress={open}
      style={[
        styles.file,
        {
          borderRadius: tokens.radius.lg,
          backgroundColor: mine
            ? "rgba(244,242,236,0.12)"
            : colors["surface-sunken"],
          gap: tokens.space["3"],
          padding: tokens.space["3"],
        },
      ]}
    >
      <Icon
        color={ink}
        name={attachment.kind === "video" ? "film" : "waiver"}
        size="control"
      />
      <View style={styles.fill}>
        <Text
          numberOfLines={1}
          style={{ color: ink }}
          variant="phone-meta"
          weight={600}
        >
          {attachment.fileName}
        </Text>
        <Text
          style={{ color: ink, opacity: 0.75 }}
          variant="micro"
        >{`${attachmentSizeLabel(attachment.byteSize)} · ${status}`}</Text>
      </View>
    </Pressable>
  );
}

function DeliveryLine({
  state,
  direct,
  onRetry,
}: {
  readonly state: DeliveryState;
  readonly direct: boolean;
  readonly onRetry?: () => void;
}) {
  const { tokens } = useTheme();
  const failed = state.kind === "failed";
  const tone = failed
    ? "danger"
    : state.kind === "read"
      ? "action"
      : state.kind === "held"
        ? "warning"
        : "text-3";
  const icon =
    state.kind === "read" || state.kind === "delivered"
      ? "check"
      : failed
        ? "alert"
        : state.kind === "sent"
          ? "check"
          : "clock";
  const content = (
    <View style={[styles.delivery, { gap: tokens.space["1"] }]}>
      <Icon name={icon} size="chip" tone={tone} />
      <Text tone={tone} variant="micro" weight={failed ? 600 : 400}>
        {deliveryLabel(state, direct)}
      </Text>
    </View>
  );
  if (!failed || !onRetry) return content;
  return (
    <Pressable
      accessibilityHint="Sends it again"
      accessibilityLabel="Not sent. Retry"
      accessibilityRole="button"
      hitSlop={8}
      onPress={onRetry}
    >
      {content}
    </Pressable>
  );
}

export function ThreadRow({
  item,
  me,
  direct,
  arrived,
  cards,
  onLongPress,
  onRetry,
}: {
  readonly item: ThreadItem;
  readonly me: MessagingPrincipal;
  /** A one-to-one thread: no names over bubbles; "Read" without names. */
  readonly direct: boolean;
  /** Arrived while the thread was open: rises in. */
  readonly arrived: boolean;
  readonly cards: (message: ConversationMessage) => CardHandlers;
  readonly onLongPress: (message: ConversationMessage) => void;
  readonly onRetry: (local: LocalMessage) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();

  if (item.type === "day") {
    return (
      <View
        accessibilityRole="header"
        style={[styles.day, { paddingVertical: tokens.space["3"] }]}
      >
        <Text family="mono" tone="text-3" variant="micro">
          {item.label.toUpperCase()}
        </Text>
      </View>
    );
  }

  const mine = item.type === "local" || item.mine;
  const body =
    item.type === "local"
      ? item.local.body
      : item.message.status === "removed"
        ? undefined
        : item.message.body;
  const attachments =
    item.type === "local" ? item.local.attachments : item.message.attachments;
  const widgets = item.type === "message" ? item.message.widgets : [];
  const firstInRun = item.type === "message" ? item.firstInRun : false;
  const lastInRun = item.lastInRun;
  const createdAt =
    item.type === "local" ? item.local.createdAt : item.message.createdAt;
  const delivery: DeliveryState | undefined =
    item.type === "local"
      ? { kind: item.local.state }
      : item.mine
        ? item.delivery
        : undefined;
  const sender = item.type === "message" ? item.message.sender : me;
  const removed = item.type === "message" && item.message.status === "removed";
  const showName = !mine && !direct && firstInRun;
  const showDelivery =
    mine &&
    delivery &&
    (lastInRun || delivery.kind === "failed" || delivery.kind === "queued");
  const bubbleFill = mine ? colors.action : colors.surface;
  const ink = mine ? colors["on-action"] : colors.text;
  const hasWords = Boolean(body) || removed;

  const content = (
    <View
      style={[
        styles.row,
        mine ? styles.rowMine : null,
        {
          gap: tokens.space["2"],
          marginTop: firstInRun ? tokens.space["3"] : 2,
        },
      ]}
      testID={
        item.type === "local" ? "local-message" : `message-${item.message.id}`
      }
    >
      {!mine ? (
        <View style={styles.avatarSlot}>
          {lastInRun ? <PrincipalMark principal={sender} size={32} /> : null}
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
        {showName ? (
          <Text numberOfLines={1} tone="text-2" variant="micro" weight={600}>
            {sender.displayName}
          </Text>
        ) : null}
        {hasWords || attachments.length > 0 ? (
          <Pressable
            accessibilityHint={
              !mine && item.type === "message"
                ? "Hold to report this message"
                : undefined
            }
            accessibilityLabel={`${mine ? "You" : sender.displayName}: ${removed ? "Message removed" : (body ?? `${attachments.length} attachment${attachments.length === 1 ? "" : "s"}`)}. ${messageTime(createdAt)}`}
            delayLongPress={400}
            disabled={mine || item.type !== "message"}
            onLongPress={() => {
              if (item.type !== "message" || mine) return;
              haptics.confirmed(1);
              onLongPress(item.message);
            }}
            style={[
              styles.bubble,
              {
                backgroundColor: bubbleFill,
                borderColor: mine ? "transparent" : colors.line,
                borderWidth: mine ? 0 : StyleSheet.hairlineWidth,
                borderRadius: tokens.radius["2xl"],
                borderBottomRightRadius:
                  mine && lastInRun ? 6 : tokens.radius["2xl"],
                borderBottomLeftRadius:
                  !mine && lastInRun ? 6 : tokens.radius["2xl"],
                paddingHorizontal: tokens.space["4"],
                paddingVertical: tokens.space["3"],
                gap: tokens.space["2"],
                opacity:
                  item.type === "local" && item.local.state !== "failed"
                    ? 0.85
                    : 1,
              },
            ]}
          >
            {removed ? (
              <Text style={{ color: ink, opacity: 0.7 }} variant="phone-body">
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
          </Pressable>
        ) : null}
        {item.type === "message" && widgets.length > 0 ? (
          <View style={[styles.cards, { gap: tokens.space["2"] }]}>
            {widgets.map((widget, index) => (
              <MessageCard
                handlers={cards(item.message)}
                index={index}
                key={`${item.message.id}:widget:${index}`}
                widget={widget}
              />
            ))}
          </View>
        ) : null}
        {lastInRun && !mine ? (
          <Text tabular tone="text-3" variant="micro">
            {messageTime(createdAt)}
          </Text>
        ) : null}
        {showDelivery && delivery ? (
          <View style={[styles.deliveryRow, { gap: tokens.space["2"] }]}>
            {lastInRun ? (
              <Text tabular tone="text-3" variant="micro">
                {messageTime(createdAt)}
              </Text>
            ) : null}
            <DeliveryLine
              direct={direct}
              onRetry={
                item.type === "local" ? () => onRetry(item.local) : undefined
              }
              state={delivery}
            />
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
  day: { alignItems: "center" },
  row: { flexDirection: "row", alignItems: "flex-end" },
  rowMine: { justifyContent: "flex-end" },
  avatarSlot: { width: 32 },
  column: { maxWidth: "82%", alignItems: "flex-start", flexShrink: 1 },
  columnMine: { alignItems: "flex-end" },
  columnWide: { width: "82%" },
  bubble: {},
  cards: { alignSelf: "stretch" },
  image: { width: 220, height: 160 },
  file: { flexDirection: "row", alignItems: "center", minWidth: 200 },
  delivery: { flexDirection: "row", alignItems: "center" },
  deliveryRow: { flexDirection: "row", alignItems: "center" },
});
