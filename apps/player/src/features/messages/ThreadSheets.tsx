/**
 * The thread's menu and the report sheet (M-P6).
 *
 * Menu: who is in the thread (and, for a youth-safe thread, who else can
 * read it), mute or unmute (the Concierge: the thread stays, alerts and
 * outside channels stop), report a message, and block the person or stop a
 * club's messages (confirmed first). Every sheet has Close.
 *
 * Report: which message, why (the server's five categories), a few words
 * (at least ten characters, as the server asks), then Send report. Nothing
 * is sent until the player presses it.
 */
import type {
  ConversationDetail,
  ConversationMessage,
  MessagingPrincipal,
} from "@duna/messaging-client";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  AdaptiveSheet,
  Icon,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { useEffect, useState } from "react";
import { DunaTextInput } from "../score/duna-text";
import {
  audienceSentence,
  messagePreview,
  REPORT_CATEGORIES,
  REPORT_DETAIL_MIN,
  reportableMessage,
  samePrincipal,
  THREAD_KIND_LABELS,
  threadAudience,
  threadKind,
  type ReportCategory,
} from "./messages-model";
import { Button, PrincipalMark } from "./parts";
import { CloseControl } from "../../shared/BackControl";

function SheetHead({
  title,
  onClose,
}: {
  readonly title: string;
  readonly onClose: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.head, { gap: tokens.space["3"] }]}>
      <Text
        accessibilityRole="header"
        style={styles.fill}
        variant="phone-heading"
      >
        {title}
      </Text>
      <CloseControl onPress={onClose} />
    </View>
  );
}

function MenuRow({
  icon,
  title,
  detail,
  onPress,
  danger = false,
  testID,
}: {
  readonly icon: GlyphName;
  readonly title: string;
  readonly detail?: string;
  readonly onPress: () => void;
  readonly danger?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={detail}
      accessibilityLabel={title}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.menuRow,
        {
          gap: tokens.space["3"],
          paddingVertical: tokens.space["3"],
          paddingHorizontal: tokens.space["3"],
          borderRadius: tokens.radius.lg,
          backgroundColor: pressed ? colors["surface-sunken"] : "transparent",
        },
      ]}
      testID={testID}
    >
      <View
        style={[
          styles.menuIcon,
          {
            borderRadius: tokens.radius.lg,
            backgroundColor: danger
              ? colors["danger-wash"]
              : colors["surface-sunken"],
          },
        ]}
      >
        <Icon name={icon} size="control" tone={danger ? "danger" : "text"} />
      </View>
      <View style={styles.fill}>
        <Text
          tone={danger ? "danger" : "text"}
          variant="phone-body"
          weight={600}
        >
          {title}
        </Text>
        {detail ? (
          <Text tone="text-2" variant="phone-meta">
            {detail}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function ThreadMenuSheet({
  visible,
  detail,
  me,
  onClose,
  onToggleMute,
  onReport,
  onBlock,
}: {
  readonly visible: boolean;
  readonly detail: ConversationDetail;
  readonly me: MessagingPrincipal;
  readonly onClose: () => void;
  readonly onToggleMute: () => void;
  readonly onReport: (message: ConversationMessage) => void;
  readonly onBlock: (target: MessagingPrincipal) => void;
}) {
  const { colors, tokens } = useTheme();
  const conversation = detail.conversation;
  const kind = threadKind(conversation);
  const audience = threadAudience(detail, me);
  const reportable = reportableMessage(detail, me);
  const blockTarget = detail.participants
    .map((participant) => participant.principal)
    .find(
      (principal) =>
        principal.type !== "agent" && !samePrincipal(principal, me),
    );
  const others = detail.participants.filter(
    (participant) => !samePrincipal(participant.principal, me),
  );
  return (
    <AdaptiveSheet
      accessibilityLabel="Thread options"
      kind="dialog"
      onClose={onClose}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        testID="thread-menu"
      >
        <SheetHead onClose={onClose} title={conversation.title} />
        <Text tone="text-2" variant="phone-meta">
          {`${THREAD_KIND_LABELS[kind]} · ${detail.participants.length} in this thread`}
        </Text>
        {conversation.safety.minorPresent ? (
          <View
            style={[
              styles.notice,
              {
                backgroundColor: colors["positive-wash"],
                borderRadius: tokens.radius.lg,
                padding: tokens.space["4"],
                gap: tokens.space["2"],
              },
            ]}
            testID="thread-menu-audience"
          >
            <View style={[styles.inline, { gap: tokens.space["2"] }]}>
              <Icon name="junior-guardian" size="control" tone="positive" />
              <Text variant="phone-body" weight={600}>
                Who else can see this thread
              </Text>
            </View>
            <Text variant="phone-meta">{audienceSentence(audience)}</Text>
            <Text tone="text-2" variant="phone-meta">
              A junior player is in this thread, so Duna checks every message
              before it is delivered and their verified guardians receive the
              same conversation. This can't be turned off.
            </Text>
          </View>
        ) : null}
        <View style={{ gap: tokens.space["2"] }}>
          {others.slice(0, 12).map((participant) => (
            <View
              key={`${participant.principal.type}:${participant.principal.id}`}
              style={[styles.inline, { gap: tokens.space["3"] }]}
            >
              <PrincipalMark principal={participant.principal} size={36} />
              <View style={styles.fill}>
                <Text numberOfLines={1} variant="phone-body" weight={600}>
                  {participant.principal.displayName}
                </Text>
                <Text tone="text-2" variant="micro">
                  {participant.role === "guardian"
                    ? "Guardian"
                    : participant.role === "moderator"
                      ? "Staff"
                      : participant.principal.type === "organization"
                        ? "Club"
                        : participant.principal.isProfessional
                          ? "Duna Pro"
                          : "Player"}
                </Text>
              </View>
            </View>
          ))}
        </View>
        <View style={{ gap: tokens.space["1"] }}>
          {conversation.type !== "support" ? (
            <MenuRow
              detail={
                conversation.muted
                  ? "Alerts are off. The thread stays here."
                  : "No alerts or outside messages. The thread stays here."
              }
              icon={conversation.muted ? "message" : "minus"}
              onPress={onToggleMute}
              testID="thread-menu-mute"
              title={conversation.muted ? "Unmute thread" : "Mute thread"}
            />
          ) : null}
          {reportable ? (
            <MenuRow
              detail="Tell Duna's safety team about a message"
              icon="alert"
              onPress={() => onReport(reportable)}
              testID="thread-menu-report"
              title="Report a message"
            />
          ) : null}
          {detail.permissions.canBlock && blockTarget ? (
            <MenuRow
              danger
              detail={
                blockTarget.type === "organization"
                  ? "You keep the bookings you already have"
                  : `${blockTarget.displayName} can no longer message you`
              }
              icon="close"
              onPress={() => {
                Alert.alert(
                  blockTarget.type === "organization"
                    ? `Stop messages from ${blockTarget.displayName}?`
                    : `Block ${blockTarget.displayName}?`,
                  blockTarget.type === "organization"
                    ? "You will no longer receive their messages. Services you already booked stay booked."
                    : "They will no longer be able to message you.",
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text:
                        blockTarget.type === "organization"
                          ? "Stop messages"
                          : "Block",
                      style: "destructive",
                      onPress: () => onBlock(blockTarget),
                    },
                  ],
                );
              }}
              testID="thread-menu-block"
              title={
                blockTarget.type === "organization"
                  ? "Stop messages from this club"
                  : `Block ${blockTarget.displayName.split(/\s+/)[0]}`
              }
            />
          ) : null}
        </View>
      </ScrollView>
    </AdaptiveSheet>
  );
}

type ReportPhase =
  | { readonly kind: "form" }
  | { readonly kind: "sending" }
  | { readonly kind: "sent"; readonly preview: boolean }
  | { readonly kind: "failed"; readonly reference?: string };

export function ReportSheet({
  message,
  onClose,
  onSubmit,
}: {
  readonly message: ConversationMessage | null;
  readonly onClose: () => void;
  readonly onSubmit: (
    messageId: string,
    category: ReportCategory,
    details: string,
  ) => Promise<{
    readonly ok: boolean;
    readonly reference?: string;
    readonly preview?: boolean;
  }>;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [details, setDetails] = useState("");
  const [phase, setPhase] = useState<ReportPhase>({ kind: "form" });
  useEffect(() => {
    if (!message) return;
    setCategory(null);
    setDetails("");
    setPhase({ kind: "form" });
  }, [message]);
  const ready = Boolean(category) && details.trim().length >= REPORT_DETAIL_MIN;
  const submit = async () => {
    if (!message || !category || !ready) return;
    setPhase({ kind: "sending" });
    const result = await onSubmit(message.id, category, details);
    if (result.ok) {
      haptics.confirmed(2);
      setPhase({ kind: "sent", preview: Boolean(result.preview) });
    } else {
      haptics.refused();
      setPhase({ kind: "failed", reference: result.reference });
    }
  };
  return (
    <AdaptiveSheet
      accessibilityLabel="Report a message"
      kind="dialog"
      onClose={onClose}
      visible={Boolean(message)}
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        keyboardShouldPersistTaps="handled"
        testID="report-sheet"
      >
        <SheetHead onClose={onClose} title="Report a message" />
        {phase.kind === "sent" ? (
          <View style={{ gap: tokens.space["3"] }}>
            <View style={[styles.inline, { gap: tokens.space["2"] }]}>
              <Icon name="success" size="nav" tone="positive" />
              <Text variant="phone-heading">Report sent</Text>
            </View>
            <Text tone="text-2" variant="phone-body">
              {phase.preview
                ? "This is a preview, so nothing was sent. Signed in, the report goes to Duna's safety team."
                : "Duna's safety team will review it. You can also mute the thread or block the sender from the thread menu."}
            </Text>
            <Button label="Done" onPress={onClose} />
          </View>
        ) : message ? (
          <>
            <View
              style={[
                styles.quote,
                {
                  backgroundColor: colors["surface-sunken"],
                  borderRadius: tokens.radius.lg,
                  padding: tokens.space["3"],
                  gap: tokens.space["1"],
                },
              ]}
            >
              <Text tone="text-2" variant="micro" weight={600}>
                {message.sender.displayName}
              </Text>
              <Text numberOfLines={3} variant="phone-meta">
                {messagePreview(message)}
              </Text>
            </View>
            <View
              accessibilityRole="radiogroup"
              style={{ gap: tokens.space["2"] }}
            >
              <Text variant="phone-body" weight={600}>
                What is wrong?
              </Text>
              {REPORT_CATEGORIES.map((option) => {
                const selected = option.value === category;
                return (
                  <Pressable
                    accessibilityLabel={option.label}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    key={option.value}
                    onPress={() => {
                      haptics.selection();
                      setCategory(option.value);
                    }}
                    style={({ pressed }) => [
                      styles.inline,
                      {
                        gap: tokens.space["3"],
                        minHeight: 48,
                        paddingHorizontal: tokens.space["3"],
                        borderRadius: tokens.radius.lg,
                        borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                        borderColor: selected ? colors.action : colors.line,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                    testID={`report-${option.value}`}
                  >
                    <View
                      style={[
                        styles.radio,
                        {
                          borderColor: selected
                            ? colors.action
                            : colors["line-strong"],
                        },
                      ]}
                    >
                      {selected ? (
                        <View
                          style={[
                            styles.radioDot,
                            { backgroundColor: colors.action },
                          ]}
                        />
                      ) : null}
                    </View>
                    <Text style={styles.fill} variant="phone-body">
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ gap: tokens.space["2"] }}>
              <Text variant="phone-body" weight={600}>
                Tell us what happened
              </Text>
              <DunaTextInput
                accessibilityHint={`At least ${REPORT_DETAIL_MIN} characters`}
                accessibilityLabel="What happened"
                maxLength={2000}
                multiline
                onChangeText={setDetails}
                placeholder="A few words help the team act quickly"
                style={[
                  styles.details,
                  {
                    backgroundColor: colors["surface-sunken"],
                    borderRadius: tokens.radius.lg,
                    padding: tokens.space["3"],
                  },
                ]}
                testID="report-details"
                value={details}
              />
              <Text tone="text-3" variant="micro">
                {details.trim().length < REPORT_DETAIL_MIN
                  ? `At least ${REPORT_DETAIL_MIN} characters`
                  : "The team sees this message, the thread and what you write."}
              </Text>
            </View>
            {phase.kind === "failed" ? (
              <View
                style={[
                  styles.inline,
                  {
                    gap: tokens.space["2"],
                    backgroundColor: colors["danger-wash"],
                    borderRadius: tokens.radius.lg,
                    padding: tokens.space["3"],
                  },
                ]}
              >
                <Icon name="alert" size="control" tone="danger" />
                <View style={styles.fill}>
                  <Text variant="phone-meta" weight={600}>
                    The report didn't send. Try again.
                  </Text>
                  {phase.reference ? (
                    <Text family="mono" tone="text-2" variant="micro">
                      {`Reference ${phase.reference}`}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}
            <Button
              busy={phase.kind === "sending"}
              disabled={!ready}
              kind="danger"
              label={
                phase.kind === "sending" ? "Sending report" : "Send report"
              }
              onPress={() => void submit()}
              testID="report-send"
            />
          </>
        ) : null}
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center" },
  inline: { flexDirection: "row", alignItems: "center" },
  notice: {},
  menuRow: { flexDirection: "row", alignItems: "center", minHeight: 56 },
  menuIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  quote: {},
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 12, height: 12, borderRadius: 6 },
  details: { minHeight: 96, textAlignVertical: "top" },
});
