"use client";

/**
 * The "Verify it's you" step of a professional profile claim: why, the four
 * states (Not started, In progress, Verified, Needs another try) and the
 * choice to send without verifying. Drop-in for the onboarding claim step;
 * `/app/identity-check` shows it alone (the return page and the message a
 * Super Admin's request sends).
 */
import { Button, GlassCard, Icon } from "@duna/ui/tideline";
import {
  PRO_IDENTITY_WHY,
  useProIdentityCheck,
} from "./use-pro-identity-check";
import "./pro-identity-check.css";

const STATUS_LABEL = {
  "not-started": "Not started",
  "in-progress": "In progress",
  verified: "Verified",
  "needs-another-try": "Needs another try",
} as const;

export function ProIdentityCheck({
  claimId,
  onSent,
}: {
  readonly claimId: string;
  /** Called once the claim is with Duna for review (verified or not). */
  readonly onSent?: () => void;
}) {
  const check = useProIdentityCheck({ claimId });
  const { view, status } = check;
  const inReview = view?.claimStatus === "review-required";
  const decided = view?.claimStatus === "decided";
  const verified = status === "verified";
  const offerCheck =
    view?.configured !== false &&
    !verified &&
    !decided &&
    status !== "in-progress";

  return (
    <GlassCard className="pid" data-status={status}>
      <header className="pid__head">
        <Icon name={verified ? "verified" : "alert"} size="control" />
        <h2 className="pid__title">
          {verified ? "ID verified" : "Verify it’s you"}
        </h2>
        <span className="pid__status" role="status">
          {STATUS_LABEL[status]}
        </span>
      </header>
      <p className="pid__lead">{PRO_IDENTITY_WHY}</p>

      {view?.configured === false && !verified ? (
        <p className="pid__note">
          ID checks aren’t set up yet. You can send your claim without one, and
          Duna reviews it by hand.
        </p>
      ) : null}
      {status === "in-progress" ? (
        <p className="pid__note">
          Stripe is checking your ID. This usually takes a minute; this page
          updates by itself.
        </p>
      ) : null}
      {status === "needs-another-try" ? (
        <p className="pid__note">
          That check didn’t go through. Try again in good light with your whole
          ID in view.
        </p>
      ) : null}
      {verified ? (
        <p className="pid__note">
          Your claim is with Duna for review. You’ll hear when it’s decided.
        </p>
      ) : null}
      {!verified && inReview ? (
        <p className="pid__note">
          {view?.requested
            ? "Duna asked for an ID check on this claim. It’s in review meanwhile."
            : "Your claim is with Duna for review without an ID check. Verifying now speeds it up."}
        </p>
      ) : null}
      {decided ? (
        <p className="pid__note">This claim has already been decided.</p>
      ) : null}
      {check.error ? (
        <p className="pid__error" role="alert">
          {check.error}
        </p>
      ) : null}

      <div className="pid__actions">
        {offerCheck ? (
          <Button
            loading={check.busy}
            onClick={() => void check.start()}
            variant="primary"
          >
            {status === "needs-another-try" ? "Try again" : "Verify my ID"}
          </Button>
        ) : null}
        {status === "in-progress" ? (
          <Button
            loading={check.busy}
            onClick={() => void check.start()}
            variant="secondary"
          >
            Continue the check
          </Button>
        ) : null}
        {view?.claimStatus === "identity-required" ? (
          <Button
            disabled={check.busy}
            onClick={async () => {
              if (await check.sendWithoutVerifying()) onSent?.();
            }}
            variant="ghost"
          >
            Send without verifying
          </Button>
        ) : null}
        {verified && onSent ? (
          <Button onClick={onSent} variant="secondary">
            Continue
          </Button>
        ) : null}
      </div>
    </GlassCard>
  );
}
