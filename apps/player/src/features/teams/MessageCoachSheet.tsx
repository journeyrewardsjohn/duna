/**
 * "Message coach" on a not-placed result (TEAMS-FIX): a first message to
 * the club's coaches and staff through `messaging.contactClub` (by the
 * club's public slug, which the result carries only when the club can be
 * messaged). The person writes and presses Send; nothing is sent before.
 * The message id is made once per opening, so a retry never sends twice.
 * On success the conversation opens in Messages.
 */
import * as Crypto from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { AdaptiveSheet, Text, useHaptics, useTheme } from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { CloseControl } from "../../shared/BackControl";
import { Button } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import { failureOf, useTeams, type Failure } from "./use-teams";

export function MessageCoachSheet({
  visible,
  club,
  programTitle,
  onClose,
}: {
  readonly visible: boolean;
  readonly club: { readonly slug: string; readonly name: string };
  readonly programTitle: string;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const shell = useShell();
  const { isOffline } = usePlayerRuntime();
  const teams = useTeams();
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const key = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (visible) return;
    setBody("");
    setFailure(undefined);
    key.current = undefined;
  }, [visible]);

  const send = async () => {
    const text = body.trim();
    if (!text || sending || teams.preview) return;
    key.current ??= Crypto.randomUUID();
    setSending(true);
    setFailure(undefined);
    try {
      const conversationId = await teams.messageClub({
        club: club.slug,
        body: text,
        clientMessageId: key.current,
      });
      haptics.confirmed(2);
      onClose();
      if (conversationId) shell.open("messages", { conversationId });
    } catch (error) {
      haptics.refused();
      setFailure(
        failureOf(error, "player.teams.message_club_failed", isOffline),
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <AdaptiveSheet
      accessibilityLabel="Message coach"
      kind="dialog"
      onClose={onClose}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        keyboardShouldPersistTaps="handled"
        testID="team-message-sheet"
      >
        <View style={[styles.row, { gap: tokens.space["3"] }]}>
          <Text
            accessibilityRole="header"
            style={styles.fill}
            variant="phone-heading"
          >
            Message coach
          </Text>
          <CloseControl onPress={onClose} />
        </View>
        <Text tone="text-2" variant="phone-body">
          {`Your message goes to ${club.name}'s coaches and staff, about ${programTitle}. Replies arrive in Messages.`}
        </Text>
        <DunaTextInput
          accessibilityLabel={`Message to ${club.name}`}
          editable={!sending && !teams.preview}
          maxLength={10_000}
          multiline
          onChangeText={setBody}
          placeholder="Ask what to work on, or about the next step…"
          style={[
            styles.input,
            {
              backgroundColor: colors["surface-sunken"],
              borderRadius: tokens.radius.card,
              padding: tokens.space["4"],
            },
          ]}
          testID="team-message-body"
          value={body}
        />
        {teams.preview ? (
          <Text tone="text-2" variant="phone-meta">
            Sign in to message the club. This preview sends nothing.
          </Text>
        ) : null}
        {failure ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="text-2"
            variant="phone-meta"
          >
            {failure.kind === "offline"
              ? "You're offline. Nothing was sent; send it when the connection returns."
              : failure.kind === "missing"
                ? `${club.name} can't be messaged here right now.`
                : `Your message wasn't sent. Try again. Reference ${failure.reference}.`}
          </Text>
        ) : null}
        <Button
          busy={sending}
          disabled={!body.trim() || teams.preview}
          label={sending ? "Sending…" : `Send to ${club.name}`}
          onPress={() => void send()}
          testID="team-message-send"
        />
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  fill: { flex: 1 },
  input: { minHeight: 120, textAlignVertical: "top" },
});
