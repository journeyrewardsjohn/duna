"use client";

/**
 * A court invitation (`/app/booking-invite/[token]`): who invited you, to
 * what, the price line (paid by the host, or your share) and the court's
 * cancellation policy; Accept through the existing flow (a confirmation, then
 * a place the host paid for is confirmed, or secure checkout for a share).
 */
import { FinishFlow } from "@/components/player/flow/finish-flow-links";
import { formatMoney, formatVenueDateTime } from "@duna/core";
import { report } from "@duna/observability";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Notice,
  Rise,
  useConfirm,
} from "@duna/ui/tideline";
import { useEffect, useRef, useState } from "react";
import { startShareCheckoutAction } from "@/app/(next)/(app)/app/booking-invite/[inviteToken]/actions";
import { courtCheckoutStatusAction } from "@/components/discover/court-actions";
import { unwrap } from "../action-result";
import type { CourtInvite } from "../api-types";
import { RulesLink } from "../shared/rules-dialog";
import { Countdown, SharedBookingCard } from "../shared/shared-booking-card";
import type { SharedBooking } from "../shared/shared-model";
import { OfflineNotice } from "../states";

export function BookingInviteView({
  invite,
  shared,
  checkoutSessionId: initialSession,
  cancelled,
}: {
  readonly invite: CourtInvite;
  /** The shared booking's state, when its cost is shared. */
  readonly shared?: SharedBooking;
  readonly checkoutSessionId?: string;
  readonly cancelled: boolean;
}) {
  const confirm = useConfirm();
  const [read, setRead] = useState(!invite.policy.requireFullScroll);
  const [accepted, setAccepted] = useState(false);
  const [joined, setJoined] = useState(
    invite.participant.status === "accepted" ||
      invite.participant.status === "paid",
  );
  const [status, setStatus] = useState<string>();
  // The pay button is never silently off: a press leads to what is missing.
  const [pointed, setPointed] = useState(false);
  const policy = useRef<HTMLDivElement>(null);
  const policyStep = useRef<HTMLElement>(null);
  const missing = accepted
    ? undefined
    : read
      ? "Accept the cancellation policy to continue"
      : "Read the cancellation policy to the end, then accept it, to continue";
  const pointAtPolicy = () => {
    setPointed(true);
    const step = policyStep.current;
    step?.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    const control = read
      ? step?.querySelector<HTMLElement>('[role="checkbox"]')
      : policy.current;
    (control ?? step)?.focus({ preventScroll: true });
  };
  const hostPaid = invite.participant.shareAmountMinor === 0;
  // Shared payment: the share stays payable, after the game too, until the
  // instant the server gives; after the deadline the owner is charged for it.
  const terms = invite.sharedPayment;
  const payBy = terms
    ? terms.afterDeadline
      ? terms.latePayUntil
      : terms.shareDeadlineAt
    : undefined;
  const share = formatMoney(
    invite.participant.shareAmountMinor,
    invite.currency,
  );
  const when = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: invite.timezone,
    timeZoneName: "short",
  }).format(new Date(invite.startsAt));
  const minutes = Math.round(
    (Date.parse(invite.endsAt) - Date.parse(invite.startsAt)) / 60_000,
  );
  const ended =
    invite.bookingStatus === "cancelled" ||
    invite.bookingStatus === "expired" ||
    invite.bookingStatus === "refunded";

  useEffect(() => {
    const element = policy.current;
    if (
      invite.policy.requireFullScroll &&
      element &&
      element.scrollHeight <= element.clientHeight + 2
    ) {
      setRead(true);
    }
  }, [invite.policy.requireFullScroll]);

  useEffect(() => {
    if (!initialSession) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const answer = await courtCheckoutStatusAction(initialSession);
      if (stop) return;
      if (!answer.ok) {
        setStatus(answer.error);
        return;
      }
      if (answer.status.complete) {
        setJoined(true);
        setStatus("Every share is paid. The court is confirmed.");
        return;
      }
      if (answer.status.sharePaid) {
        setJoined(true);
        setStatus(
          terms
            ? "Your share is paid. Thank you."
            : "Your share is paid. The court is confirmed once everyone has paid.",
        );
        return;
      }
      timer = setTimeout(() => void check(), 1_500);
    };
    void check();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [initialSession]);

  const accept = () =>
    void confirm
      .run({
        tier: hostPaid ? "confirm" : "strong",
        title: hostPaid
          ? `Join ${invite.organizerName} on ${invite.courtName}?`
          : `Pay your share of ${share}?`,
        description: hostPaid
          ? `${when} at ${invite.venueName}. ${invite.organizerName} sees that you’re in.`
          : terms
            ? `${when} at ${invite.venueName}. Secure checkout opens next.`
            : `${when} at ${invite.venueName}. Secure checkout opens next; your place is held while everyone pays.`,
        ...(hostPaid
          ? {}
          : {
              amount: share,
              recipients: invite.venueName,
              consequence: invite.policy.refundBeforeHours
                ? `Refundable until ${invite.policy.refundBeforeHours} hours before the start.`
                : "The venue’s terms apply to refunds.",
            }),
        verb: hostPaid ? "Accept invitation" : `Pay ${share}`,
        cancelLabel: "Not now",
        agentConfirm: hostPaid
          ? `Accepts ${invite.organizerName}'s court invitation`
          : `Opens checkout to pay a ${share} court share`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await startShareCheckoutAction({
              inviteToken: invite.inviteToken,
              policyAccepted: accepted,
              policyFullScrollConfirmed: read,
              idempotencyKey,
            }),
          ),
        success: (result) =>
          result.checkoutUrl
            ? "Opening secure checkout"
            : "You’re in. The organiser can see that you accepted.",
        report: (error) =>
          report(error, { event: "web.booking_invite.accept_failed" }),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        if (outcome.result.checkoutUrl) {
          window.location.assign(outcome.result.checkoutUrl);
          return;
        }
        setJoined(true);
      });

  return (
    <div className="pp-form">
      <OfflineNotice />
      {cancelled ? (
        <Notice tone="info">
          {terms
            ? "Checkout was cancelled. Your share is still open until the deadline below."
            : "Checkout was cancelled. Your share is still open while the court is held."}
        </Notice>
      ) : null}
      {status ? (
        <Notice role="status" tone="positive">
          {status}
        </Notice>
      ) : null}
      <Card className="pp-plan">
        <div className="pp-plan__top">
          <Chip
            kind="status"
            tone={joined ? "positive" : ended ? "danger" : "warning"}
          >
            {joined ? "You’re in" : ended ? "No longer on" : "Waiting for you"}
          </Chip>
          <span className="pp-plan__kind">Court time</span>
        </div>
        <p className="pp-plan__title">
          {invite.venueName} · {invite.courtName}
        </p>
        <p className="pp-plan__when td-num">
          {when} · {minutes} minutes
        </p>
        <dl className="pp-plan__terms">
          <div>
            <dt>Price</dt>
            <dd>
              {hostPaid
                ? `Paid by ${invite.organizerName}. Nothing to pay.`
                : `Your share: ${share}`}
            </dd>
          </div>
          <div>
            <dt>Cancelling</dt>
            <dd>
              {invite.policy.refundBeforeHours
                ? `Refundable until ${invite.policy.refundBeforeHours} hours before the start`
                : "The venue’s terms apply"}
            </dd>
          </div>
          {terms && payBy && !hostPaid ? (
            <div>
              <dt>{terms.afterDeadline ? "Pay late until" : "Pay by"}</dt>
              <dd className="td-num">
                {formatVenueDateTime(new Date(payBy), invite.timezone)}
                {joined ? null : (
                  <>
                    {" · "}
                    <Countdown until={payBy} />
                  </>
                )}
              </dd>
            </div>
          ) : null}
        </dl>
        {terms && !hostPaid && !joined ? (
          <p className="sb-quiet" data-testid="invite-deadline">
            {terms.afterDeadline
              ? `The deadline has passed. You can still pay your share until the time above; it is refunded to ${invite.organizerName} if they were charged for it.`
              : `${invite.organizerName} is charged your share after that.`}
          </p>
        ) : null}
        {terms ? (
          <RulesLink
            label="How shared payment works"
            section="shared-payment"
          />
        ) : null}
      </Card>
      {shared ? (
        <SharedBookingCard
          booking={shared}
          headingLevel={2}
          primaryAction={false}
        />
      ) : null}
      {joined ? (
        <Rise>
          <Notice title="You’re in" tone="positive">
            It’s in your plans with everything you need on the day.
            <FinishFlow>
              <div className="pp-row-actions">
                <Button href="/app/play" size="sm" variant="primary">
                  Your plans
                </Button>
              </div>
            </FinishFlow>
          </Notice>
        </Rise>
      ) : ended || !invite.available ? (
        <Notice title="This invitation can’t be accepted" tone="warning">
          The court booking has ended or every place is taken. Ask{" "}
          {invite.organizerName} for a new link.
        </Notice>
      ) : (
        <>
          <section
            aria-labelledby="pp-policy"
            className="pp-step ck-required"
            data-pointed={pointed && missing ? "" : undefined}
            ref={policyStep}
            tabIndex={-1}
          >
            <h2 className="pp-h2" id="pp-policy">
              {invite.policy.title}
            </h2>
            <div
              className="pp-policy"
              onScroll={(event) => {
                const element = event.currentTarget;
                if (
                  element.scrollTop + element.clientHeight >=
                  element.scrollHeight - 4
                )
                  setRead(true);
              }}
              ref={policy}
              tabIndex={0}
            >
              <p>{invite.policy.markdown}</p>
              {invite.policy.lateCancellation ? (
                <p>{invite.policy.lateCancellation}</p>
              ) : null}
            </div>
            <Checkbox
              checked={accepted}
              disabled={!read}
              label="I’ve read and accept this cancellation policy"
              onCheckedChange={(checked) => setAccepted(checked === true)}
            />
            {!read ? (
              <p className="td-meta">Scroll to the end of the policy first.</p>
            ) : null}
            {pointed && missing ? (
              <p className="ck-needed" role="alert">
                {missing}
              </p>
            ) : null}
          </section>
          <div className="pp-submit">
            <Button
              aria-describedby="pp-pay-helper"
              onClick={missing ? pointAtPolicy : accept}
              size="lg"
              variant="primary"
            >
              {hostPaid ? "Accept invitation" : `Pay my share: ${share}`}
            </Button>
            <p className="td-meta" id="pp-pay-helper">
              {missing ?? "A confirmation comes next, before anything is paid."}
            </p>
          </div>
        </>
      )}
      {confirm.dialog}
    </div>
  );
}
