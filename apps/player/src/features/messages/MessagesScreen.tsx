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
import { useContext, useState } from "react";
import { shellPlan } from "../../app/layout-plan";
import { RouteEntryContext, useShell } from "../../app/ShellContext";
import { NewConversationSheet } from "./NewConversationSheet";
import { ThreadList } from "./ThreadList";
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
  const model = useMessages({
    initialConversationId: conversationId,
    initialSupport: entry?.conversationId === "support",
    onUnreadCountChange: shell.setUnreadMessages,
  });
  const [composing, setComposing] = useState(false);
  const close = () => shell.dispatch({ type: "close-window" });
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
