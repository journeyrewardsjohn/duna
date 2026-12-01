"use client";

/**
 * A club invited someone to its staff (`/join/team/[inviteToken]`): the
 * role, the classification the club set, and one action to accept.
 */
import { report } from "@duna/observability";
import { Button, Notice, Rise, useAction } from "@duna/ui/tideline";
import { useState } from "react";
import { claimTeamInvitationAction } from "@/app/(next)/(site)/join/team/[inviteToken]/actions";
import { unwrap } from "@/components/player/action-result";
import { JoinFrame } from "./join-frame";
import { errorWords, JoinClosed, JoinRefused } from "./join-states";

interface TeamInvitationData {
  readonly organizationName: string;
  readonly invitedName: string;
  readonly role: "coach" | "director" | "manager" | "front-desk" | "accountant";
  readonly workerClassification: "1099-contractor" | "w2-employee";
  readonly status: "pending" | "claimed" | "expired" | "cancelled";
}

export function TeamInvitation({
  invitation,
  inviteToken,
  signedIn,
}: {
  readonly invitation: TeamInvitationData;
  readonly inviteToken: string;
  readonly signedIn: boolean;
}) {
  const [complete, setComplete] = useState(invitation.status === "claimed");
  const [justClaimed, setJustClaimed] = useState(false);
  const signInHref = `/sign-in?returnTo=${encodeURIComponent(`/join/team/${encodeURIComponent(inviteToken)}`)}`;
  const claim = useAction(
    async ({ idempotencyKey }) =>
      unwrap(await claimTeamInvitationAction({ inviteToken, idempotencyKey })),
    {
      onSuccess: () => {
        setComplete(true);
        setJustClaimed(true);
      },
      report: (error) => report(error, { event: "web.join.team_claim_failed" }),
    },
  );
  const open = !complete && invitation.status === "pending";

  return (
    <JoinFrame
      facts={[
        {
          icon: "policy",
          title:
            invitation.workerClassification === "w2-employee"
              ? "W-2 employee"
              : "1099 contractor",
          text: "This classification is controlled by the organization. You provide and maintain your own personal details after accepting.",
        },
      ]}
      from={invitation.organizationName}
      lead={`Accept to connect your Duna identity as ${invitation.role.replaceAll("-", " ")}. The organization can assign sessions and measure your performance without taking ownership of your login.`}
      title={
        complete ? "Welcome to the team." : `Join as ${invitation.invitedName}.`
      }
    >
      {claim.status === "error" ? (
        <JoinRefused
          message={errorWords(
            claim.error,
            "This team invitation could not be accepted.",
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
              data-agent-confirm={`Accepts the staff invitation from ${invitation.organizationName}`}
              size="lg"
              variant="primary"
            >
              Accept team invitation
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
            title={
              justClaimed
                ? "You’re connected."
                : "This invitation was already accepted"
            }
            tone="positive"
          >
            {justClaimed
              ? "Complete your own address, availability, and goals in Team settings."
              : "If that was you, the club is in your account. If it wasn’t, ask the organization to send a new one."}
            <div className="jn-actions">
              <Button href="/app" size="sm" variant="primary">
                Open Duna
              </Button>
            </div>
          </Notice>
        </Rise>
      ) : null}
    </JoinFrame>
  );
}
