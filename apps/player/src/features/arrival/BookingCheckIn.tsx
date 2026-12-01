/**
 * "Check in" on a booking, for a thing that is on today. With location on
 * (and the club taking check-ins by arrival) or a club that takes a tap,
 * the button opens the check-in sheet; otherwise the card says to see the
 * desk, and offers Duna's "why" screen when location is simply off.
 */
import { StyleSheet, View } from "react-native";
import { Icon, Rise, Text, useTheme } from "@duna/ui/native";
import { Button } from "../messages/parts";
import { clockTime } from "./arrival-model";
import { useArrival } from "./ArrivalContext";

export function BookingCheckIn({
  targetIds,
  onLeave,
}: {
  /** Whatever ids the booking is known by (session, booking, game). */
  readonly targetIds: readonly (string | undefined)[];
  /** Closes the booking so the check-in sheet can open over the app. */
  readonly onLeave: () => void;
}) {
  const arrival = useArrival();
  const { colors, tokens } = useTheme();
  const commitment = targetIds
    .flatMap((id) => (id ? [arrival.commitmentFor(id)] : []))
    .find(Boolean);
  if (!commitment) return null;
  const done = commitment.state === "checked-in";
  const located = arrival.permission.whenInUse === "granted";
  const byArrival = commitment.arrivalCheckIn && located;
  const canCheckIn = byArrival || commitment.tapCheckIn;
  const open = Date.now() >= Date.parse(commitment.opensAt);
  return (
    <Rise>
      <View
        style={[
          styles.card,
          {
            gap: tokens.space["3"],
            padding: tokens.space["4"],
            borderRadius: tokens.radius.xl,
            backgroundColor: colors.surface,
            borderColor: colors.line,
          },
        ]}
        testID="booking-check-in"
      >
        <View style={[styles.row, { gap: tokens.space["2"] }]}>
          <Icon
            name={done ? "success" : "pin"}
            size="control"
            tone={done ? "positive" : "text-2"}
          />
          <Text style={styles.fill} variant="phone-body" weight={600}>
            {done
              ? "You're checked in"
              : canCheckIn
                ? open
                  ? "Check in from your phone"
                  : `Check-in opens at ${clockTime(commitment.opensAt)}`
                : "Check in at the front desk"}
          </Text>
        </View>
        {done ? null : (
          <Text tone="text-2" variant="phone-meta">
            {byArrival
              ? "Duna checks that this phone is at the club, then checks you in."
              : commitment.tapCheckIn
                ? "One tap when you are there."
                : commitment.arrivalCheckIn
                  ? "This club checks people in by arrival. With location on for Duna you can check in from your phone when you get there."
                  : "This club checks people in at the desk. Show your pass when you arrive."}
          </Text>
        )}
        {!done && canCheckIn ? (
          <Button
            icon="check"
            label="Check in"
            onPress={() => {
              onLeave();
              // After the booking sheet has gone: one sheet at a time.
              setTimeout(() => arrival.openCheckIn(commitment), 450);
            }}
            testID="booking-check-in-open"
          />
        ) : null}
        {!done && !canCheckIn && commitment.arrivalCheckIn && !located ? (
          <Button
            kind="quiet"
            label="How arrival check-in works"
            onPress={() => {
              onLeave();
              setTimeout(
                () => arrival.openIntro({ keys: ["arrivalCheckIn"] }),
                450,
              );
            }}
            testID="booking-check-in-why"
          />
        ) : null}
      </View>
    </Rise>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: "row", alignItems: "center" },
  fill: { flex: 1 },
});
