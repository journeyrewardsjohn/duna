"use client";

/**
 * A club invited a player (`/join/organization/[inviteToken]`), sometimes
 * into an event place. Same steps and words as before: what accepting does,
 * whether anything is owed, then one action.
 */
import type { PlayerInvitation } from "@duna/api";
import { report } from "@duna/observability";
import { Button, Notice, Rise, useAction } from "@duna/ui/tideline";
import { useState } from "react";
import { claimOrganizationInvitationAction } from "@/app/(next)/(site)/join/organization/[inviteToken]/actions";
import { unwrap } from "@/components/player/action-result";
import { JoinFrame, type JoinFact } from "./join-frame";
import { errorWords, JoinClosed, JoinRefused } from "./join-states";

export function OrganizationInvitation({
  invitation,
  inviteToken,
  signedIn,
}: {
  readonly invitation: PlayerInvitation;
  readonly inviteToken: string;
  readonly signedIn: boolean;
}) {
  const [complete, setComplete] = useState(invitation.status === "claimed");
  const [notice, setNotice] = useState<string>();
  const [nextPath, setNextPath] = useState<string | undefined>(
    invitation.event?.claimPath,
  );
  const signInHref = `/sign-in?returnTo=${encodeURIComponent(`/join/organization/${encodeURIComponent(inviteToken)}`)}`;
  const event = invitation.event;
  const claim = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await claimOrganizationInvitationAction({
          inviteToken,
          idempotencyKey,
        }),
      ),
    {
      onSuccess: (result) => {
        setComplete(true);
        setNextPath(result.nextPath);
        setNotice(
          event?.paymentTreatment === "complimentary"
            ? "Your Duna profile is connected and the organizer has covered your entry."
            : event?.paymentTreatment === "to-be-paid"
              ? "Your Duna profile is connected. Your place is registered and payment is still required."
              : result.guardianReviewRequired
                ? "The player has been added privately. The guardian relationship is now queued for review."
                : "You are connected to the organization.",
        );
      },
      report: (error) =>
        report(error, { event: "web.join.organization_claim_failed" }),
    },
  );
  const open = !complete && invitation.status === "pending";

  const facts: JoinFact[] = [];
  if (event) {
    facts.push({
      icon: "calendar",
      title: event.title,
      text: new Date(event.startsAt).toLocaleString("en-US", {
        timeZone: event.timezone,
        weekday: "long",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
    });
    facts.push(
      event.paymentTreatment === "complimentary"
        ? {
            icon: "pass",
            title: "Your entry is comped",
            text: "The organizer covered your entry. You will not be charged.",
          }
        : {
            icon: "pay",
            title: "Payment required after acceptance",
            text: "Your place is registered and held, but remains unpaid until checkout is complete.",
          },
    );
  }
  facts.push({
    icon: "policy",
    title: invitation.isMinor ? "Protected minor profile" : "Your identity",
    text: invitation.isMinor
      ? `Guardian recipient: ${invitation.guardianName ?? "parent or guardian"}`
      : "The operator cannot create or take over your Duna login.",
  });

  return (
    <JoinFrame
      facts={facts}
      from={invitation.organizationName}
      lead={
        complete && event
          ? `Your Duna profile is now connected to ${event.divisionName} at ${event.title}.`
          : invitation.isMinor
            ? "A parent or guardian accepts this invitation. The child’s profile stays private and no spending authority is granted until Duna completes its guardian review."
            : event
              ? `Accept to connect your Duna identity to ${event.divisionName} at ${event.title}.`
              : "Accept to add your Duna identity to this organization’s player roster."
      }
      title={
        complete
          ? event
            ? "You’re in."
            : "You’re connected."
          : invitation.isMinor
            ? `Connect ${invitation.invitedName}.`
            : event
              ? `${invitation.invitedName}, your spot is waiting.`
              : `Join as ${invitation.invitedName}.`
      }
    >
      {claim.status === "error" ? (
        <JoinRefused
          message={errorWords(
            claim.error,
            "This invitation could not be accepted.",
          )}
          reference={claim.reference}
          signInHref={signInHref}
        />
      ) : null}
      {open ? (
        <div className="jn-actions">
          {signedIn ? (
            <Button
              {...claim.buttonProps}
              data-agent-confirm={`Accepts the invitation from ${invitation.organizationName}`}
              size="lg"
              variant="primary"
            >
              {invitation.isMinor
                ? "Accept as parent or guardian"
                : "Accept invitation"}
            </Button>
          ) : (
            <Button href={signInHref} size="lg" variant="primary">
              Sign in to accept
            </Button>
          )}
        </div>
      ) : null}
      <JoinClosed
        expired="This invitation expired. Ask the organization to send a new one."
        status={invitation.status}
      />
      {complete ? (
        <Rise>
          <Notice
            role="status"
            title={notice ? "Accepted" : "This invitation was already accepted"}
            tone="positive"
          >
            {notice ??
              "If that was you, carry on below. If it wasn’t, ask the organization to send a new one."}
            <div className="jn-actions">
              <Button href={nextPath ?? "/app"} size="sm" variant="primary">
                {event?.paymentTreatment === "to-be-paid"
                  ? "Continue to payment"
                  : event
                    ? "See my tournament spot"
                    : "Open Duna"}
              </Button>
            </div>
          </Notice>
        </Rise>
      ) : null}
    </JoinFrame>
  );
}
