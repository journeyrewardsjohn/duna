"use client";

import type { ClubEntryHostList } from "@duna/api";
import { formatMoney } from "@duna/core";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  ConfirmSlot,
  Field,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { withdrawClubTeamAction } from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { PageSection } from "../shell/page-header";

type Entry = ClubEntryHostList["entries"][number];
type Team = Entry["teams"][number];

const statusWords = {
  held: { words: "Not paid yet", tone: "neutral" },
  entered: { words: "Entered", tone: "positive" },
  waitlisted: { words: "Waitlisted", tone: "warning" },
  released: { words: "Released", tone: "neutral" },
  withdrawn: { words: "Withdrawn", tone: "neutral" },
} as const;

/** Teams that clubs entered here themselves, club by club. */
export function EventClubs({
  sessionId,
  entries,
  canRefund,
}: {
  readonly sessionId: string;
  readonly entries: ClubEntryHostList["entries"];
  readonly canRefund: boolean;
}) {
  const [leaving, setLeaving] = useState<{ entry: Entry; team: Team }>();
  if (!entries.length) return null;
  return (
    <PageSection id="event-clubs" title="Entered by clubs">
      <div className="ev-clubs">
        {entries.map((entry) => (
          <article className="ev-club" key={entry.id}>
            <header className="ev-club__head">
              <div>
                <h3>{entry.clubName}</h3>
                <p className="ev-quiet">
                  {entry.submittedBy.displayName}
                  {entry.submittedBy.email ? (
                    <>
                      {" · "}
                      <a href={`mailto:${entry.submittedBy.email}`}>
                        {entry.submittedBy.email}
                      </a>
                    </>
                  ) : null}
                </p>
              </div>
              {entry.totalMinor === undefined ? null : (
                <strong className="ev-club__money">
                  {formatMoney(entry.totalMinor, entry.currency)}
                </strong>
              )}
            </header>
            <ul>
              {entry.teams.map((team) => {
                const status = statusWords[team.status];
                const active =
                  team.status === "entered" || team.status === "waitlisted";
                return (
                  <li className="ev-club__team" key={team.id}>
                    <div>
                      <strong>{team.name}</strong>
                      <p className="ev-quiet">
                        {team.divisionName}
                        {active
                          ? team.rosterSubmittedAt
                            ? ` · ${team.players.length} players`
                            : " · No roster yet"
                          : ""}
                      </p>
                    </div>
                    <Chip kind="status" tone={status.tone}>
                      {team.status === "held" && !entry.payment
                        ? "Place held"
                        : status.words}
                    </Chip>
                    {active && canRefund ? (
                      <Button
                        aria-label={`Withdraw ${team.name}`}
                        onClick={() => setLeaving({ entry, team })}
                        size="sm"
                        variant="ghost"
                      >
                        Withdraw
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </article>
        ))}
      </div>
      <Withdraw
        key={leaving?.team.id ?? "none"}
        leaving={leaving}
        onClose={() => setLeaving(undefined)}
        sessionId={sessionId}
      />
    </PageSection>
  );
}

/** Money goes back: a reason, then the strong question. */
function Withdraw({
  sessionId,
  leaving,
  onClose,
}: {
  readonly sessionId: string;
  readonly leaving: { readonly entry: Entry; readonly team: Team } | undefined;
  readonly onClose: () => void;
}) {
  const router = useRouter();
  const inline = useConfirm({ presentation: "inline" });
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const ask = async () => {
    if (!leaving) return;
    setTried(true);
    if (reason.trim().length < 3) return;
    const { entry, team } = leaving;
    const amountMinor = team.amountMinor ?? 0;
    const paid = amountMinor > 0 && entry.payment === "paid";
    const outcome = await inline.run({
      tier: "strong",
      title: `Withdraw ${team.name}?`,
      description: paid
        ? `Their place opens up and what ${entry.clubName} paid for this team goes back to the card.`
        : "Their place opens up. Nothing was paid for it.",
      ...(paid ? { amount: formatMoney(amountMinor, entry.currency) } : {}),
      recipients: entry.submittedBy.displayName,
      scope: `${team.name}, ${team.divisionName}`,
      consequence: "This cannot be undone.",
      destructive: true,
      verb: paid ? "Withdraw and refund" : "Withdraw this team",
      cancelLabel: "Keep the team",
      agentConfirm: `Withdraws ${entry.clubName} ${team.name} and refunds its entry fee`,
      perform: async ({ idempotencyKey }) =>
        unwrap(
          await withdrawClubTeamAction({
            sessionId,
            entryTeamId: team.id,
            reason,
            idempotencyKey,
          }),
        ),
      success: `${team.name} is withdrawn`,
      errorMessage: "The team wasn't withdrawn. Nothing was refunded.",
      report: (error) =>
        report(error, { event: "hq.events.club_withdraw_failed" }),
    });
    if (outcome.status === "done") {
      onClose();
      router.refresh();
    }
  };
  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open={Boolean(leaving)}
    >
      {leaving ? (
        <DialogContent
          description={`${leaving.entry.clubName}, ${leaving.team.divisionName}`}
          title={`Withdraw ${leaving.team.name}`}
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field
                error={
                  tried && reason.trim().length < 3
                    ? "Say why, for the record."
                    : undefined
                }
                label="Reason"
              >
                <Textarea
                  maxLength={300}
                  onChange={(event) => setReason(event.currentTarget.value)}
                  required
                  rows={3}
                  value={reason}
                />
              </Field>
              <DialogActions>
                <DialogClose>Cancel</DialogClose>
                <Button onClick={() => void ask()} variant="primary">
                  Continue
                </Button>
              </DialogActions>
            </div>
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
