/**
 * A player's (or a team's) page in an event, pushed from Find a player.
 * Back returns to the search with its results still there.
 */
import { useContext } from "react";
import { ScrollView, View } from "react-native";
import { EmptyState, useTheme } from "@duna/ui/native";
import { RouteEntryContext } from "../../app/ShellContext";
import { usePaneEdges } from "../../app/ui";
import { parseSubject, PlayerDay } from "./PlayerDay";

export function EventPlayerScreen() {
  const entry = useContext(RouteEntryContext);
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  const subject = parseSubject(entry?.subject);
  return (
    <View style={{ flex: 1, backgroundColor: colors.ground }}>
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
      >
        {subject && entry?.targetId ? (
          <PlayerDay
            slug={entry.targetId}
            subject={subject}
            topInset={edges.top}
          />
        ) : (
          <EmptyState
            style={{ marginTop: edges.top + tokens.space["8"] }}
            text="Go back and choose someone from the search."
            title="No player chosen"
          />
        )}
      </ScrollView>
    </View>
  );
}
