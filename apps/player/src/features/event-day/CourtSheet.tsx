/**
 * "Take me there": the player's court on the venue's map, large enough to
 * read at arm's length, with the same sentence as the day. Closing returns
 * to the day; nothing here can be lost.
 */
import { ScrollView, StyleSheet, View } from "react-native";
import {
  AdaptiveSheet,
  CourtMap,
  Rise,
  Surface,
  Text,
  useTheme,
} from "@duna/ui/native";
import { Button } from "../messages/parts";
import type { CourtsView } from "./day-model";
import { CloseControl } from "../../shared/BackControl";

export function CourtSheet({
  visible,
  onClose,
  courtName,
  line,
  up,
  courts,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly courtName: string;
  readonly line: string;
  readonly up: string | null;
  readonly courts: CourtsView | null;
}) {
  const { colors, tokens } = useTheme();
  return (
    <AdaptiveSheet
      accessibilityLabel={`${courtName} on the map`}
      kind="dialog"
      onClose={onClose}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        testID="court-sheet"
      >
        <View style={[styles.head, { gap: tokens.space["3"] }]}>
          <View style={styles.fill}>
            <Text accessibilityRole="header" variant="phone-heading">
              {courtName}
            </Text>
            <Text tone="text-2" variant="phone-body">
              {line}
            </Text>
          </View>
          <CloseControl onPress={onClose} />
        </View>
        {courts ? (
          <Rise>
            <Surface
              style={{ padding: tokens.space["4"], gap: tokens.space["3"] }}
              variant="night-court"
            >
              <CourtMap
                columns={courts.courts.length > 8 ? 8 : 4}
                courts={courts.courts}
                live={courts.live}
                mine={courts.mine}
              />
              <Text style={{ color: colors["on-sf-muted"] }} variant="micro">
                Your court is lit. A dot marks a court in play.
              </Text>
            </Surface>
          </Rise>
        ) : (
          <Text tone="text-2" variant="phone-body">
            The venue's court map is not available. Look for the sign that says{" "}
            {courtName}.
          </Text>
        )}
        {up ? (
          <Text variant="phone-body" weight={600}>
            {up}
          </Text>
        ) : null}
        <Button label="Done" onPress={onClose} testID="court-sheet-done" />
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "flex-start" },
  fill: { flex: 1 },
});
