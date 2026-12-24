"use client";

/**
 * A club invited a player (`/join/organization/[inviteToken]`), sometimes
 * into an event place. Same steps and words as before: what accepting does,
 * whether anything is owed, then one action.
 */
import type { PlayerInvitation } from "@duna/api";
import { report } from "@duna/observability";
import { Button, Notice, useAction } from "@duna/ui/tideline";
import { useState } from "react";
import { claimOrganizationInvitationAction } from "@/app/(next)/(site)/join/organization/[inviteToken]/actions";
import { unwrap } from "@/components/player/action-result";
import { useAcceptAfterSignIn } from "./accept-after-sign-in";
import { AccountChoice, SignedInAs } from "./account-choice";
import { ClubName, clubMedia } from "./club-hero";
import { JoinFrame, type JoinFact } from "./join-frame";
import { errorWords, JoinClosed, JoinRefused } from "./join-states";
import { JoinUsed } from "./team-invitation";

export function OrganizationInvitation({
  invitation,
  inviteToken,
  viewer,
}: {
  readonly invitation: PlayerInvitation;
  readonly inviteToken: string;
  readonly viewer: { readonly signedIn: boolean; readonly name?: string };
}) {
  const { club, inviterName } = invitation;
  const [accepted, setAccepted] = useState(false);
  const complete = accepted || invitation.claimedByYou;
  const [notice, setNotice] = useState<string>();
  const [nextPath, setNextPath] = useState<string | undefined>(
    invitation.event?.claimPath,
  );
  const here = `/join/organization/${encodeURIComponent(inviteToken)}`;
  const signInHref = `/sign-in?returnTo=${encodeURIComponent(here)}`;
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
        setAccepted(true);
        setNextPath(result.nextPath);
        setNotice(
          event?.paymentTreatment === "complimentary"
            ? "Your Duna profile is connected and the organizer has covered your entry."
            : event?.paymentTreatment === "to-be-paid"
              ? "Your Duna profile is connected. Your place is registered and payment is still required."
              : result.guardianReviewRequired
                ? "The player has been added privately. The guardian relationship is now queued for review."
                : undefined,
        );
      },
      report: (error) =>
        report(error, { event: "web.join.organization_claim_failed" }),
    },
  );
  const open = !complete && invitation.status === "pending";
  // A parent accepts for a child on this page, with its terms in view.
  const oneStep = !invitation.isMinor;
  useAcceptAfterSignIn(
    inviteToken,
    oneStep && open && viewer.signedIn,
    claim.run,
  );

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
    title: invitation.isMinor
      ? "A protected profile for a minor"
      : "Your account stays yours",
    text: invitation.isMinor
      ? `Sent to ${invitation.guardianName ?? "their parent or guardian"}`
      : "The club can't create or take over your Duna account.",
  });

  return (
    <JoinFrame
      facts={facts}
      from={<ClubName club={club} />}
      lead={
        complete
          ? event
            ? `Your Duna profile is now connected to ${event.divisionName} at ${event.title}.`
            : `You'll see what ${club.name} shares with its players and members.`
          : invitation.isMinor
            ? "A parent or guardian accepts this invitation. The child’s profile stays private and no spending authority is granted until Duna completes its guardian review."
            : event
              ? `Accept to connect your Duna identity to ${event.divisionName} at ${event.title}.`
              : `Hi ${invitation.invitedName.split(" ")[0]}. ${inviterName ?? "The club"} invited you to join the club on Duna.`
      }
      media={clubMedia(club)}
      title={
        complete
          ? event
            ? "You’re in."
            : `Welcome to ${club.name}.`
          : invitation.isMinor
            ? `Connect ${invitation.invitedName}.`
            : event
              ? `${invitation.invitedName}, your spot is waiting.`
              : `Join ${club.name}.`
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
      {open && viewer.signedIn ? (
        <>
          <div className="jn-actions">
            <Button
              {...claim.buttonProps}
              data-agent-confirm={`Accepts the invitation from ${club.name}`}
              size="lg"
              variant="primary"
            >
              {invitation.isMinor
                ? "Accept as parent or guardian"
                : `Join ${club.name}`}
            </Button>
          </div>
          <SignedInAs here={here} name={viewer.name} />
        </>
      ) : null}
      {open && !viewer.signedIn ? (
        <AccountChoice
          here={here}
          inviteToken={inviteToken}
          remember={oneStep}
        />
      ) : null}
      <JoinClosed
        expired={`Ask ${club.name} to send a new one.`}
        status={invitation.status}
      />
      {accepted && notice ? (
        <Notice role="status" tone="positive">
          {notice}
        </Notice>
      ) : null}
      {complete ? (
        <div className="jn-actions">
          <Button
            href={nextPath ?? `/clubs/${club.slug}`}
            size="lg"
            variant="primary"
          >
            {event?.paymentTreatment === "to-be-paid"
              ? "Continue to payment"
              : event
                ? "See my tournament spot"
                : `Open ${club.name}`}
          </Button>
        </div>
      ) : null}
      {invitation.status === "claimed" && !complete ? (
        <JoinUsed club={club.name} here={here} signedIn={viewer.signedIn} />
      ) : null}
    </JoinFrame>
  );
}
