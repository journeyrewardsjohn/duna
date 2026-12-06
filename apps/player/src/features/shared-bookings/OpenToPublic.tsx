/**
 * "Open this match to the public" (SPLIT), on the booking screen for the
 * owner of a confirmed booking with a match. The owner confirms in a sheet
 * that says, in Duna's own rule words, that the court stays booked whether
 * or not the match fills and that they stay responsible for unfilled spots.
 * Then the match is listed and the owner is shown it. The server decides
 * whether it is allowed; a refusal shows its words in the sheet.
 */
import { View } from "react-native";
import { report } from "@duna/observability";
import { Text, useHaptics, useTheme } from "@duna/ui/native";
import { useState } from "react";
import { ConfirmSheet, Refusal, SharedAction } from "./parts";
import {
  canOpenToPublic,
  openMatchRule,
  serverMessage,
  type SharedBooking,
} from "./shared-booking-model";
import {
  sharedBookingsChanged,
  useSharedBookingsApi,
} from "./use-shared-bookings";

export function OpenToPublic({
  booking,
  onOpenMatch,
}: {
  readonly booking: SharedBooking;
  /** The public match, once it is listed. */
  readonly onOpenMatch?: (pickupSessionId: string, slug: string) => void;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const api = useSharedBookingsApi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  if (!canOpenToPublic(booking)) return null;

  const confirm = async () => {
    if (!api) return;
    setRefusal(undefined);
    setBusy(true);
    try {
      const match = await api.openToPublic(booking.bookingId);
      haptics.confirmed(1);
      setOpen(false);
      sharedBookingsChanged();
      onOpenMatch?.(match.pickupSessionId, match.slug);
    } catch (reason) {
      haptics.refused();
      setRefusal({
        message: serverMessage(
          reason,
          "The match couldn't be opened. It is still private.",
        ),
        reference: report(reason, {
          event: "player.shared.open_public_failed",
        }),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: tokens.space["1"] }} testID="open-to-public">
      <SharedAction
        accessibilityHint="Asks you to confirm first"
        disabled={!api}
        icon="users"
        kind="secondary"
        label="Open this match to the public"
        onPress={() => {
          setRefusal(undefined);
          setOpen(true);
        }}
        testID="open-to-public-open"
      />
      <Text tone="text-2" variant="phone-meta">
        Anyone on Duna can then find it and join. Your court stays booked.
      </Text>
      <ConfirmSheet
        body={`Anyone on Duna will be able to find ${booking.match?.title ?? "this match"} and join it. Each player who joins pays their own place.`}
        busy={busy}
        confirmLabel="Open to the public"
        icon="users"
        onClose={() => setOpen(false)}
        onConfirm={() => void confirm()}
        rule={openMatchRule("public")}
        testID="open-to-public-sheet"
        title="Open this match to the public"
        visible={open}
      >
        {refusal ? (
          <Refusal
            action={{ label: "Keep it private", onPress: () => setOpen(false) }}
            message={refusal.message}
            reference={refusal.reference}
          />
        ) : null}
      </ConfirmSheet>
    </View>
  );
}
