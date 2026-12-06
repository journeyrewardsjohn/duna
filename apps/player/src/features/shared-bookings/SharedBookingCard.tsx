/**
 * The shared booking status card (SPLIT), one component for Play, the
 * booking's manage sheet and an invitation: who has paid and who has not
 * (each share, and its amount when the server sends one), a live countdown
 * to the share deadline with the exact time in the venue's zone, the
 * server's own "what happens next" sentence, and ONE primary action from
 * `nextAction` (pay my share, pay the balance, nudge, invite).
 *
 * The owner can remove a player who has not paid, after confirming in the
 * app's own sheet (what their share is, and when it is charged). Every
 * amount, time and sentence is the server's; a refusal shows its words
 * beside a way forward. Paying uses the existing native payment sheet and
 * ends on the booking flow's own crest, with a haptic.
 */
import { Share, StyleSheet, View } from "react-native";
import { formatMoneyMinor } from "@duna/core";
import { report } from "@duna/observability";
import {
  Glass,
  Icon,
  Rise,
  Surface,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useEffect, useRef, useState } from "react";
import { dunaWebUrl } from "../../../mobile-api";
import { StatusChip } from "../../app/ui";
import { bookingInviteUrl, inviteMessage } from "../booking/court/invite-links";
import { ReservationCrest } from "../booking/court/ReservationCrest";
import { PolicySheet } from "../booking/court/sheets";
import {
  ConfirmSheet,
  QuietLink,
  Refusal,
  RulesSheet,
  SharedAction,
} from "./parts";
import {
  actionLabel,
  bookingWhen,
  countdownTickMs,
  countdownWords,
  paidTally,
  removableShares,
  removeWords,
  serverMessage,
  shareRow,
  venueTime,
  type SharedBooking,
  type SharedShare,
} from "./shared-booking-model";
import {
  sharedBookingsChanged,
  useNow,
  useSharedBookingsApi,
  useSharedPayment,
} from "./use-shared-bookings";

const TONE = {
  ok: { tone: "positive", wash: "positive-wash" },
  warn: { tone: "warning", wash: "warning-wash" },
  neutral: { tone: "text-2", wash: "surface-sunken" },
} as const;

export function SharedBookingCard({
  booking,
  onOpenBooking,
  onOpenMatch,
  testID = "shared-booking-card",
}: {
  readonly booking: SharedBooking;
  /** Play: the card's header opens the booking. */
  readonly onOpenBooking?: (bookingId: string) => void;
  readonly onOpenMatch?: (pickupSessionId: string, slug: string) => void;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const api = useSharedBookingsApi();
  const payment = useSharedPayment();
  const [width, setWidth] = useState(0);
  const [busy, setBusy] = useState<"action" | string>();
  const [refusal, setRefusal] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const [note, setNote] = useState<string>();
  const [nudged, setNudged] = useState(false);
  const [justPaid, setJustPaid] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  // The player the owner is about to remove (they confirm in a sheet first).
  const [removing, setRemoving] = useState<SharedShare>();
  const [removeRefusal, setRemoveRefusal] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const deadline = booking.shareDeadlineAt;
  const now = useNow(deadline ? countdownTickMs(deadline, Date.now()) : 60_000);
  const wide = width >= 560;

  // A share that turns paid while the card is on screen is an outcome.
  const paidBefore = useRef(booking.paidCount);
  useEffect(() => {
    if (
      paidBefore.current !== undefined &&
      booking.paidCount !== undefined &&
      booking.paidCount > paidBefore.current
    )
      haptics.confirmed(1);
    paidBefore.current = booking.paidCount;
  }, [booking.paidCount, haptics]);

  const { kind } = booking.nextAction;
  const tally = paidTally(booking);
  const removable = removableShares(booking);
  const owner = booking.shares.find((share) => share.owner);
  const settlement = booking.settlement;

  const act = async () => {
    if (!api) return;
    setRefusal(undefined);
    setNote(undefined);
    setBusy("action");
    try {
      if (kind === "pay-share" || kind === "pay-balance") {
        const outcome = await payment.pay(booking);
        if (outcome.kind === "paid" || outcome.kind === "confirming") {
          haptics.confirmed(2);
          setJustPaid(true);
          setNote(
            outcome.kind === "paid"
              ? "Payment received. Thank you."
              : "Your payment went through. Duna is confirming it; you won't be charged twice.",
          );
        } else if (outcome.kind === "refused") {
          haptics.refused();
          setRefusal({ message: outcome.message });
        }
      } else if (kind === "nudge") {
        await api.nudge(booking.bookingId);
        haptics.confirmed(1);
        setNudged(true);
        setNote("Reminder sent to everyone who hasn't paid.");
        sharedBookingsChanged();
      } else if (kind === "invite") {
        const token = booking.nextAction.inviteToken;
        const url = token
          ? bookingInviteUrl(dunaWebUrl, token)
          : `${dunaWebUrl}/app/bookings/${booking.bookingId}`;
        const result = await Share.share({
          message: inviteMessage({
            organizerName: owner?.displayName ?? "A friend",
            what: "a beach court",
            place: booking.venueName,
            when: venueTime(booking.startsAt, booking.timeZone),
            url,
          }),
        });
        if (result.action === Share.sharedAction) {
          haptics.confirmed(0);
          setNote("Invitation shared. They pay their share from the link.");
        }
      }
    } catch (reason) {
      haptics.refused();
      setRefusal({
        message: serverMessage(reason, "That didn't go through. Try again."),
        reference: report(reason, { event: "player.shared.action_failed" }),
      });
    } finally {
      setBusy(undefined);
    }
  };

  const remove = async (share: SharedShare) => {
    if (!api) return;
    const name = share.displayName;
    setRemoveRefusal(undefined);
    setBusy(share.participantId);
    try {
      await api.removePlayer(booking.bookingId, share.participantId);
      haptics.confirmed(2);
      setRemoving(undefined);
      setNote(`${name} was removed. Their share is now yours.`);
      sharedBookingsChanged();
    } catch (reason) {
      haptics.refused();
      // The refusal stays in the sheet, beside the way out.
      setRemoveRefusal({
        message: serverMessage(reason, `${name} couldn't be removed.`),
        reference: report(reason, { event: "player.shared.remove_failed" }),
      });
    } finally {
      setBusy(undefined);
    }
  };

  const header = (
    <Surface
      radius="card"
      style={[
        wide ? styles.headerWide : null,
        { padding: tokens.space["4"], gap: tokens.space["3"] },
      ]}
      variant="night-court"
    >
      <View
        accessibilityLabel={`${booking.venueName}, ${booking.courtName}. ${bookingWhen(booking)}.`}
        accessible
        style={{ gap: tokens.space["1"] }}
      >
        <Text numberOfLines={2} variant="phone-heading">
          {`${booking.venueName} · ${booking.courtName}`}
        </Text>
        <Text
          style={{ color: colors["on-sf-muted"] }}
          tabular
          variant="phone-meta"
        >
          {bookingWhen(booking)}
        </Text>
      </View>
      {deadline ? (
        <Glass variant="compact">
          <View
            accessibilityLabel={`${countdownWords(deadline, now)}. Shares are due ${venueTime(deadline, booking.timeZone)}.`}
            accessibilityRole="timer"
            accessible
            style={{ gap: tokens.space["1"] }}
          >
            <View style={[styles.row, { gap: tokens.space["2"] }]}>
              <Icon name="schedule" size="inline" tone="on-sf" />
              <Text tabular variant="phone-body" weight={600}>
                {countdownWords(deadline, now)}
              </Text>
            </View>
            <Text
              style={{ color: colors["on-sf-muted"] }}
              tabular
              variant="phone-meta"
            >
              {`${booking.afterDeadline ? "Shares were due" : "Shares are due"} ${venueTime(deadline, booking.timeZone)}`}
            </Text>
          </View>
        </Glass>
      ) : null}
      {onOpenBooking ? (
        <QuietLinkOnDark
          label="Open booking"
          onPress={() => onOpenBooking(booking.bookingId)}
        />
      ) : null}
    </Surface>
  );

  const shares = (
    <View style={{ gap: tokens.space["3"] }}>
      <View style={[styles.chips, { gap: tokens.space["2"] }]}>
        {tally ? (
          <StatusChip
            icon={booking.unpaidCount === 0 ? "success" : "users"}
            label={tally}
            tone={booking.unpaidCount === 0 ? "positive" : "text"}
            wash={
              booking.unpaidCount === 0 ? "positive-wash" : "surface-sunken"
            }
          />
        ) : null}
        {booking.unpaidMinor !== undefined && booking.unpaidMinor > 0 ? (
          <StatusChip
            icon="pay"
            label={`${formatMoneyMinor(booking.unpaidMinor, booking.currency)} unpaid`}
            tone="warning"
            wash="warning-wash"
          />
        ) : null}
        {settlement?.amountMinor !== undefined &&
        (settlement.status === "owed" ||
          settlement.status === "action-required") ? (
          <StatusChip
            icon="alert"
            label={`${formatMoneyMinor(settlement.amountMinor, booking.currency)} owed`}
            tone="warning"
            wash="warning-wash"
          />
        ) : null}
      </View>
      <View accessibilityLabel="Shares" style={{ gap: tokens.space["1"] }}>
        {booking.shares.map((share) => {
          const row = shareRow(share, booking.currency);
          const look = TONE[row.tone];
          const canRemove = removable.some(
            (entry) => entry.participantId === share.participantId,
          );
          return (
            <View
              key={row.key}
              style={[styles.share, { gap: tokens.space["2"] }]}
            >
              <View
                accessibilityLabel={row.label}
                accessible
                style={[styles.shareText, { gap: tokens.space["2"] }]}
              >
                <View style={styles.fill}>
                  <Text numberOfLines={2} variant="phone-body" weight={600}>
                    {row.name}
                  </Text>
                  {row.state ? (
                    <View style={[styles.row, { gap: tokens.space["1"] }]}>
                      <Icon
                        name={row.state.icon}
                        size="chip"
                        tone={look.tone}
                      />
                      <Text tone={look.tone} variant="phone-meta" weight={600}>
                        {row.state.word}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {row.amount ? (
                  <Text tabular variant="phone-body" weight={600}>
                    {row.amount}
                  </Text>
                ) : null}
              </View>
              {canRemove ? (
                <SharedAction
                  accessibilityHint="Asks you to confirm first"
                  accessibilityLabel={`Remove ${share.displayName}`}
                  disabled={busy !== undefined}
                  kind="secondary"
                  label="Remove"
                  onPress={() => {
                    setRemoveRefusal(undefined);
                    setRemoving(share);
                  }}
                  testID={`shared-remove-${share.participantId}`}
                />
              ) : null}
            </View>
          );
        })}
      </View>
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <Icon name="info" size="inline" tone="text-2" />
        <Text style={styles.fill} tone="text-2" variant="phone-meta">
          {booking.whatHappensNext}
        </Text>
      </View>
      {justPaid || note ? (
        <Rise trigger={note}>
          <View
            accessibilityLiveRegion="polite"
            style={[styles.row, styles.centre, { gap: tokens.space["3"] }]}
          >
            {justPaid ? <ReservationCrest done={3} size={44} /> : null}
            {note ? (
              <Text
                style={styles.fill}
                tone="positive"
                variant="phone-meta"
                weight={600}
              >
                {note}
              </Text>
            ) : null}
          </View>
        </Rise>
      ) : null}
      {refusal ? (
        <Refusal
          action={{ label: "Try again", onPress: () => void act() }}
          message={refusal.message}
          reference={refusal.reference}
        />
      ) : null}
      {kind !== "none" && !(kind === "nudge" && nudged) && !justPaid ? (
        <SharedAction
          busy={busy === "action"}
          disabled={!api || busy !== undefined}
          icon={
            kind === "nudge" ? "send" : kind === "invite" ? "user-plus" : "pay"
          }
          label={actionLabel(booking)}
          onPress={() => void act()}
          testID={`shared-action-${kind}`}
        />
      ) : null}
      <View style={[styles.links, { columnGap: tokens.space["4"] }]}>
        <QuietLink
          label="How shared payment works"
          onPress={() => setRulesOpen(true)}
          testID="shared-rules-open"
        />
        {booking.match && onOpenMatch ? (
          <QuietLink
            icon="court"
            label="Open the match"
            onPress={() =>
              onOpenMatch(booking.match!.pickupSessionId, booking.match!.slug)
            }
          />
        ) : null}
      </View>
    </View>
  );

  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[
        wide ? styles.wide : null,
        {
          backgroundColor: colors.surface,
          borderColor: colors.line,
          borderWidth: StyleSheet.hairlineWidth,
          borderRadius: tokens.radius.card,
          padding: tokens.space["2"],
          gap: tokens.space["3"],
        },
      ]}
      testID={testID}
    >
      {header}
      <View style={[wide ? styles.fill : null, { padding: tokens.space["2"] }]}>
        {shares}
      </View>
      <RulesSheet
        onClose={() => setRulesOpen(false)}
        sections={["shared-payment", "reminders", "failed-charge"]}
        visible={rulesOpen}
      />
      <ConfirmSheet
        body={removing ? removeWords(booking, removing).body : ""}
        busy={removing !== undefined && busy === removing.participantId}
        confirmLabel={removing ? `Remove ${removing.displayName}` : "Remove"}
        destructive
        onClose={() => setRemoving(undefined)}
        onConfirm={() => {
          if (removing) void remove(removing);
        }}
        testID="shared-remove-sheet"
        title={removing ? removeWords(booking, removing).title : "Remove"}
        visible={removing !== undefined}
      >
        {removeRefusal ? (
          <Refusal
            action={{
              label: "Keep them on the booking",
              onPress: () => setRemoving(undefined),
            }}
            message={removeRefusal.message}
            reference={removeRefusal.reference}
          />
        ) : null}
      </ConfirmSheet>
      {payment.policy ? (
        <PolicySheet
          accepted={false}
          markdown={payment.policy.markdown}
          onAccept={(read) => payment.policy?.answer({ read })}
          onClose={() => payment.policy?.answer(undefined)}
          requireFullScroll={payment.policy.requireFullScroll}
          title={payment.policy.title}
          visible
        />
      ) : null}
      {payment.billingElement}
    </View>
  );
}

/** A link on the Night Court header (the dark palette is already set). */
function QuietLinkOnDark({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) {
  return <QuietLink icon="chevron-right" label={label} onPress={onPress} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "flex-start" },
  centre: { alignItems: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap" },
  share: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  shareText: { flex: 1, flexDirection: "row", alignItems: "center" },
  links: { flexDirection: "row", flexWrap: "wrap" },
  wide: { flexDirection: "row", alignItems: "flex-start" },
  headerWide: { flex: 0.8 },
});
