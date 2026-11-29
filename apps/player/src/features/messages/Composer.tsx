/**
 * The composer (M-P6): add a photo, video or document, write, press Send.
 * It sits above the keyboard (the thread's KeyboardAvoidingView lifts it) and
 * grows to five lines before it scrolls. Chosen files show in a rail with
 * their upload progress while sending. Nothing leaves the phone until Send.
 */
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { DunaTextInput } from "../score/duna-text";
import {
  attachmentSizeLabel,
  isSendable,
  type ChosenAttachment,
} from "./messages-model";

export function Composer({
  draft,
  onChangeDraft,
  attachments,
  onAttach,
  onRemoveAttachment,
  onSend,
  sending,
  placeholder,
  bottomInset,
  canAttach,
}: {
  readonly draft: string;
  readonly onChangeDraft: (text: string) => void;
  readonly attachments: readonly ChosenAttachment[];
  readonly onAttach: () => void;
  readonly onRemoveAttachment: (id: string) => void;
  readonly onSend: () => void;
  readonly sending: boolean;
  readonly placeholder: string;
  readonly bottomInset: number;
  readonly canAttach: boolean;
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
                    name={attachment.kind === "video" ? "film" : "waiver"}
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
                  hitSlop={8}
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
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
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
        <View
          style={[
            styles.field,
            {
              backgroundColor: colors["surface-sunken"],
              borderRadius: tokens.radius["2xl"],
              paddingHorizontal: tokens.space["4"],
            },
          ]}
        >
          <DunaTextInput
            accessibilityLabel="Message"
            maxLength={4000}
            multiline
            onChangeText={onChangeDraft}
            placeholder={placeholder}
            style={styles.input}
            testID="composer-input"
            value={draft}
          />
        </View>
        <Pressable
          accessibilityLabel={sending ? "Sending" : "Send"}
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

/** Where the composer would be when the player cannot post here. */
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
    >
      <Icon name="info" size="control" tone="text-2" />
      <Text style={styles.chosenText} tone="text-2" variant="phone-meta">
        {reason}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { borderTopWidth: StyleSheet.hairlineWidth },
  readOnly: { flexDirection: "row", alignItems: "center" },
  row: { flexDirection: "row", alignItems: "flex-end" },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  field: { flex: 1, minHeight: 44, justifyContent: "center" },
  input: { maxHeight: 132, paddingTop: 11, paddingBottom: 11 },
  chosen: { flexDirection: "row", alignItems: "center", minWidth: 180 },
  chosenText: { flex: 1, minWidth: 0 },
  thumb: { width: 44, height: 44 },
  center: { alignItems: "center", justifyContent: "center" },
  remove: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
});
