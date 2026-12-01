/**
 * The one gentle reminder: location is off and there is something to check
 * in to today. A small card above the tab bar, shown once on this device and
 * never again, whatever the answer. It does not block anything.
 */
import { Rise, Text, useHaptics, useTheme } from "@duna/ui/native";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CloseControl } from "../../shared/BackControl";

export function LocationReminder({
  visible,
  onOpen,
  onDismiss,
}: {
  readonly visible: boolean;
  readonly onOpen: () => void;
  readonly onDismiss: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  if (!visible) return null;
  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.host,
        { bottom: insets.bottom + 72, padding: tokens.space["4"] },
      ]}
    >
      <Rise>
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
              borderRadius: tokens.radius.xl,
              padding: tokens.space["3"],
              gap: tokens.space["2"],
            },
          ]}
          testID="location-reminder"
        >
          <Pressable
            accessibilityHint="Explains what Duna uses location for before anything is asked"
            accessibilityLabel="Check in when you arrive today. See how it works"
            accessibilityRole="button"
            onPress={() => {
              haptics.selection();
              onOpen();
            }}
            style={styles.fill}
          >
            <Text variant="phone-body" weight={600}>
              Check in when you arrive today?
            </Text>
            <Text tone="text-2" variant="phone-meta">
              Location is off for Duna. See how it works.
            </Text>
          </Pressable>
          <CloseControl label="Dismiss" onPress={onDismiss} />
        </View>
      </Rise>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: "absolute", left: 0, right: 0 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  fill: { flex: 1, gap: 2 },
});
