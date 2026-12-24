"use client";

/**
 * A club invited someone to its staff (`/join/team/[inviteToken]`), in the
 * club's own look: who is asking, what they would do, one action. Accepting
 * goes straight on to Duna HQ, open on that club.
 */
import type { StaffInvitation } from "@duna/api";
import { report } from "@duna/observability";
import { Button, Notice, useAction } from "@duna/ui/tideline";
import { claimTeamInvitationAction } from "@/app/(next)/(site)/join/team/[inviteToken]/actions";
import { unwrap } from "@/components/player/action-result";
import { DUNA_HQ_URL } from "@/lib/site-urls";
import { useAcceptAfterSignIn } from "./accept-after-sign-in";
import { AccountChoice, SignedInAs } from "./account-choice";
import { ClubName, clubMedia } from "./club-hero";
import { JoinFrame } from "./join-frame";
import { errorWords, JoinClosed, JoinRefused } from "./join-states";

const roles: Readonly<
  Record<
    StaffInvitation["role"],
    { readonly as: string; readonly does: string }
  >
> = {
  director: {
    as: "a director",
    does: "Lead the club with its owner: people, events, team and money.",
  },
  manager: {
    as: "a manager",
    does: "Run the club day to day: people, the schedule and the team.",
  },
  coach: {
    as: "a coach",
    does: "Run sessions, plan practices and score matches.",
  },
  "front-desk": {
    as: "front desk",
    does: "Check people in, book courts and take payments.",
  },
  accountant: {
    as: "an accountant",
    does: "See the club's money and reports.",
  },
};

export function TeamInvitation({
  invitation,
  inviteToken,
  viewer,
}: {
  readonly invitation: StaffInvitation;
  readonly inviteToken: string;
  readonly viewer: { readonly signedIn: boolean; readonly name?: string };
}) {
  const { club, inviterName } = invitation;
  const role = roles[invitation.role];
  const here = `/join/team/${encodeURIComponent(inviteToken)}`;
  const hq = `${DUNA_HQ_URL}/welcome/open?organization=${encodeURIComponent(invitation.organizationId)}`;
  const claim = useAction(
    async ({ idempotencyKey }) =>
      unwrap(await claimTeamInvitationAction({ inviteToken, idempotencyKey })),
    {
      onSuccess: () => window.location.assign(hq),
      report: (error) => report(error, { event: "web.join.team_claim_failed" }),
    },
  );
  const joined = claim.status === "success";
  const open = !joined && invitation.status === "pending";
  const yours = joined || invitation.claimedByYou;
  useAcceptAfterSignIn(inviteToken, open && viewer.signedIn, claim.run);

  return (
    <JoinFrame
      facts={
        yours
          ? []
          : [
              {
                icon: "users",
                title: `You'd join as ${role.as}`,
                text: role.does,
              },
              {
                icon: "policy",
                title:
                  invitation.workerClassification === "w2-employee"
                    ? "W-2 employee"
                    : "1099 contractor",
                text: "The club sets this. Your personal details stay yours to add and change.",
              },
            ]
      }
      from={<ClubName club={club} />}
      lead={
        yours
          ? joined
            ? "Opening Duna HQ, where the club runs."
            : "Duna HQ is where the club runs. It opens on your club."
          : `Hi ${invitation.invitedName.split(" ")[0]}. ${inviterName ?? "The club"} invited you to work with the club on Duna.`
      }
      media={clubMedia(club)}
      title={yours ? `You're on the team.` : `Join ${club.name}.`}
    >
      {claim.status === "error" ? (
        <JoinRefused
          message={errorWords(
            claim.error,
            "This team invitation could not be accepted.",
          )}
          reference={claim.reference}
          signInHref={`/sign-in?returnTo=${encodeURIComponent(here)}`}
        />
      ) : null}
      {yours ? (
        <div className="jn-actions" role="status">
          <Button href={hq} size="lg" variant="primary">
            Open Duna HQ
          </Button>
        </div>
      ) : null}
      {open && viewer.signedIn ? (
        <>
          <div className="jn-actions">
            <Button
              {...claim.buttonProps}
              data-agent-confirm={`Accepts the staff invitation from ${club.name}`}
              size="lg"
              variant="primary"
            >
              Join {club.name}
            </Button>
          </div>
          <SignedInAs here={here} name={viewer.name} />
        </>
      ) : null}
      {open && !viewer.signedIn ? (
        <AccountChoice here={here} inviteToken={inviteToken} />
      ) : null}
      <JoinClosed
        expired={`Ask ${club.name} to send a new one.`}
        status={invitation.status}
      />
      {invitation.status === "claimed" && !yours ? (
        <JoinUsed club={club.name} here={here} signedIn={viewer.signedIn} />
      ) : null}
    </JoinFrame>
  );
}

/** Accepted already, by an account that isn't the one looking. */
export function JoinUsed({
  club,
  here,
  signedIn,
}: {
  readonly club: string;
  readonly here: string;
  readonly signedIn: boolean;
}) {
  return (
    <Notice
      action={
        <Button
          href={`/sign-in?returnTo=${encodeURIComponent(here)}`}
          size="sm"
          variant="secondary"
        >
          {signedIn ? "Use a different account" : "Sign in"}
        </Button>
      }
      role="status"
      title="This invitation was already accepted"
      tone="info"
    >
      {signedIn
        ? `Another account accepted it. If that was yours, sign in with it. If not, ask ${club} for a new one.`
        : `If that was you, sign in to carry on. If not, ask ${club} for a new one.`}
    </Notice>
  );
}
