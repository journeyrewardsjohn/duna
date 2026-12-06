"use client";

/**
 * A shared court booking's state, in one card used on Play, on a court
 * invitation and on a match: who has paid and who has not, the deadline as a
 * countdown with the exact time at the venue, what happens next in the
 * server's own sentence, and ONE primary action (`nextAction`). The owner
 * can take an unpaid player off after a confirmation. Every amount, time and
 * sentence is the server's; the countdown only counts to the given instant.
 */
import {
  formatMoneyMinor,
  formatVenueDateTime,
  sharedBookingRules,
} from "@duna/core";
import { report } from "@duna/observability";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Card,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Input,
  errorToast,
  riseClassName,
  useConfirm,
} from "@duna/ui/tideline";
import { useEffect, useState } from "react";
import { unwrap } from "../action-result";
import { sessionInviteMessage } from "../invite/invite-links";
import { InviteShare } from "../invite/invite-share";
import { createInviteAction } from "../play/actions";
import {
  nudgeUnpaidAction,
  payBalanceAction,
  removeSharedPlayerAction,
} from "./actions";
import { RulesLink } from "./rules-dialog";
import {
  countdownTarget,
  countdownTickMs,
  countdownWords,
  shareStateWords,
  type Share,
  type SharedBooking,
} from "./shared-model";
import "./shared.css";

/** Duna's own words for what removing a player does to their share. */
const removalRule =
  sharedBookingRules()
    .find((section) => section.id === "cancelling")
    ?.questions.find((entry) => /removes a player/.test(entry.question))
    ?.answer ?? "The removed player’s share stays with the owner.";

/** The time left to an instant the server gave, redrawn as it runs down. */
export function Countdown({
  until,
  className,
}: {
  readonly until: string;
  readonly className?: string;
}) {
  const target = Date.parse(until);
  // Read the clock after mount, so the server and the first paint agree.
  const [now, setNow] = useState<number>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (target > current) {
        timer = setTimeout(tick, countdownTickMs(target, current));
      }
    };
    tick();
    return () => clearTimeout(timer);
  }, [target]);
  if (now === undefined) return null;
  return (
    <span className={className} role="timer">
      {countdownWords(target, now)}
    </span>
  );
}

function ShareRow({
  share,
  currency,
  canRemove,
  onRemove,
}: {
  readonly share: Share;
  readonly currency: string;
  readonly canRemove: boolean;
  readonly onRemove: (share: Share) => void;
}) {
  const words = shareStateWords(share.state);
  return (
    <li className="sb-share">
      <span className="sb-share__who">
        <span>{share.isViewer ? "You" : share.displayName}</span>
        {share.owner ? (
          <span className="sb-share__role">Booking owner</span>
        ) : null}
      </span>
      {share.shareMinor !== undefined ? (
        <span className="sb-share__amount">
          {formatMoneyMinor(share.shareMinor, currency)}
        </span>
      ) : (
        <span />
      )}
      <span className="sb-share__end">
        {words ? (
          <span className="sb-state" data-tone={words.tone}>
            <Icon name={words.icon} size="chip" />
            {words.label}
          </span>
        ) : null}
        {canRemove ? (
          <Button
            aria-label={`Remove ${share.displayName}`}
            onClick={() => onRemove(share)}
            size="sm"
            variant="ghost"
          >
            Remove
          </Button>
        ) : null}
      </span>
    </li>
  );
}

export function SharedBookingCard({
  booking: initial,
  primaryAction = true,
  headingLevel = 3,
}: {
  readonly booking: SharedBooking;
  /**
   * False where the page already carries the action (a court invitation has
   * its own "Pay my share" after the venue's policy).
   */
  readonly primaryAction?: boolean;
  readonly headingLevel?: 2 | 3;
}) {
  const confirm = useConfirm();
  const [booking, setBooking] = useState(initial);
  const [invite, setInvite] = useState<{ url: string | null } | null>(null);
  useEffect(() => setBooking(initial), [initial]);

  const zone = booking.timeZone;
  const cash = (minor: number) => formatMoneyMinor(minor, booking.currency);
  const action = booking.nextAction;
  const target = countdownTarget(booking);
  const owner = booking.viewerRole === "owner";
  const title = `${booking.venueName} · ${booking.courtName}`;
  const Heading = `h${headingLevel}` as "h2" | "h3";
  const active = booking.shares.filter((share) => share.state !== "removed");
  const paidLine =
    booking.paidCount !== undefined
      ? `${booking.paidCount} of ${active.length} paid`
      : undefined;
  const allPaid = booking.unpaidCount === 0 && !booking.settlement;

  const nudge = () =>
    void confirm
      .run({
        tier: "confirm",
        title: action.label ? `${action.label}?` : "Send a reminder?",
        description:
          "Duna reminds each player who has not paid yet, in the app and as a notification.",
        verb: "Send the reminder",
        cancelLabel: "Not now",
        agentConfirm: `Reminds the unpaid players of the booking at ${title}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await nudgeUnpaidAction({
              bookingId: booking.bookingId,
              idempotencyKey,
            }),
          ),
        success: (result) =>
          result.nudged === 1
            ? "Reminder sent to 1 player"
            : `Reminder sent to ${result.nudged} players`,
        report: (error) => report(error, { event: "web.shared.nudge_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") setBooking(outcome.result.booking);
      });

  const payBalance = () =>
    void confirm
      .run({
        tier: "strong",
        title: action.label ? `${action.label}?` : "Pay the balance?",
        description: `${booking.whatHappensNext} Secure checkout opens next.`,
        ...(action.amountMinor !== undefined
          ? { amount: cash(action.amountMinor) }
          : {}),
        recipients: booking.venueName,
        verb:
          action.amountMinor !== undefined
            ? `Pay ${cash(action.amountMinor)}`
            : "Open secure checkout",
        cancelLabel: "Not now",
        agentConfirm: `Opens checkout to pay the balance owed for ${title}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await payBalanceAction({
              bookingId: booking.bookingId,
              idempotencyKey,
            }),
          ),
        success: "Opening secure checkout",
        report: (error) =>
          report(error, { event: "web.shared.pay_balance_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done" && outcome.result.checkoutUrl) {
          window.location.assign(outcome.result.checkoutUrl);
        }
      });

  const remove = (share: Share) =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Remove ${share.displayName} from this booking?`,
        description: `${share.displayName} loses their place. ${removalRule}`,
        ...(share.shareMinor !== undefined
          ? { affected: `Their share is ${cash(share.shareMinor)}.` }
          : {}),
        verb: `Remove ${share.displayName}`,
        cancelLabel: "Keep them",
        agentConfirm: `Removes ${share.displayName} from the shared booking at ${title}; the owner covers their share`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await removeSharedPlayerAction({
              bookingId: booking.bookingId,
              participantId: share.participantId,
              idempotencyKey,
            }),
          ),
        success: (result) =>
          `${share.displayName} removed. You now cover ${cash(result.ownerNowCoversMinor)}.`,
        report: (error) =>
          report(error, { event: "web.shared.remove_player_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") setBooking(outcome.result.booking);
      });

  const openInvite = async () => {
    const match = booking.match;
    if (!match) return;
    setInvite({ url: null });
    try {
      const link = unwrap(
        await createInviteAction({
          subjectType: "pickup-session",
          subjectId: match.pickupSessionId,
        }),
      );
      setInvite({ url: link.url });
    } catch (error) {
      setInvite(null);
      errorToast(
        error instanceof Error
          ? error.message
          : "Couldn’t make an invite link.",
      );
    }
  };
  const inviteUrl = invite?.url
    ? new URL(invite.url, window.location.origin).toString()
    : "";

  let primary: React.ReactNode = null;
  if (primaryAction && action.kind !== "none" && action.label) {
    if (action.kind === "pay-share" && action.inviteToken) {
      primary = (
        <Button
          href={`/app/booking-invite/${encodeURIComponent(action.inviteToken)}`}
          variant="primary"
        >
          {action.label}
        </Button>
      );
    } else if (action.kind === "pay-balance") {
      primary = (
        <Button onClick={payBalance} variant="primary">
          {action.label}
        </Button>
      );
    } else if (action.kind === "nudge") {
      primary = (
        <Button onClick={nudge} variant="primary">
          {action.label}
        </Button>
      );
    } else if (action.kind === "invite" && booking.match) {
      primary = (
        <Button
          icon={<Icon name="user-plus" size="inline" />}
          onClick={() => void openInvite()}
          variant="primary"
        >
          {action.label}
        </Button>
      );
    }
  }

  return (
    <Card
      aria-label={`Shared booking, ${title}`}
      className="sb-card"
      data-testid="shared-booking"
      id={`shared-${booking.bookingId}`}
      role="group"
    >
      <div className="sb-card__top">
        {paidLine ? (
          <span
            className="sb-state"
            data-tone={allPaid ? "positive" : "attention"}
          >
            <Icon name={allPaid ? "check" : "clock"} size="chip" />
            {paidLine}
          </span>
        ) : null}
        <span className="sb-card__kind">
          {owner ? "Shared court · you booked it" : "Shared court"}
        </span>
      </div>
      <Heading className="sb-card__title">{title}</Heading>
      <p className="sb-card__when">
        {formatVenueDateTime(new Date(booking.startsAt), zone)}
        {booking.totalMinor !== undefined
          ? ` · ${cash(booking.totalMinor)} in all`
          : ""}
      </p>

      <ul aria-label="Who has paid" className="sb-shares">
        {active.map((share) => (
          <ShareRow
            canRemove={
              owner &&
              !share.owner &&
              !booking.settlement &&
              !booking.afterDeadline &&
              share.state === "unpaid"
            }
            currency={booking.currency}
            key={share.participantId}
            onRemove={remove}
            share={share}
          />
        ))}
      </ul>

      {target ? (
        <p className="sb-deadline">
          <span className="sb-deadline__label">{target.label}</span>
          <Countdown className="sb-deadline__left" until={target.at} />
          <span className="sb-deadline__at">
            {formatVenueDateTime(new Date(target.at), zone)}
          </span>
        </p>
      ) : null}

      <p
        aria-live="polite"
        className={`sb-next ${riseClassName()}`}
        key={booking.whatHappensNext}
      >
        {booking.whatHappensNext}
      </p>

      <div className="sb-actions">
        {primary}
        {booking.match ? (
          <a
            className="sb-link"
            href={`/events/${encodeURIComponent(booking.match.slug)}`}
          >
            <span>Open the match</span>
            <Icon name="chevron-right" size="inline" />
          </a>
        ) : null}
        <RulesLink label="How shared payment works" section="shared-payment" />
      </div>

      <Dialog
        onOpenChange={(open) => {
          if (!open) setInvite(null);
        }}
        open={invite !== null}
      >
        <DialogContent
          description="Send it yourself, in your own words. Duna doesn’t send anything for you."
          title="Invite players"
        >
          <div className="sb-stack">
            <label
              className="pp-label"
              htmlFor={`sb-invite-${booking.bookingId}`}
            >
              Link to {booking.match?.title ?? title}
            </label>
            <Input
              id={`sb-invite-${booking.bookingId}`}
              readOnly
              value={inviteUrl}
            />
            {inviteUrl ? (
              <InviteShare
                message={sessionInviteMessage(
                  booking.match?.title ?? title,
                  inviteUrl,
                )}
                title={booking.match?.title ?? title}
                url={inviteUrl}
              />
            ) : null}
          </div>
          <DialogActions>
            <DialogClose variant="secondary">Done</DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>
      {confirm.dialog}
    </Card>
  );
}

/** The person's shared bookings, most urgent first (the server's list). */
export function SharedBookingList({
  bookings,
  label = "Shared bookings",
}: {
  readonly bookings: readonly SharedBooking[];
  readonly label?: string;
}) {
  if (bookings.length === 0) return null;
  return (
    <section aria-labelledby="sb-mine" className="sb-stack">
      <h2 className="sb-h2" id="sb-mine">
        {label}
      </h2>
      <ul className="sb-list">
        {bookings.map((booking) => (
          <li key={booking.bookingId}>
            <SharedBookingCard booking={booking} />
          </li>
        ))}
      </ul>
    </section>
  );
}
