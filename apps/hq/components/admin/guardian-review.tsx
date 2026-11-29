"use client";

import type { GuardianReviewItem } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  EmptyState,
  Field,
  Textarea,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { unwrap } from "../setup/setup-result";
import { reviewGuardianAction } from "./admin-actions";

const when = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

/**
 * Guardian relationships waiting for a person: verify only after checking
 * identity and relationship evidence. Verifying unlocks guardian-gated
 * registration, payment, consent and messages; it never replaces the
 * guardian's own attestation.
 */
export function GuardianReviews({
  reviews,
}: {
  readonly reviews: readonly GuardianReviewItem[];
}) {
  if (reviews.length === 0) {
    return (
      <EmptyState
        description="Verified and rejected decisions stay in the audit log."
        title="No guardian relationships wait for review"
      />
    );
  }
  return (
    <ul aria-label="Guardian relationships to review" className="adm-cases">
      {reviews.map((review) => (
        <li key={`${review.guardianId}:${review.minorId}`}>
          <GuardianReview review={review} />
        </li>
      ))}
    </ul>
  );
}

function GuardianReview({ review }: { readonly review: GuardianReviewItem }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [reason, setReason] = useState("");
  const consent = review.consent?.granted === true;
  const short = reason.trim().length < 10;
  const decide = useAction(
    async ({ idempotencyKey }, decision: "verified" | "rejected") => {
      const outcome = await confirm.run({
        tier: "confirm",
        destructive: decision === "rejected",
        title:
          decision === "verified"
            ? `Verify ${review.guardianName} as ${review.minorName}'s guardian?`
            : `Reject ${review.guardianName} as ${review.minorName}'s guardian?`,
        description: reason.trim(),
        affected:
          decision === "verified"
            ? "Guardian-gated registration, payments, consent and messages open for this guardian."
            : "The guardian keeps no guardian controls for this minor.",
        verb: decision === "verified" ? "Verify relationship" : "Reject",
        cancelLabel: "Not yet",
        agentConfirm: `Decides a guardian relationship: ${decision}`,
        perform: async () =>
          unwrap(
            await reviewGuardianAction({
              guardianId: review.guardianId,
              minorId: review.minorId,
              decision,
              reason,
              idempotencyKey,
            }),
          ),
        success:
          decision === "verified"
            ? "Relationship verified"
            : "Relationship rejected",
        report,
      });
      if (outcome.status === "done") router.refresh();
    },
  );
  return (
    <article
      aria-label={`${review.guardianName} and ${review.minorName}`}
      className="adm-case"
    >
      {confirm.dialog}
      <header className="adm-case__head">
        <strong>
          {review.guardianName} for {review.minorName}
        </strong>
        <Chip kind="status" tone={consent ? "positive" : "danger"}>
          {consent ? "Consent recorded" : "Consent missing"}
        </Chip>
      </header>
      <dl className="adm-facts">
        <div>
          <dt className="td-meta">Relationship</dt>
          <dd>
            {review.relationship} ·{" "}
            {review.minorAgeBand === "under-13" ? "Under 13" : "Age 13 to 17"}
          </dd>
        </div>
        <div>
          <dt className="td-meta">Guardian permissions</dt>
          <dd>
            {review.emergencyContact
              ? "Emergency contact"
              : "Not an emergency contact"}{" "}
            ·{" "}
            {review.canApproveSpending
              ? "May approve spending"
              : "No spending approval"}
          </dd>
        </div>
        <div>
          <dt className="td-meta">Consent evidence</dt>
          <dd>
            {review.consent
              ? `${review.consent.method.replaceAll("-", " ")} · ${review.consent.disclosureVersion} · ${when.format(new Date(review.consent.occurredAt))}`
              : "No consent on record"}
          </dd>
        </div>
      </dl>
      <Field
        hint="At least 10 characters: the evidence you checked and why."
        label="Review reason"
      >
        <Textarea
          maxLength={500}
          onChange={(event) => setReason(event.currentTarget.value)}
          rows={2}
          value={reason}
        />
      </Field>
      <div className="adm-actions">
        <Button
          disabled={short || decide.pending}
          onClick={() => void decide.run("rejected")}
          size="sm"
          variant="secondary"
        >
          Reject
        </Button>
        <Button
          disabled={short || !consent}
          loading={decide.pending}
          onClick={() => void decide.run("verified")}
          size="sm"
          variant="primary"
        >
          Verify relationship
        </Button>
      </div>
    </article>
  );
}
