/**
 * The balance and the plain sentence about it (M-TOUR): wherever a pick can
 * be made or a balance is shown, this says what credits are. They are
 * free-play only: never bought, never sent to anyone, never worth anything.
 */
import { StyleSheet, View } from "react-native";
import { NumberRoll, Text, useTheme } from "@duna/ui/native";
import { CREDITS_SENTENCE } from "./pick-model";

export function CreditsNote({
  balance,
  preview = false,
  testID,
}: {
  /** Undefined while the balance is not known: only the sentence shows. */
  readonly balance?: number;
  /** The preview's picks are examples. */
  readonly preview?: boolean;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["1"] }} testID={testID}>
      {balance === undefined ? null : (
        <View style={[styles.row, { gap: tokens.space["2"] }]}>
          <NumberRoll
            format={(value) =>
              Math.floor(Number(value)).toLocaleString("en-US")
            }
            unit="free-play credits"
            value={Math.floor(balance)}
            variant="figure-sm"
          />
          <Text tone="text-2" variant="phone-meta">
            free-play credits
          </Text>
        </View>
      )}
      <Text tone="text-2" variant="phone-meta">
        {preview
          ? `${CREDITS_SENTENCE} This is a preview: picks here are examples and nothing is saved.`
          : CREDITS_SENTENCE}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap" },
});
