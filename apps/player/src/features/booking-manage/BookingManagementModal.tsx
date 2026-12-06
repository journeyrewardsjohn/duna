/**
 * Managing a booking (M-TOUR): one sheet for a registration, a pickup match
 * or a court. Its top is the Night court surface with the booking's state
 * as the title and the booking itself on glass (what, when, where, and what
 * has been paid). Below, white cards on the page: details and share, the
 * place and its map, what is owed, an invitation, the match or the team,
 * and cancelling with its policy words and a second confirmation.
 *
 * One dark button at a time: Done after a cancellation, else the
 * invitation's Confirm, else Pay, else the open editor's Save.
 */
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Rise, StatusChip, Text, TitleRegion, useTheme } from "@duna/ui/native";
import type { DunaApiClient } from "../../../mobile-api";
import type { MobileSocialPalette } from "../../../player-social";
import {
  canPayForEveryone,
  unpaidAdditionalPlayers,
} from "../../../booking-payment-state";
import { BandGlass } from "../../app/BrandBand";
import { Card } from "../../app/ui";
import { SheetTopRow } from "../../shared/BackControl";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { BookingCheckIn } from "../arrival/BookingCheckIn";
import { Button } from "../messages/parts";
import { ErrorNote } from "../pickup/parts";
import {
  SheetBand,
  SheetColumn,
  SheetFooter,
  SheetScroll,
  useSheetInset,
} from "../pickup/sheet";
import { Notice } from "../score/parts";
import { MatchCourtCard } from "../shared-bookings/MatchCourt";
import { OpenToPublic } from "../shared-bookings/OpenToPublic";
import { SharedBookingCard } from "../shared-bookings/SharedBookingCard";
import { useSharedBooking } from "../shared-bookings/use-shared-bookings";
import {
  attributionWords,
  paymentChip,
  statusChip,
  statusLabel,
  whenText,
  type ManagedBooking,
} from "./manage-model";
import { PickupSection } from "./ManagePickup";
import {
  DetailsCard,
  DetailsLink,
  InvitationCard,
  JoinedCard,
  LocationCard,
  OptionsCard,
  PaymentCard,
} from "./ManageSections";
import { TeamSection } from "./ManageTeam";
import { useManageBooking, type ManageBooking } from "./use-manage-booking";

/** The booking on glass: what, when, where, its state and what is paid. */
function BookingSummary({
  booking,
  cancelled,
}: {
  readonly booking: ManagedBooking;
  readonly cancelled: boolean;
}) {
  const { colors, tokens } = useTheme();
  const status = statusChip(booking.status, cancelled);
  const payment = paymentChip(booking);
  const when = whenText(booking);
  return (
    <BandGlass testID="booking-summary">
      <View style={{ gap: tokens.space["2"] }}>
        <View
          accessibilityLabel={`${booking.title}. ${when}. ${booking.venueName}.`}
          accessible
          style={{ gap: tokens.space["1"] }}
        >
          <Text
            numberOfLines={3}
            style={{ color: colors["on-sf"] }}
            variant="phone-heading"
          >
            {booking.title}
          </Text>
          <Text
            style={{ color: colors["on-sf-muted"] }}
            tabular
            variant="phone-meta"
          >
            {when}
          </Text>
          <Text
            numberOfLines={2}
            style={{ color: colors["on-sf-muted"] }}
            variant="phone-meta"
          >
            {booking.venueName}
          </Text>
        </View>
        <View style={[styles.chips, { gap: tokens.space["2"] }]}>
          <StatusChip tone={status.tone}>{status.text}</StatusChip>
          {!cancelled ? (
            <StatusChip tone={payment.tone}>{payment.text}</StatusChip>
          ) : null}
        </View>
      </View>
    </BandGlass>
  );
}

/** Who added the player and who manages the place, over the sheet. */
function Attribution({
  booking,
  manage,
}: {
  readonly booking: ManagedBooking;
  readonly manage: ManageBooking;
}) {
  const { colors, tokens } = useTheme();
  const inset = useSheetInset();
  const words = attributionWords(booking);
  if (!manage.showAttribution || !words) return null;
  const close = () => manage.setShowAttribution(false);
  return (
    <View style={StyleSheet.absoluteFill} testID="booking-attribution">
      <Pressable
        accessibilityLabel="Close added-by details"
        accessibilityRole="button"
        onPress={close}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
      />
      <View
        accessibilityViewIsModal
        style={[
          styles.attribution,
          {
            backgroundColor: colors.ground,
            borderTopLeftRadius: tokens.radius.panel,
            borderTopRightRadius: tokens.radius.panel,
          },
        ]}
      >
        <SafeAreaView edges={["bottom"]}>
          <Rise>
            <View
              style={{
                paddingHorizontal: inset,
                paddingTop: tokens.space["3"],
                paddingBottom: tokens.space["4"],
                gap: tokens.space["3"],
              }}
            >
              <SheetTopRow
                closeLabel="Close added-by details"
                onClose={close}
              />
              <Text accessibilityRole="header" variant="phone-heading">
                {words.title}
              </Text>
              <Card>
                <View style={[styles.payer, { gap: tokens.space["3"] }]}>
                  <PersonAvatar name={words.who} size={40} />
                  <Text style={styles.fill} variant="phone-body" weight={600}>
                    {words.line}
                  </Text>
                </View>
                <Text tone="text-2" variant="phone-body">
                  {words.body}
                </Text>
              </Card>
              <Button kind="quiet" label="Got it" onPress={close} />
            </View>
          </Rise>
        </SafeAreaView>
      </View>
    </View>
  );
}

export function BookingManagementModal({
  booking,
  client,
  onClose,
  onOpenMatch,
  onUpdated,
  visible = true,
}: {
  readonly booking?: ManagedBooking;
  readonly client?: DunaApiClient;
  readonly onClose: () => void;
  /** The booking's match, once it is opened to the public. */
  readonly onOpenMatch?: (pickupSessionId: string) => void;
  readonly onUpdated: () => Promise<void>;
  /** No longer read: the sheet takes its colours from the theme. */
  readonly palette?: MobileSocialPalette;
  readonly visible?: boolean;
}) {
  const { colors } = useTheme();
  const manage = useManageBooking({ booking, client, onUpdated });
  // A shared court booking: who has paid, the deadline and the one next
  // action (SPLIT). Absent for every other booking.
  const shared = useSharedBooking(
    visible && booking?.source === "court" ? booking.id : undefined,
  );
  if (!booking) return null;

  const { cancelled, message } = manage;
  const finish = () => {
    if (cancelled) void onUpdated();
    onClose();
  };
  // The shared status card carries its own Pay: never two ways to pay.
  const sharedPays =
    shared.data?.nextAction.kind === "pay-share" ||
    shared.data?.nextAction.kind === "pay-balance";
  const owes =
    !cancelled &&
    !sharedPays &&
    booking.paymentStatus === "payment-required" &&
    Boolean(booking.sessionId || booking.source === "court");
  const invited = !cancelled && booking.pickup?.invitationStatus === "invited";
  const teamPaymentPlayers = booking.team
    ? unpaidAdditionalPlayers(booking.team.roster)
    : [];
  const showTeamPayment = booking.team
    ? canPayForEveryone({
        expectedTeamSize: booking.team.expectedTeamSize,
        roster: booking.team.roster,
      })
    : false;
  // One dark button: the first of these that is on the sheet.
  const primary = cancelled
    ? "done"
    : invited
      ? "invitation"
      : owes
        ? "payment"
        : "editor";

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <TitleRegion name="booking-manage">
        <SheetColumn
          style={{ backgroundColor: colors.ground }}
          testID="booking-manage"
        >
          <SheetScroll
            band={
              <SheetBand
                closeLabel="Close booking"
                line="Your booking"
                onClose={finish}
                title={statusLabel(booking.status, cancelled)}
              >
                <BookingSummary booking={booking} cancelled={cancelled} />
              </SheetBand>
            }
          >
            {!client ? (
              <Notice tone="info">Sign in to change this booking.</Notice>
            ) : null}
            {invited ? (
              <InvitationCard
                booking={booking}
                manage={manage}
                primary={primary === "invitation"}
              />
            ) : null}
            {owes ? (
              <PaymentCard
                booking={booking}
                manage={manage}
                payForEveryone={
                  showTeamPayment
                    ? () => void manage.finishPickupCheckout(teamPaymentPlayers)
                    : undefined
                }
                primary={primary === "payment"}
              />
            ) : null}
            {!cancelled && shared.data && shared.data.rule !== "full" ? (
              <SharedBookingCard
                booking={shared.data}
                testID="booking-shared-status"
              />
            ) : null}
            {!cancelled && shared.data ? (
              <OpenToPublic
                booking={shared.data}
                onOpenMatch={
                  onOpenMatch
                    ? (pickupSessionId) => {
                        finish();
                        onOpenMatch(pickupSessionId);
                      }
                    : undefined
                }
              />
            ) : null}
            {!cancelled && booking.pickup && booking.sessionId ? (
              <MatchCourtCard
                isHost={booking.pickup.isCreator}
                pickupSessionId={booking.sessionId}
              />
            ) : null}
            {!cancelled ? (
              <BookingCheckIn
                onLeave={finish}
                targetIds={[booking.sessionId, booking.id]}
              />
            ) : null}
            <Rise>
              <DetailsCard booking={booking} />
            </Rise>
            <LocationCard booking={booking} manage={manage} />
            <DetailsLink booking={booking} />
            {!cancelled && booking.pickup ? (
              <PickupSection
                booking={booking}
                client={client}
                manage={manage}
                onUpdated={onUpdated}
                pickup={booking.pickup}
                primary={primary === "editor"}
              />
            ) : null}
            {!cancelled && booking.team ? (
              <TeamSection
                booking={booking}
                manage={manage}
                primary={primary === "editor"}
                team={booking.team}
              />
            ) : null}
            {!cancelled &&
            !booking.team &&
            booking.participantNames &&
            booking.participantNames.length > 1 ? (
              <JoinedCard booking={booking} />
            ) : null}
            {!cancelled ? (
              <OptionsCard
                booking={booking}
                manage={manage}
                signedIn={Boolean(client)}
              />
            ) : null}
          </SheetScroll>
          {message || cancelled ? (
            <SheetFooter>
              {message ? (
                message.kind === "failed" ? (
                  <ErrorNote
                    message={message.text}
                    reference={message.reference}
                  />
                ) : (
                  <Notice tone="info">{message.text}</Notice>
                )
              ) : null}
              {cancelled ? (
                <Button label="Done" onPress={finish} testID="booking-done" />
              ) : null}
            </SheetFooter>
          ) : null}
          <Attribution booking={booking} manage={manage} />
          {manage.billingElement}
        </SheetColumn>
      </TitleRegion>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  chips: { flexDirection: "row", flexWrap: "wrap" },
  attribution: { position: "absolute", left: 0, right: 0, bottom: 0 },
  payer: { flexDirection: "row", alignItems: "center" },
});
