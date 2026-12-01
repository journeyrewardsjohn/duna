/**
 * New message (M-P6): choose people you follow who follow you back (a
 * minor's verified guardian is included and every message is checked), or
 * jump to one of your Duna groups, or, for a Duna Pro, write to all your
 * followers. Two or more people make a group with an optional name. The
 * thread opens when the player presses the button; nothing is sent.
 */
import type {
  ConversationSummary,
  MessagingComposeOptions,
} from "@duna/messaging-client";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  AdaptiveSheet,
  EmptyState,
  Icon,
  LoadingState,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useEffect, useMemo, useState } from "react";
import { DunaTextInput } from "../score/duna-text";
import { threadKind } from "./messages-model";
import { Button, Chip, PrincipalMark } from "./parts";
import { KIND_ICONS } from "./ThreadList";
import { CloseControl } from "../../shared/BackControl";

export function NewConversationSheet({
  visible,
  options,
  groups,
  preview,
  onClose,
  onOpenThread,
  onCreate,
}: {
  readonly visible: boolean;
  readonly options?: MessagingComposeOptions;
  readonly groups: readonly ConversationSummary[];
  readonly preview: boolean;
  readonly onClose: () => void;
  readonly onOpenThread: (conversationId: string) => void;
  readonly onCreate: (input: {
    readonly recipientIds: readonly string[];
    readonly followerBroadcast: boolean;
    readonly title: string;
  }) => Promise<string | undefined>;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [followers, setFollowers] = useState(false);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [previewNote, setPreviewNote] = useState(false);

  useEffect(() => {
    if (visible) return;
    setSearch("");
    setChosen([]);
    setFollowers(false);
    setTitle("");
    setPreviewNote(false);
  }, [visible]);

  const candidates = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (options?.candidates ?? []).filter((candidate) =>
      needle
        ? candidate.principal.displayName.toLowerCase().includes(needle)
        : true,
    );
  }, [options?.candidates, search]);
  const contextual = groups
    .filter(
      (conversation) => conversation.type !== "support" && conversation.context,
    )
    .slice(0, 10);
  const ready = followers || chosen.length > 0;
  const chosenNames = (options?.candidates ?? [])
    .filter((candidate) => chosen.includes(candidate.principal.id))
    .map((candidate) => candidate.principal.displayName);

  const create = async () => {
    if (!ready || creating) return;
    if (preview) {
      setPreviewNote(true);
      return;
    }
    setCreating(true);
    const id = await onCreate({
      recipientIds: chosen,
      followerBroadcast: followers,
      title:
        title.trim() ||
        (followers ? "My followers" : chosenNames.join(", ").slice(0, 160)),
    });
    setCreating(false);
    if (id) {
      haptics.confirmed(2);
      onClose();
    } else haptics.refused();
  };

  return (
    <AdaptiveSheet
      accessibilityLabel="New message"
      kind="dialog"
      onClose={onClose}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        testID="new-message-sheet"
      >
        <View style={[styles.inline, { gap: tokens.space["3"] }]}>
          <Text
            accessibilityRole="header"
            style={styles.fill}
            variant="phone-heading"
          >
            {chosen.length > 1 ? "New group" : "New message"}
          </Text>
          <CloseControl onPress={onClose} />
        </View>
        <View
          style={[
            styles.inline,
            {
              backgroundColor: colors["surface-sunken"],
              borderRadius: tokens.radius.pill,
              paddingHorizontal: tokens.space["4"],
              gap: tokens.space["2"],
              minHeight: 48,
            },
          ]}
        >
          <Icon name="search" size="control" tone="text-2" />
          <DunaTextInput
            accessibilityLabel="Search people"
            autoCorrect={false}
            onChangeText={setSearch}
            placeholder="Search people you follow"
            style={styles.fill}
            value={search}
          />
        </View>
        {chosenNames.length > 0 ? (
          <View style={[styles.wrap, { gap: tokens.space["2"] }]}>
            {chosenNames.map((name) => (
              <Chip
                key={name}
                label={name}
                tone="on-action-soft"
                wash="action-soft"
              />
            ))}
          </View>
        ) : null}
        {contextual.length > 0 && !search.trim() ? (
          <View style={{ gap: tokens.space["2"] }}>
            <Text family="mono" tone="text-2" variant="micro">
              YOUR DUNA GROUPS
            </Text>
            <ScrollView
              contentContainerStyle={{ gap: tokens.space["2"] }}
              horizontal
              showsHorizontalScrollIndicator={false}
            >
              {contextual.map((conversation) => (
                <Pressable
                  accessibilityLabel={`Open ${conversation.title}`}
                  accessibilityRole="button"
                  key={conversation.id}
                  onPress={() => {
                    haptics.selection();
                    onOpenThread(conversation.id);
                  }}
                  style={({ pressed }) => [
                    styles.group,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.line,
                      borderRadius: tokens.radius.xl,
                      padding: tokens.space["3"],
                      gap: tokens.space["2"],
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Icon
                    name={KIND_ICONS[threadKind(conversation)]}
                    size="control"
                  />
                  <Text numberOfLines={2} variant="phone-meta" weight={600}>
                    {conversation.context?.label ?? conversation.title}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
        {options?.canBroadcastFollowers ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: followers }}
            onPress={() => {
              haptics.selection();
              setFollowers((current) => !current);
              setChosen([]);
            }}
            style={[
              styles.inline,
              {
                gap: tokens.space["3"],
                padding: tokens.space["3"],
                borderRadius: tokens.radius.lg,
                borderWidth: followers ? 1.5 : StyleSheet.hairlineWidth,
                borderColor: followers ? colors.action : colors.line,
              },
            ]}
          >
            <Icon name="users" size="control" />
            <View style={styles.fill}>
              <Text variant="phone-body" weight={600}>
                All my followers
              </Text>
              <Text tone="text-2" variant="phone-meta">
                {`${options.followerCount} follower${options.followerCount === 1 ? "" : "s"} · Duna Pro announcement`}
              </Text>
            </View>
            {followers ? (
              <Icon name="check" size="control" tone="action" />
            ) : null}
          </Pressable>
        ) : null}
        {!followers ? (
          <View style={{ gap: tokens.space["1"] }}>
            <Text family="mono" tone="text-2" variant="micro">
              PEOPLE
            </Text>
            {!options ? (
              <LoadingState
                count={3}
                label="Loading people"
                loading
                skeleton="row"
              />
            ) : candidates.length === 0 ? (
              <EmptyState
                compact
                text="Member chats need a mutual follow. You can still reply in your event and lesson threads."
                title={
                  search.trim()
                    ? "No one by that name"
                    : "No one to message yet"
                }
              />
            ) : (
              candidates.map((candidate) => {
                const selected = chosen.includes(candidate.principal.id);
                return (
                  <Pressable
                    accessibilityLabel={`${candidate.principal.displayName}${candidate.isMinor ? ", guardian included" : ""}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    key={candidate.principal.id}
                    onPress={() => {
                      haptics.selection();
                      setChosen((current) =>
                        selected
                          ? current.filter(
                              (id) => id !== candidate.principal.id,
                            )
                          : [...current, candidate.principal.id],
                      );
                    }}
                    style={({ pressed }) => [
                      styles.inline,
                      {
                        gap: tokens.space["3"],
                        paddingVertical: tokens.space["2"],
                        paddingHorizontal: tokens.space["2"],
                        minHeight: 56,
                        borderRadius: tokens.radius.lg,
                        backgroundColor: selected
                          ? colors["action-soft"]
                          : pressed
                            ? colors["surface-sunken"]
                            : "transparent",
                      },
                    ]}
                  >
                    <PrincipalMark principal={candidate.principal} size={44} />
                    <View style={styles.fill}>
                      <Text variant="phone-body" weight={600}>
                        {candidate.principal.displayName}
                      </Text>
                      <Text tone="text-2" variant="phone-meta">
                        {candidate.isMinor
                          ? "Follows you back · Guardian included"
                          : candidate.principal.isProfessional
                            ? "Follows you back · Duna Pro"
                            : "Follows you back"}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.tick,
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
                        <Icon
                          color={colors["on-action"]}
                          name="check"
                          size="chip"
                        />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        ) : null}
        {chosen.length > 1 || followers ? (
          <View style={{ gap: tokens.space["2"] }}>
            <Text variant="phone-body" weight={600}>
              Name it (optional)
            </Text>
            <DunaTextInput
              accessibilityLabel="Group name"
              maxLength={160}
              onChangeText={setTitle}
              placeholder={
                followers ? "A note for my followers" : "Saturday doubles"
              }
              style={[
                styles.input,
                {
                  backgroundColor: colors["surface-sunken"],
                  borderRadius: tokens.radius.lg,
                  paddingHorizontal: tokens.space["3"],
                },
              ]}
              value={title}
            />
          </View>
        ) : null}
        <View
          style={[
            styles.inline,
            { gap: tokens.space["2"], alignItems: "flex-start" },
          ]}
        >
          <Icon name="junior-guardian" size="inline" tone="text-2" />
          <Text style={styles.fill} tone="text-2" variant="micro">
            Member chats need a mutual follow. When a junior is in a chat, Duna
            adds their verified guardian and checks every message before it is
            delivered.
          </Text>
        </View>
        {previewNote ? (
          <Text tone="text-2" variant="phone-meta">
            This is a preview. Signed in, this opens the conversation.
          </Text>
        ) : null}
        <Button
          busy={creating}
          disabled={!ready}
          label={
            creating
              ? "Opening"
              : followers
                ? "Open follower announcement"
                : chosen.length > 1
                  ? "Start group"
                  : "Start conversation"
          }
          onPress={() => void create()}
          testID="new-message-create"
        />
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  inline: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  group: { width: 148, borderWidth: StyleSheet.hairlineWidth },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  input: { minHeight: 48 },
});
