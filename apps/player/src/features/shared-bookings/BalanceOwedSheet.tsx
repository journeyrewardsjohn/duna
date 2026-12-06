/**
 * Sheets over the shared booking status card (SPLIT):
 *
 * - `BalanceOwedSheet`: from the booking flow's "You owe ..." notice, the
 *   bookings with a balance to pay, each with its own card and Pay.
 * - `SharedBookingSheet`: one booking by id (a notification's link, or a
 *   booking Plans does not list yet), or where an invited player lands from
 *   an invitation link: the invitation's facts, then the same card with
 *   "Pay my share".
 * - `MatchSheet`: an open match by id (a notification's link, or a match
 *   made a moment ago): its court and its join requests. A match nobody has
 *   paid a place in yet leads with "Pay your place".
 *
 * Every state has a way forward: a retry, the booking, Find, or Close.
 */
import { ScrollView, View } from "react-native";
import { formatMoneyMinor } from "@duna/core";
import { report } from "@duna/observability";
import { EmptyState, LoadingState, Text, useTheme } from "@duna/ui/native";
import { AdaptiveSheet } from "@duna/ui/native/layout";
import { useEffect, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { SheetHeader } from "../booking/court/sheets";
import { Notice } from "../score/parts";
import { MatchCourtCard } from "./MatchCourt";
import { Refusal, SharedAction } from "./parts";
import { SharedBookingCard } from "./SharedBookingCard";
import {
  bookingWhen,
  byUrgency,
  newMatchWords,
  serverMessage,
  venueTime,
  type JoinRequest,
} from "./shared-booking-model";
import {
  useMatchStatus,
  useMySharedBookings,
  useSharedBooking,
} from "./use-shared-bookings";

export function BalanceOwedSheet({
  visible,
  onClose,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <AdaptiveSheet
      accessibilityLabel="Balance owed"
      kind="dialog"
      onClose={onClose}
      testID="balance-owed-sheet"
      visible={visible}
    >
      <SheetHeader closeLabel="Done" onClose={onClose} title="Balance owed" />
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["4"],
          paddingBottom: tokens.space["8"],
          gap: tokens.space["4"],
        }}
      >
        {visible ? <BalanceList onClose={onClose} /> : null}
      </ScrollView>
    </AdaptiveSheet>
  );
}

function BalanceList({ onClose }: { readonly onClose: () => void }) {
  const mine = useMySharedBookings();
  const owed = byUrgency(mine.data ?? []).filter(
    (booking) => booking.nextAction.kind === "pay-balance",
  );
  if (!mine.data && mine.loading)
    return (
      <LoadingState label="Loading what you owe" loading skeleton="card" />
    );
  if (!mine.data && mine.error)
    return (
      <Refusal
        action={{ label: "Try again", onPress: mine.reload }}
        message={mine.error}
        reference={mine.reference}
      />
    );
  if (owed.length === 0)
    return (
      <>
        <EmptyState
          compact
          text="Nothing is waiting to be paid. If the booking flow still shows a balance, the club can tell you what it is for."
          title="No balance to pay"
        />
        <SharedAction label="Back to booking" onPress={onClose} />
      </>
    );
  return (
    <>
      {owed.map((booking) => (
        <SharedBookingCard booking={booking} key={booking.bookingId} />
      ))}
    </>
  );
}

type Invite = Awaited<
  ReturnType<
    NonNullable<
      ReturnType<typeof usePlayerRuntime>["publicClient"]
    >["public"]["courtBookingInvite"]["query"]
  >
>;

export function SharedBookingSheet({
  bookingId,
  inviteToken,
  onClose,
  onOpenMatch,
  onFind,
}: {
  readonly bookingId?: string;
  /** An invitation link: `…/app/booking-invite/<token>`. */
  readonly inviteToken?: string;
  readonly onClose: () => void;
  readonly onOpenMatch?: (pickupSessionId: string, slug: string) => void;
  readonly onFind?: () => void;
}) {
  const { tokens } = useTheme();
  const runtime = usePlayerRuntime();
  const client = runtime.publicClient ?? runtime.client;
  const signedIn = runtime.mode === "live" && Boolean(runtime.client);
  const [invite, setInvite] = useState<Invite>();
  const [inviteError, setInviteError] = useState<{
    readonly message: string;
    readonly reference: string;
  }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setInvite(undefined);
    setInviteError(undefined);
    if (!inviteToken || !client) return;
    let active = true;
    void client.public.courtBookingInvite
      .query({ inviteToken })
      .then((next) => {
        if (active) setInvite(next);
      })
      .catch((reason: unknown) => {
        if (active)
          setInviteError({
            message: serverMessage(
              reason,
              "This invitation couldn't be opened. It may have been used or cancelled.",
            ),
            reference: report(reason, { event: "player.shared.invite_failed" }),
          });
      });
    return () => {
      active = false;
    };
  }, [attempt, client, inviteToken]);

  const id = bookingId ?? invite?.bookingId;
  const status = useSharedBooking(
    signedIn || runtime.mode === "preview" ? id : undefined,
  );
  const visible = Boolean(bookingId || inviteToken);
  const title = inviteToken ? "You're invited" : "Shared booking";

  return (
    <AdaptiveSheet
      accessibilityLabel={title}
      kind="dialog"
      onClose={onClose}
      testID="shared-booking-sheet"
      visible={visible}
    >
      <SheetHeader onClose={onClose} title={title} />
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["4"],
          paddingBottom: tokens.space["8"],
          gap: tokens.space["4"],
        }}
      >
        {invite ? (
          <View style={{ gap: tokens.space["1"] }}>
            <Text variant="phone-body" weight={600}>
              {`${invite.organizerName} invited you to ${invite.venueName}, ${invite.courtName}`}
            </Text>
            <Text tabular tone="text-2" variant="phone-meta">
              {bookingWhen({
                startsAt: invite.startsAt,
                endsAt: invite.endsAt,
                timeZone: invite.timezone,
              })}
            </Text>
            {invite.participant.shareAmountMinor > 0 ? (
              <Text tabular variant="phone-body">
                {`Your share: ${formatMoneyMinor(invite.participant.shareAmountMinor, invite.currency)}`}
              </Text>
            ) : null}
            {invite.sharedPayment ? (
              <Text tabular tone="text-2" variant="phone-meta">
                {invite.sharedPayment.afterDeadline
                  ? `The share deadline has passed. You can still pay until ${venueTime(invite.sharedPayment.latePayUntil, invite.timezone)}.`
                  : `Shares are due ${venueTime(invite.sharedPayment.shareDeadlineAt, invite.timezone)}.`}
              </Text>
            ) : null}
          </View>
        ) : null}
        {inviteError ? (
          <Refusal
            action={{
              label: "Try again",
              onPress: () => setAttempt((count) => count + 1),
            }}
            message={inviteError.message}
            reference={inviteError.reference}
          />
        ) : null}
        {status.data ? (
          <SharedBookingCard booking={status.data} onOpenMatch={onOpenMatch} />
        ) : status.loading || (inviteToken && !invite && !inviteError) ? (
          <LoadingState label="Loading the booking" loading skeleton="card" />
        ) : status.error ? (
          <Refusal
            action={{ label: "Try again", onPress: status.reload }}
            message={status.error}
            reference={status.reference}
          />
        ) : !signedIn && visible ? (
          <Notice title="Sign in to pay your share" tone="info">
            Sign in with the phone number or email the invitation was sent to,
            then open the link again.
          </Notice>
        ) : null}
        {onFind && (inviteError || status.error) ? (
          <SharedAction
            icon="search"
            kind="secondary"
            label="Find a game instead"
            onPress={onFind}
          />
        ) : null}
        <SharedAction kind="quiet" label="Close" onPress={onClose} />
      </ScrollView>
    </AdaptiveSheet>
  );
}

export function MatchSheet({
  pickupSessionId,
  onClose,
  onOpenDetails,
  onContinue,
  onFindGames,
  onPayPlace,
}: {
  readonly pickupSessionId?: string;
  readonly onClose: () => void;
  /** The match's own page, when the app has it. */
  readonly onOpenDetails?: () => void;
  /** On to the match's own checkout to pay a place. */
  readonly onPayPlace?: () => void;
  readonly onContinue?: (request: JoinRequest) => void;
  readonly onFindGames?: () => void;
}) {
  const { tokens } = useTheme();
  const status = useMatchStatus(pickupSessionId);
  const unpaid = newMatchWords(status.data?.court);
  return (
    <AdaptiveSheet
      accessibilityLabel="Open match"
      kind="dialog"
      onClose={onClose}
      testID="match-sheet"
      visible={Boolean(pickupSessionId)}
    >
      <SheetHeader onClose={onClose} title="Open match" />
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["4"],
          paddingBottom: tokens.space["8"],
          gap: tokens.space["4"],
        }}
      >
        {pickupSessionId ? (
          <MatchCourtCard
            onContinue={onContinue}
            onFindGames={onFindGames}
            pickupSessionId={pickupSessionId}
          />
        ) : null}
        {unpaid && onPayPlace ? (
          <View style={{ gap: tokens.space["2"] }} testID="match-sheet-new">
            <Text variant="phone-body">{unpaid}</Text>
            <SharedAction
              icon="pay"
              label="Pay your place"
              onPress={onPayPlace}
              testID="match-sheet-pay-place"
            />
          </View>
        ) : null}
        {onOpenDetails ? (
          <SharedAction
            icon="court"
            kind="secondary"
            label="Open the match"
            onPress={onOpenDetails}
            testID="match-sheet-details"
          />
        ) : onFindGames ? (
          <SharedAction
            icon="search"
            kind="secondary"
            label="Find games"
            onPress={onFindGames}
          />
        ) : null}
        <SharedAction kind="quiet" label="Close" onPress={onClose} />
      </ScrollView>
    </AdaptiveSheet>
  );
}
