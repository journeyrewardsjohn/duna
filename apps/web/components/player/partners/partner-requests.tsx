"use client";

/**
 * Requests to team up on the partner board. On your posts (and your
 * juniors'): who asked, their Duna Rating, their note and why a decision
 * is needed, with Approve / Decline for whoever may decide (the poster, or
 * a junior's parent or guardian). Your own requests show where they stand
 * and can be withdrawn while pending. Juniors appear by first name and last
 * initial.
 */
import { report } from "@duna/observability";
import { Button, Card, Chip, Rise, useConfirm } from "@duna/ui/tideline";
import { useState } from "react";
import {
  decidePartnerRequestAction,
  withdrawPartnerRequestAction,
} from "@/app/(next)/(app)/app/partners/actions";
import { unwrap } from "../action-result";
import type { PartnerRequest } from "../api-types";

const STATUS: Record<
  PartnerRequest["status"],
  { readonly label: string; readonly tone: "info" | "positive" | "neutral" }
> = {
  pending: { label: "Waiting", tone: "info" },
  approved: { label: "Approved", tone: "positive" },
  declined: { label: "Declined", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
  expired: { label: "Ended", tone: "neutral" },
};

function whyWords(request: PartnerRequest): string {
  const words: string[] = [];
  if (request.needs.includes("rating"))
    words.push("Outside the Duna Rating range on the post");
  if (request.needs.includes("guardian"))
    words.push("An adult asking to partner a junior");
  return words.join(". ");
}

export function PartnerRequests({
  incoming: initialIncoming,
  outgoing: initialOutgoing,
}: {
  readonly incoming: readonly PartnerRequest[];
  readonly outgoing: readonly PartnerRequest[];
}) {
  const confirm = useConfirm();
  const [incoming, setIncoming] = useState(initialIncoming);
  const [outgoing, setOutgoing] = useState(initialOutgoing);

  const decide = (request: PartnerRequest, approve: boolean) =>
    void confirm
      .run({
        tier: "confirm",
        title: approve
          ? `Approve ${request.player.displayName}?`
          : `Decline ${request.player.displayName}?`,
        description: approve
          ? `${request.player.displayName} can then take the place with ${request.poster.displayName} for ${request.division.name} at ${request.event.title}. They still register or pay for their own spot.${request.needs.includes("guardian") ? " As the junior’s parent or guardian, this is your approval of an adult partner." : ""}`
          : `${request.player.displayName} is told kindly, and can’t ask again for this post.`,
        verb: approve ? "Approve" : "Decline",
        cancelLabel: "Not now",
        agentConfirm: `${approve ? "Approves" : "Declines"} ${request.player.displayName}'s request to team up`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await decidePartnerRequestAction({
              requestId: request.id,
              approve,
              idempotencyKey,
            }),
          ),
        success: approve ? "Approved" : "Declined",
        report: (error) =>
          report(error, { event: "web.partner_board.decide_failed" }),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        const status = outcome.result.status;
        setIncoming((current) =>
          current.map((item) =>
            item.id === request.id
              ? { ...item, status, canDecide: false }
              : item,
          ),
        );
      });

  const withdraw = (request: PartnerRequest) =>
    void confirm
      .run({
        tier: "confirm",
        title: "Withdraw this request?",
        description: `${request.poster.displayName} won’t be asked any more. You can’t ask again for this post.`,
        verb: "Withdraw",
        cancelLabel: "Keep it",
        agentConfirm: "Withdraws a partner board request",
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await withdrawPartnerRequestAction({
              requestId: request.id,
              idempotencyKey,
            }),
          ),
        success: "Request withdrawn",
        report: (error) =>
          report(error, { event: "web.partner_board.withdraw_failed" }),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setOutgoing((current) =>
          current.map((item) =>
            item.id === request.id
              ? { ...item, status: "withdrawn" as const }
              : item,
          ),
        );
      });

  const card = (request: PartnerRequest, mine: boolean) => (
    <li key={request.id}>
      <Card className="pp-plan">
        <div className="pp-plan__top">
          <Chip kind="status" tone={STATUS[request.status].tone}>
            {STATUS[request.status].label}
          </Chip>
          {(mine ? request.player : request.poster).junior ? (
            <Chip kind="identity">Junior</Chip>
          ) : null}
          <span className="pp-plan__kind">{request.division.name}</span>
        </div>
        <div className="pp-plan__group">
          <p className="pp-plan__title">
            {mine
              ? request.player.displayName
              : `You asked ${request.poster.displayName}`}
          </p>
          {mine && request.player.rating !== undefined ? (
            <Chip kind="metric">
              <span className="td-num">{request.player.rating.toFixed(1)}</span>
            </Chip>
          ) : null}
        </div>
        {request.note ? <p className="td-body">“{request.note}”</p> : null}
        <p className="pp-plan__when">
          {mine
            ? `Wants to partner ${request.poster.displayName} · ${request.event.title}`
            : request.event.title}
        </p>
        <p className="td-meta">
          {whyWords(request)}.
          {!mine && request.status === "approved"
            ? " Take the place from the board before registration closes."
            : ""}
        </p>
        <div className="pp-row-actions">
          {mine && request.canDecide ? (
            <>
              <Button
                onClick={() => decide(request, true)}
                size="sm"
                variant="primary"
              >
                Approve
              </Button>
              <Button
                onClick={() => decide(request, false)}
                size="sm"
                variant="secondary"
              >
                Decline
              </Button>
            </>
          ) : null}
          {!mine && request.status === "pending" ? (
            <Button onClick={() => withdraw(request)} size="sm" variant="ghost">
              Withdraw
            </Button>
          ) : null}
        </div>
      </Card>
    </li>
  );

  return (
    <Rise>
      <div className="pp-stack">
        {incoming.length > 0 ? (
          <ul aria-label="Requests to team up with you" className="pp-cards">
            {incoming.map((request) => card(request, true))}
          </ul>
        ) : null}
        {outgoing.length > 0 ? (
          <ul aria-label="Your requests to team up" className="pp-cards">
            {outgoing.map((request) => card(request, false))}
          </ul>
        ) : null}
        {confirm.dialog}
      </div>
    </Rise>
  );
}
