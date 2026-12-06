"use client";

/**
 * "Waive" a balance owed for a shared booking: a reason (required, kept on
 * record with who waived it), then a confirmation that restates the amount
 * and the owner. The server checks `payments:write` again.
 */
import { report } from "@duna/observability";
import { Button, Field, Rise, Textarea, useConfirm } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { unwrap } from "../money/money-action-result";
import { waiveBalanceAction } from "./actions";
import { waiveReasonProblem } from "./shared-model";
import "./shared-bookings.css";

export function WaiveBalance({
  bookingId,
  ownerName,
  amount,
}: {
  readonly bookingId: string;
  readonly ownerName: string;
  /** The amount as the server sent it, formatted. */
  readonly amount: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const problem = waiveReasonProblem(reason);

  const waive = () => {
    setTouched(true);
    if (problem) return;
    void confirm
      .run({
        tier: "strong",
        destructive: true,
        title: `Waive ${amount} owed by ${ownerName}?`,
        description: `${ownerName} no longer owes this balance and can book here again.`,
        amount,
        recipients: ownerName,
        consequence: `The club gives up this ${amount}. Your reason is kept on record with your name: “${reason.trim()}”`,
        verb: `Waive ${amount}`,
        cancelLabel: "Keep the balance",
        agentConfirm: `Waives the ${amount} balance ${ownerName} owes for a shared booking`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await waiveBalanceAction({
              bookingId,
              reason: reason.trim(),
              idempotencyKey,
            }),
          ),
        success: `${amount} waived for ${ownerName}`,
        report: (error) =>
          report(error, { event: "hq.shared_bookings.waive_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setOpen(false);
          setReason("");
          router.refresh();
        }
      });
  };

  if (!open) {
    return (
      <>
        <Button
          aria-label={`Waive the balance ${ownerName} owes`}
          onClick={() => setOpen(true)}
          size="sm"
          variant="secondary"
        >
          Waive
        </Button>
        {confirm.dialog}
      </>
    );
  }
  return (
    <Rise className="money-inline-form sbk-waive" from="top">
      <Field
        error={touched ? problem : undefined}
        hint="Kept on record with your name."
        label={`Why waive what ${ownerName} owes?`}
      >
        <Textarea
          maxLength={500}
          onChange={(event) => setReason(event.currentTarget.value)}
          rows={2}
          value={reason}
        />
      </Field>
      <div className="money-form-actions">
        <Button onClick={() => setOpen(false)} size="sm" variant="ghost">
          Cancel
        </Button>
        <Button onClick={waive} size="sm" variant="danger">
          Waive {amount}…
        </Button>
      </div>
      {confirm.dialog}
    </Rise>
  );
}
