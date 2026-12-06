/**
 * Messages (M-P6): the player's conversations with clubs, coaches, event
 * organisers and match groups, with Duna AI one tap away. A whole-window
 * route (`messages`): one pane at a time on iPhone and the closed Duo (the
 * list, then a thread with Back and the edge swipe); the list and the thread
 * side by side on the open Duo and iPad. A push notification's deep link
 * (`duna://messages/<id>`) opens its thread; Back returns to the list and
 * Close returns to where the player was.
 */
import { StyleSheet, View } from "react-native";
import { AdaptiveScaffold, Icon, Text, useTheme } from "@duna/ui/native";
import { useRegionLayout } from "@duna/ui/native/layout";
import { useContext, useEffect, useState } from "react";
import { shellPlan } from "../../app/layout-plan";
import { RouteEntryContext, useShell } from "../../app/ShellContext";
import { useRouteMemory } from "../../app/use-route-memory";
import { NewConversationSheet } from "./NewConversationSheet";
import { ThreadList } from "./ThreadList";
import { useJoinRequests } from "../shared-bookings/use-shared-bookings";
import { MatchRequestsRow, MatchRequestsThread } from "./MatchRequests";
import { ThreadView } from "./ThreadView";
import { useMessages } from "./use-messages";

function ChooseThread() {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.center,
        { padding: tokens.space["8"], gap: tokens.space["3"] },
      ]}
      testID="messages-choose"
    >
      <Icon name="message" size="nav" tone="text-2" />
      <Text variant="phone-heading">Choose a conversation</Text>
      <Text style={styles.centerText} tone="text-2" variant="phone-body">
        Club and coach threads stay with the booking, lesson or event they are
        about.
      </Text>
    </View>
  );
}

export function MessagesScreen() {
  const shell = useShell();
  const entry = useContext(RouteEntryContext);
  const region = useRegionLayout();
  const plan = shellPlan(region.layout);
  const sideBySide = plan.sideBySide;
  const conversationId =
    entry?.conversationId && entry.conversationId !== "support"
      ? entry.conversationId
      : undefined;
  // The open thread is remembered for this open of Messages: a match or a
  // booking opened from a thread covers Messages, and Back returns to the
  // thread, not to the list.
  const [thread, rememberThread] = useRouteMemory<string | null>(
    "thread",
    conversationId ?? null,
  );
  const model = useMessages({
    initialConversationId: thread ?? undefined,
    initialSupport: entry?.conversationId === "support" && !thread,
    onUnreadCountChange: shell.setUnreadMessages,
  });
  const selectedId = model.selectedId ?? null;
  useEffect(() => {
    if (selectedId !== thread) rememberThread(selectedId);
  }, [rememberThread, selectedId, thread]);
  const [composing, setComposing] = useState(false);
  // "Match requests" (SPLIT): a pinned row and its thread of request cards.
  const requests = useJoinRequests();
  const [requestsOpen, setRequestsOpen] = useState(false);
  useEffect(() => {
    if (selectedId) setRequestsOpen(false);
  }, [selectedId]);
  const showRequests = requestsOpen && !model.selectedId;
  const close = () => shell.closeWindow();
  const openAi = () => shell.open("ai");

  return (
    <View
      onLayout={region.onLayout}
      ref={region.ref}
      style={styles.fill}
      testID="messages-screen"
    >
      <AdaptiveScaffold
        detail={
          model.selectedId ? (
            <ThreadView
              model={model}
              onBack={() => model.select(undefined)}
              onOpenAi={openAi}
              sideBySide={sideBySide}
            />
          ) : showRequests ? (
            <MatchRequestsThread
              onBack={() => setRequestsOpen(false)}
              onContinue={(request) =>
                shell.openPath(
                  `/events/${encodeURIComponent(request.matchSlug)}`,
                )
              }
              onFindGames={() =>
                shell.open("discover", { intent: "find-match" })
              }
              requests={requests}
              sideBySide={sideBySide}
            />
          ) : null
        }
        emptyDetail={sideBySide ? <ChooseThread /> : null}
        layout={region.layout}
        primary={
          <ThreadList
            model={model}
            onClose={close}
            onCompose={() => {
              model.loadComposeOptions();
              setComposing(true);
            }}
            onOpenAi={openAi}
            pinned={
              <MatchRequestsRow
                onPress={() => {
                  model.select(undefined);
                  setRequestsOpen(true);
                }}
                requests={requests.data ?? []}
                selected={sideBySide && showRequests}
              />
            }
            sideBySide={sideBySide}
          />
        }
      />
      <NewConversationSheet
        groups={model.conversations}
        onClose={() => setComposing(false)}
        onCreate={model.createConversation}
        onOpenThread={(id) => {
          setComposing(false);
          model.select(id);
        }}
        options={model.composeOptions}
        preview={model.preview}
        visible={composing}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  centerText: { textAlign: "center" },
});
