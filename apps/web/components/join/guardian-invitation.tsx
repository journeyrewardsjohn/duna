"use client";

/**
 * A child asked a parent or guardian to connect (`/join/guardian/[token]`).
 * The steps are unchanged: read the disclosure, tick it, accept. The consent
 * text shown is the text recorded (`GUARDIAN_CONSENT_DISCLOSURE`).
 */
import type { AppRouter } from "@duna/api";
import { report } from "@duna/observability";
import { Button, Checkbox, Notice, Rise, useAction } from "@duna/ui/tideline";
import type { inferRouterOutputs } from "@trpc/server";
import { useState } from "react";
import { claimGuardianInvitationAction } from "@/app/(next)/(site)/join/guardian/[token]/actions";
import { unwrap } from "@/components/player/action-result";
import { JoinFrame } from "./join-frame";
import { errorWords, JoinClosed, JoinRefused } from "./join-states";

type Invitation = NonNullable<
  inferRouterOutputs<AppRouter>["public"]["guardianInvitation"]
>;

export function GuardianInvitation({
  consentDisclosure,
  invitation,
  signedIn,
  token,
}: {
  readonly consentDisclosure: string;
  readonly invitation: Invitation;
  readonly signedIn: boolean;
  readonly token: string;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [complete, setComplete] = useState(invitation.status === "claimed");
  const [justClaimed, setJustClaimed] = useState(false);
  const signInHref = `/sign-in?returnTo=${encodeURIComponent(`/join/guardian/${encodeURIComponent(token)}`)}`;
  const claim = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await claimGuardianInvitationAction({
          token,
          consentConfirmed: true,
          idempotencyKey,
        }),
      ),
    {
      onSuccess: () => {
        setComplete(true);
        setJustClaimed(true);
      },
      report: (error) =>
        report(error, { event: "web.join.guardian_claim_failed" }),
    },
  );
  const open = !complete && invitation.status === "pending";

  return (
    <JoinFrame
      facts={[
        {
          icon: "policy",
          title: "Review before access",
          text: "Accepting records your consent and creates a pending relationship. It does not immediately unlock spending, payouts, or waiver authority.",
        },
      ]}
      from="Duna family"
      lead="A child started this account and asked a parent or legal guardian to complete the protected family connection."
      title={
        complete
          ? "Guardian request received."
          : `Connect with ${invitation.childDisplayName}.`
      }
    >
      {open && signedIn ? (
        <div className="jn-consent">
          <Checkbox
            checked={confirmed}
            label={consentDisclosure}
            onCheckedChange={(checked) => setConfirmed(checked === true)}
          />
        </div>
      ) : null}

      {claim.status === "error" ? (
        <JoinRefused
          message={errorWords(
            claim.error,
            "This guardian invitation could not be accepted.",
          )}
          reference={claim.reference}
          signInHref={signInHref}
        />
      ) : null}

      {open ? (
        signedIn ? (
          <div className="jn-actions">
            <Button
              {...claim.buttonProps}
              data-agent-confirm="Records parent or guardian consent and connects the accounts"
              disabled={!confirmed}
              size="lg"
              variant="primary"
            >
              Accept as parent or guardian
            </Button>
            {!confirmed ? (
              <p className="td-meta">
                Confirm the parent or legal-guardian disclosure to continue.
              </p>
            ) : null}
          </div>
        ) : (
          <div className="jn-actions">
            <Button href={signInHref} size="lg" variant="primary">
              Sign in or create an adult account
            </Button>
          </div>
        )
      ) : null}

      <JoinClosed
        expired="This invitation expired. Ask the child to create a new link."
        status={invitation.status}
      />

      {complete ? (
        <Rise>
          <Notice
            role="status"
            title={
              justClaimed
                ? `You are connected to ${invitation.childDisplayName}.`
                : "This invitation was already accepted"
            }
            tone="positive"
          >
            {justClaimed
              ? "Protected payments, waivers, and wallet controls unlock after Duna verifies the guardian relationship."
              : "If that was you, your household shows the connection. If it wasn’t, ask the child to send a new link."}
            <div className="jn-actions">
              <Button href="/app/settings" size="sm" variant="primary">
                Review household
              </Button>
            </div>
          </Notice>
        </Rise>
      ) : null}
    </JoinFrame>
  );
}
