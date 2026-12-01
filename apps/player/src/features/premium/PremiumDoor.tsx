/**
 * The one way into the Premium screen from a place that says Premium is
 * needed: a quiet button that opens the screen with what the person was
 * doing, so the confirmation there leads back.
 */
import { useShell } from "../../app/ShellContext";
import { Button } from "../messages/parts";
import type { PremiumReason } from "./purchase-flow";

export function PremiumDoor({
  reason,
  label = "See Duna Premium",
  testID = "premium-door",
}: {
  readonly reason: PremiumReason;
  readonly label?: string;
  readonly testID?: string;
}) {
  const shell = useShell();
  return (
    <Button
      icon="member-card"
      kind="quiet"
      label={label}
      onPress={() => shell.open("premium", { subject: reason })}
      testID={testID}
    />
  );
}
