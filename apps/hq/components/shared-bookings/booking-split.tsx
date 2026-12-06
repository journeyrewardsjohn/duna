"use client";

/**
 * A shared court booking's split in the schedule's side panel
 * (`operator.sharedBookings.booking`). It renders only what the server sent
 * for this role: amounts for people who may see money, who has paid for the
 * front desk, names only for a coach or a scorer (no state, no amount, and
 * never a zero in their place). A person who may collect at the desk can
 * record an unpaid share as paid there, after a confirmation.
 */
import { formatMoneyMinor, formatVenueDateTime } from "@duna/core";
import { report } from "@duna/observability";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Field,
  Input,
  RadioGroup,
  RadioOption,
  Rise,
  type useConfirm,
} from "@duna/ui/tideline";
import { useEffect, useState } from "react";
import { unwrap } from "../money/money-action-result";
import { loadBookingSplitAction, recordDeskShareAction } from "./actions";
import {
  deskMethods,
  deskPayable,
  mayHaveSplit,
  shareWords,
  showsPaidState,
  type DeskMethod,
  type SplitShare,
  type SplitStatus,
} from "./shared-model";
import "./shared-bookings.css";

type Confirm = ReturnType<typeof useConfirm>;

export function BookingSplit({
  item,
  canCollect,
  confirm,
  onChanged,
}: {
  readonly item: { readonly id: string; readonly source: string };
  /** Records desk payments (`payments:collect`); the server checks again. */
  readonly canCollect: boolean;
  readonly confirm: Confirm;
  readonly onChanged: () => void;
}) {
  const [status, setStatus] = useState<SplitStatus | null>(null);
  const [failed, setFailed] = useState<string>();
  const [recording, setRecording] = useState<string | null>(null);
  const [method, setMethod] = useState<DeskMethod>("cash");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!mayHaveSplit({ id: item.id, source: item.source })) return;
    let stale = false;
    void loadBookingSplitAction({ id: item.id, source: item.source }).then(
      (answer) => {
        if (stale) return;
        if (answer.ok) setStatus(answer.data);
        else setFailed(answer.message);
      },
    );
    return () => {
      stale = true;
    };
  }, [item.id, item.source]);

  if (failed) {
    return (
      <p className="sbk-quiet" role="status">
        {failed}
      </p>
    );
  }
  if (!status) return null;

  const paidState = showsPaidState(status);
  const active = status.shares.filter((share) => share.state !== "removed");
  const cash = (minor: number) => formatMoneyMinor(minor, status.currency);

  const record = (share: SplitShare) =>
    void confirm
      .run({
        tier: "strong",
        title:
          share.shareMinor !== undefined
            ? `Record ${cash(share.shareMinor)} paid at the desk?`
            : `Record ${share.displayName}’s share as paid at the desk?`,
        description: `Marks ${share.displayName}’s share of this booking paid at the desk (${deskMethods.find((entry) => entry.value === method)?.label.toLowerCase()}).`,
        ...(share.shareMinor !== undefined
          ? { amount: cash(share.shareMinor) }
          : {}),
        recipients: share.displayName,
        consequence:
          "No card is charged and no money moves in Duna Pay. The booking owner is no longer charged for this share.",
        verb:
          share.shareMinor !== undefined
            ? `Record ${cash(share.shareMinor)} paid`
            : "Record the share as paid",
        cancelLabel: "Not yet",
        agentConfirm: `Records ${share.displayName}'s share of a shared court booking as paid at the desk`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await recordDeskShareAction({
              bookingId: status.bookingId,
              participantId: share.participantId,
              method,
              ...(note.trim() ? { note: note.trim() } : {}),
              idempotencyKey,
            }),
          ),
        success: (result) =>
          `${formatMoneyMinor(result.amountMinor, result.currency)} recorded as paid at the desk`,
        report: (error) =>
          report(error, { event: "hq.shared_bookings.desk_share_failed" }),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setStatus(outcome.result.status);
        setRecording(null);
        setNote("");
        onChanged();
      });

  return (
    <section
      aria-label="Shared payment"
      className="sbk-split"
      data-testid="booking-split"
    >
      <h3>
        Shared payment
        {status.paidCount !== undefined ? (
          <>
            {" · "}
            <span className="sch-time">
              {status.paidCount} of {active.length} paid
            </span>
          </>
        ) : null}
      </h3>
      <ul className="sbk-shares">
        {active.map((share) => {
          const words = shareWords(share.state);
          const open = recording === share.participantId;
          return (
            <li className="sbk-share" key={share.participantId}>
              <span className="sbk-share__who">
                {share.displayName}
                {share.owner ? <small>Booking owner</small> : null}
              </span>
              <span className="sbk-share__end">
                {share.shareMinor !== undefined ? (
                  <span className="sbk-amount">{cash(share.shareMinor)}</span>
                ) : null}
                {words ? (
                  <span className="sbk-state" data-tone={words.tone}>
                    <Icon name={words.icon} size="chip" />
                    {words.label}
                  </span>
                ) : null}
                {canCollect && deskPayable(share) && !open ? (
                  <Button
                    aria-label={`Record ${share.displayName}’s share paid at the desk`}
                    onClick={() => setRecording(share.participantId)}
                    size="sm"
                    variant="secondary"
                  >
                    Record a share paid at the desk
                  </Button>
                ) : null}
              </span>
              {open ? (
                <Rise className="sbk-form sbk-waive" from="top">
                  <RadioGroup
                    aria-label="How it was paid"
                    onValueChange={(value: unknown) =>
                      setMethod(value as DeskMethod)
                    }
                    value={method}
                  >
                    {deskMethods.map((entry) => (
                      <RadioOption
                        key={entry.value}
                        label={entry.label}
                        value={entry.value}
                      />
                    ))}
                  </RadioGroup>
                  <Field label="Note" optional>
                    <Input
                      maxLength={300}
                      onChange={(event) => setNote(event.currentTarget.value)}
                      value={note}
                    />
                  </Field>
                  <div className="sbk-actions">
                    <Button
                      onClick={() => setRecording(null)}
                      size="sm"
                      variant="ghost"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={() => record(share)}
                      size="sm"
                      variant="primary"
                    >
                      Record as paid…
                    </Button>
                  </div>
                </Rise>
              ) : null}
            </li>
          );
        })}
      </ul>
      {paidState ? (
        <>
          <dl className="sbk-facts">
            {status.unpaidMinor !== undefined && status.unpaidMinor > 0 ? (
              <div>
                <dt>Still unpaid</dt>
                <dd>{cash(status.unpaidMinor)}</dd>
              </div>
            ) : null}
            {status.shareDeadlineAt ? (
              <div>
                <dt>Shares are due</dt>
                <dd>
                  {formatVenueDateTime(
                    new Date(status.shareDeadlineAt),
                    status.timeZone,
                  )}
                </dd>
              </div>
            ) : null}
          </dl>
          <p className="sbk-next">{status.whatHappensNext}</p>
        </>
      ) : (
        <p className="sbk-quiet">
          The cost of this court is shared between these players.
        </p>
      )}
    </section>
  );
}
