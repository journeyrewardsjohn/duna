/**
 * The cards of a booking's sheet that every booking has (M-TOUR): its
 * details and share, where it is, the way back to the event, what is still
 * owed, an invitation to answer, and the cancellation with its policy words.
 * Money shows exactly where it always has, in the same amounts.
 */
import * as WebBrowser from "expo-web-browser";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { dunaWebUrl } from "../../../mobile-api";
import { shareBooking } from "../../../booking-share";
import { Card, Row } from "../../app/ui";
import { Button } from "../messages/parts";
import { DetailLine, Label, PersonRow, RowAction } from "../pickup/parts";
import {
  bookingLocation,
  invitationAction,
  invitationLine,
  mapImageUrl,
  shareDetailsFor,
  timeRangeText,
  type ManagedBooking,
} from "./manage-model";
import type { ManageBooking } from "./use-manage-booking";

interface SectionProps {
  readonly booking: ManagedBooking;
  readonly manage: ManageBooking;
}

/** The time, court and organizer, and sharing the booking. */
export function DetailsCard({ booking }: { readonly booking: ManagedBooking }) {
  return (
    <Card testID="booking-details">
      <Label>Booking details</Label>
      <DetailLine label="Time" value={timeRangeText(booking)} />
      {booking.court ? (
        <DetailLine label="Court" value={booking.court.name} />
      ) : null}
      {booking.organization ? (
        <DetailLine label="Organization" value={booking.organization.name} />
      ) : null}
      <Button
        icon="send"
        kind="quiet"
        label="Share booking"
        onPress={() => void shareBooking(shareDetailsFor(booking, dunaWebUrl))}
        testID="booking-share"
      />
    </Card>
  );
}

/** Where it is: the map, the address, copy it, open it in Maps. */
export function LocationCard({ booking, manage }: SectionProps) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const location = bookingLocation(booking);
  if (!location.address) return null;
  const picture = mapImageUrl(booking, dunaWebUrl);
  const open = () => {
    haptics.selection();
    void manage.openMap();
  };
  return (
    <Card testID="booking-location">
      <Pressable
        accessibilityLabel={`Open map for ${location.label}`}
        accessibilityRole="button"
        onPress={open}
        style={[
          styles.map,
          {
            borderRadius: tokens.radius.lg,
            backgroundColor: colors["surface-sunken"],
          },
        ]}
      >
        {picture && !manage.mapImageFailed ? (
          <Image
            accessibilityIgnoresInvertColors
            onError={() => manage.setMapImageFailed(true)}
            source={{ uri: picture }}
            style={styles.mapImage}
          />
        ) : (
          <View style={[styles.mapFallback, { gap: tokens.space["1"] }]}>
            <Icon name="pin" size="nav" tone="text-2" />
            <Text numberOfLines={1} tone="text-2" variant="phone-meta">
              {location.label}
            </Text>
          </View>
        )}
      </Pressable>
      <Label>Location</Label>
      <Text variant="phone-heading">{location.label}</Text>
      <Pressable
        accessibilityHint="Opens the map"
        accessibilityRole="link"
        onPress={open}
        style={styles.address}
      >
        <Text tone="action" variant="phone-body">
          {location.address}
        </Text>
      </Pressable>
      <View style={[styles.actions, { gap: tokens.space["2"] }]}>
        <RowAction
          icon={manage.copiedAddress ? "check" : undefined}
          label={manage.copiedAddress ? "Copied" : "Copy address"}
          onPress={() => void manage.copyAddress()}
        />
        <RowAction
          accessibilityLabel="Open in Maps"
          icon="directions"
          label="Maps"
          onPress={() => void manage.openMap()}
        />
      </View>
    </Card>
  );
}

/** The way back to the event or club page the booking came from. */
export function DetailsLink({ booking }: { readonly booking: ManagedBooking }) {
  const details = booking.details;
  if (!details) return null;
  const url = `${dunaWebUrl}${details.path}`;
  return (
    <Card>
      <Row
        accessibilityHint="Opens the page in the browser"
        onPress={() => void WebBrowser.openBrowserAsync(url)}
        summary="Keep exploring"
        title={details.label}
      />
    </Card>
  );
}

/** A place or a court that still needs paying for. */
export function PaymentCard({
  booking,
  manage,
  primary,
  payForEveryone,
}: SectionProps & {
  readonly primary: boolean;
  /** Cover every unpaid place; absent when it does not apply. */
  readonly payForEveryone?: () => void;
}) {
  const court = booking.source === "court";
  return (
    <Card testID="booking-payment">
      <View style={styles.head}>
        <Icon name="alert" size="control" tone="warning" />
        <Label>Payment needed</Label>
      </View>
      <Text accessibilityRole="header" variant="phone-heading">
        Finish this booking here.
      </Text>
      <Text tone="text-2" variant="phone-body">
        {court
          ? "Finish your reserved court in the same secure payment sheet used at checkout."
          : "Choose your place or cover every unpaid place. Duna opens the same secure payment sheet used at checkout."}
      </Text>
      <Button
        busy={manage.busy}
        icon="wallet"
        kind={primary ? "primary" : "quiet"}
        label={
          manage.busy
            ? "Preparing payment…"
            : court
              ? "Pay for court"
              : "Pay for me"
        }
        onPress={() =>
          void (court
            ? manage.finishCourtCheckout()
            : manage.finishPickupCheckout())
        }
        testID="booking-pay"
      />
      {!court && payForEveryone ? (
        <Button
          disabled={manage.busy}
          kind="quiet"
          label="Pay for everyone"
          onPress={payForEveryone}
          testID="booking-pay-everyone"
        />
      ) : null}
    </Card>
  );
}

/** An invitation to a match: confirm (and pay, when it costs) or decline. */
export function InvitationCard({
  booking,
  manage,
  primary,
}: SectionProps & { readonly primary: boolean }) {
  return (
    <Card testID="booking-invitation">
      <Label>Your invitation</Label>
      <Text accessibilityRole="header" variant="phone-heading">
        You’re invited.
      </Text>
      <Text tone="text-2" variant="phone-body">
        {invitationLine(booking)}
      </Text>
      <Button
        busy={manage.busy}
        kind={primary ? "primary" : "quiet"}
        label={
          manage.busy ? "Checking availability…" : invitationAction(booking)
        }
        onPress={() => void manage.finishPickupCheckout()}
        testID="booking-invitation-confirm"
      />
      <Button
        disabled={manage.busy}
        kind="quiet"
        label="Decline invitation"
        onPress={() => void manage.cancel("decline")}
        testID="booking-invitation-decline"
      />
    </Card>
  );
}

/** Everyone in a booking without a team: who has joined. */
export function JoinedCard({ booking }: { readonly booking: ManagedBooking }) {
  const names = booking.participantNames ?? [];
  return (
    <Card testID="booking-joined">
      <Label>Who’s joined</Label>
      <Text accessibilityRole="header" tabular variant="phone-heading">
        {names.length} players
      </Text>
      {names.map((name, index) => (
        <PersonRow key={`${name}:${index}`} meta="Confirmed" name={name} />
      ))}
    </Card>
  );
}

/** Cancelling, after the policy words and a second, explicit confirmation. */
export function OptionsCard({
  booking,
  manage,
  signedIn,
}: SectionProps & { readonly signedIn: boolean }) {
  const { colors, tokens } = useTheme();
  return (
    <Card testID="booking-options">
      <Label>Booking options</Label>
      <Text tone="text-2" variant="phone-body">
        Changes close when the booking starts. Paid cancellations follow the
        organizer’s displayed refund or credit policy; Duna never promises a
        refund before that policy is evaluated.
      </Text>
      {manage.confirmCancel ? (
        <View
          accessibilityRole="alert"
          style={{
            gap: tokens.space["2"],
            padding: tokens.space["3"],
            borderRadius: tokens.radius.lg,
            backgroundColor: colors["danger-wash"],
          }}
        >
          <Text variant="phone-body" weight={600}>
            Cancel this booking?
          </Text>
          <Text tone="text-2" variant="phone-meta">
            Your spot will be released. This cannot be undone in the app.
          </Text>
          <Button
            disabled={manage.busy}
            kind="quiet"
            label="Keep booking"
            onPress={() => manage.setConfirmCancel(false)}
          />
          <Button
            busy={manage.busy}
            kind="danger"
            label={manage.busy ? "Cancelling…" : "Confirm cancellation"}
            onPress={() => void manage.cancel()}
            testID="booking-cancel-confirm"
          />
        </View>
      ) : (
        <Button
          disabled={!booking.canCancel || !signedIn}
          kind="quiet"
          label={
            booking.canCancel ? "Cancellation" : "Cancellation window closed"
          }
          onPress={() => manage.setConfirmCancel(true)}
          testID="booking-cancel"
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  map: {
    height: 142,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  mapImage: { width: "100%", height: "100%" },
  mapFallback: { alignItems: "center", paddingHorizontal: 24 },
  address: { minHeight: 48, justifyContent: "center" },
  actions: { flexDirection: "row", flexWrap: "wrap" },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
});
