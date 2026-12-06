"use client";

import { formatMoney } from "@duna/core";
import {
  Button,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  ErrorState,
  Field,
  Input,
  MoneyInput,
  Notice,
  PlaceMedal,
  Skeleton,
  StatusChip,
  useConfirm,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useState } from "react";
import {
  editPrizeSplitAction,
  markPrizeAwardAction,
  prizesAction,
} from "@/app/(next)/(hq)/events/live-event-actions";
import { unwrap } from "../money/money-action-result";
import { failed } from "./event-actions";
import {
  awardView,
  CLUB_PAYS_WORDS,
  placeWords,
  splitProblem,
  type PrizeAward,
  type Prizes,
} from "./live-words";
import { PrizePoolTotal, PrizeTable } from "./studio-live-parts";

export type PrizesLoad =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly data: Prizes }
  | { readonly state: "denied" }
  | {
      readonly state: "failed";
      readonly message: string;
      readonly reference?: string;
    };

/** Final placings per division, as the last confirmation stored them. */
export function FinalPlacings({
  divisions,
}: {
  readonly divisions: readonly {
    readonly id: string;
    readonly name: string;
    readonly placings: readonly {
      readonly place: number;
      readonly tied: boolean;
      readonly team: string;
    }[];
  }[];
}) {
  if (divisions.length === 0)
    return (
      <p className="ev-quiet">
        Final placings show here once the results are confirmed.
      </p>
    );
  return (
    <div className="ev-outcome__divisions">
      {divisions.map((division) => (
        <section
          aria-label={`${division.name}: final placings`}
          key={division.id}
        >
          <h3 className="ev-desk__h">
            <span>{division.name}</span>
          </h3>
          {division.placings.length === 0 ? (
            <p className="ev-quiet">No team has a final place here.</p>
          ) : (
            <ol className="ev-finish__placings ev-finish__placings--final">
              {division.placings.map((placing, index) => (
                <li key={`${placing.team}:${index}`}>
                  {/* Confirmed places only: a small medal for 1st to 3rd. */}
                  <span className="ev-finish__place">
                    {placing.place <= 3 ? (
                      <PlaceMedal final place={placing.place} size="sm" />
                    ) : null}
                    <span className="ev-num">
                      {placeWords(placing.place, placing.tied)}
                    </span>
                  </span>
                  <span>{placing.team}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
}

/**
 * Prize money on an open event: the published prize table of each prize
 * division and the event's total pool (everyone who can open the event
 * sees these: the club chose to publish them), and for people who see the
 * club's money the fee totals behind a percentage pool and, after
 * confirmation, the awards: who is owed what, the split within a team,
 * mark paid, mark owed again. Duna moves no prize money.
 *
 * What a role may see is the server's answer: `fees` and `awards` are
 * simply absent for a role without `payments:read`.
 */
export function EventPrizes({
  eventId,
  timeZone,
  canChange,
  initial,
}: {
  readonly eventId: string;
  readonly timeZone: string;
  /** May mark an award paid and edit a split (`payments:write`). */
  readonly canChange: boolean;
  /** A fixture (the component gallery): nothing is read or saved. */
  readonly initial?: PrizesLoad;
}) {
  const [load, setLoad] = useState<PrizesLoad>(initial ?? { state: "loading" });
  const [updating, setUpdating] = useState(false);
  const [said, setSaid] = useState<string>();
  const [paying, setPaying] = useState<PrizeAward | null>(null);
  const [splitting, setSplitting] = useState<PrizeAward | null>(null);
  const confirm = useConfirm();
  const fixture = Boolean(initial);

  const read = useCallback(async () => {
    if (fixture) return;
    setUpdating(true);
    try {
      const answer = await prizesAction({ sessionId: eventId });
      setLoad(
        answer.ok
          ? { state: "ready", data: answer.data }
          : answer.code === "denied"
            ? { state: "denied" }
            : {
                state: "failed",
                message: answer.message,
                ...(answer.reference ? { reference: answer.reference } : {}),
              },
      );
    } catch {
      setLoad({
        state: "failed",
        message: "We couldn't reach Duna. Check your connection and try again.",
      });
    } finally {
      setUpdating(false);
    }
  }, [eventId, fixture]);
  useEffect(() => {
    void read();
  }, [read]);

  const changed = async (words: string) => {
    setSaid(words);
    await read();
  };

  if (load.state === "denied") return null;
  if (load.state === "loading")
    return (
      <section aria-busy aria-label="Prize money" className="ev-outcome__card">
        <Skeleton label="Loading prize money" lines={4} />
      </section>
    );
  if (load.state === "failed")
    return (
      <section aria-label="Prize money" className="ev-outcome__card">
        <ErrorState
          action={<Button onClick={() => void read()}>Try again</Button>}
          message={load.message}
          reference={load.reference}
          title="Prize money didn't load"
        />
      </section>
    );

  const prizes = load.data;
  const prizeDivisions = prizes.divisions.filter(
    (division) => division.mode !== "none",
  );
  if (prizeDivisions.length === 0) return null;
  const awards = prizes.awards;
  const standing = (awards ?? []).filter((award) => award.status !== "void");
  const voided = (awards ?? []).filter((award) => award.status === "void");

  const markOwed = (award: PrizeAward) =>
    void confirm
      .run({
        tier: "confirm",
        title: `Mark ${award.team.name}'s award as owed again?`,
        description: `${formatMoney(award.amountMinor, award.currency)} for ${placeWords(award.place, false)} place. The record of how it was paid is removed.`,
        affected:
          "Only this record changes. No money moves and nobody is told.",
        verb: "Mark as owed",
        cancelLabel: "Keep it paid",
        agentConfirm: `Marks the prize award of ${award.team.name} as owed`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await markPrizeAwardAction({
              sessionId: eventId,
              awardId: award.id,
              paid: false,
              how: "",
              idempotencyKey,
            }),
          ),
        success: "Marked as owed",
        report: failed("hq.events.prize_mark_owed_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done")
          void changed(`${award.team.name}'s award is owed again.`);
      });

  return (
    <section
      aria-busy={updating || undefined}
      aria-label="Prize money"
      className="ev-outcome__card"
    >
      <header className="ev-outcome__head">
        <h2>Prize money</h2>
        {updating ? <span className="ev-quiet">Updating</span> : null}
      </header>
      <p className="ev-quiet">{CLUB_PAYS_WORDS}</p>
      {said ? (
        <p className="ev-desk__said" role="status">
          {said}
        </p>
      ) : null}
      <PrizePoolTotal prizes={prizes} />
      <div className="ev-outcome__divisions">
        {prizeDivisions.map((division) => (
          <div key={division.divisionId}>
            <PrizeTable division={division} />
            {division.fees ? (
              <p className="ev-quiet" data-prize-fees>
                Entry fees behind this pool: {division.fees.entries}{" "}
                {division.fees.entries === 1 ? "entry" : "entries"},{" "}
                <span className="ev-num">
                  {formatMoney(division.fees.collectedMinor, division.currency)}
                </span>{" "}
                collected,{" "}
                <span className="ev-num">
                  {formatMoney(division.fees.refundedMinor, division.currency)}
                </span>{" "}
                refunded,{" "}
                <span className="ev-num">
                  {formatMoney(division.fees.basisMinor, division.currency)}
                </span>{" "}
                counted (before Duna&apos;s service fee and tax).
              </p>
            ) : null}
          </div>
        ))}
      </div>

      {awards === undefined ? (
        <p className="ev-quiet">
          What each team is owed is shown to the people who see the club&apos;s
          money.
        </p>
      ) : (
        <section aria-label="Prize awards" className="ev-awards">
          <h3 className="ev-desk__h">
            <span>Prize awards</span>
            <span className="ev-num">{standing.length}</span>
          </h3>
          {!prizes.resultsConfirmed ? (
            <p className="ev-quiet">
              Awards are recorded when the results are confirmed: one for each
              team that finishes in a paid place.
            </p>
          ) : standing.length === 0 ? (
            <p className="ev-quiet">
              No team finished in a paid place, so nothing is owed.
            </p>
          ) : (
            <ul className="ev-awards__list">
              {standing.map((award) => {
                const view = awardView(award, timeZone);
                const division = prizes.divisions.find(
                  (entry) => entry.divisionId === award.divisionId,
                );
                return (
                  <li className="ev-awards__item" key={award.id}>
                    <div className="ev-awards__main">
                      <span className="ev-desk__who">
                        <strong>{view.team}</strong>
                        <span className="ev-quiet">
                          {view.place} place
                          {division ? `, ${division.name}` : ""}
                        </span>
                      </span>
                      <span className="ev-awards__amount ev-num">
                        {view.amount}
                      </span>
                      <StatusChip
                        size="sm"
                        tone={
                          view.status.tone === "neutral"
                            ? undefined
                            : view.status.tone
                        }
                      >
                        {view.status.label}
                      </StatusChip>
                    </div>
                    <ul
                      aria-label={`Split, ${view.team}`}
                      className="ev-awards__split"
                    >
                      {view.split.map((share) => (
                        <li key={share.personId}>
                          <span>{share.name}</span>
                          <span className="ev-num">{share.amount}</span>
                        </li>
                      ))}
                    </ul>
                    {view.paid ? (
                      <p className="ev-quiet">Paid: {view.paid}.</p>
                    ) : null}
                    {view.note ? <p className="ev-quiet">{view.note}</p> : null}
                    {canChange ? (
                      <div className="ev-desk__row">
                        {award.status === "owed" ? (
                          <>
                            <Button
                              aria-label={`Mark ${view.team} paid`}
                              onClick={() => setPaying(award)}
                              size="sm"
                              variant="secondary"
                            >
                              Mark paid
                            </Button>
                            <Button
                              aria-label={`Edit the split, ${view.team}`}
                              onClick={() => setSplitting(award)}
                              size="sm"
                              variant="ghost"
                            >
                              Edit split
                            </Button>
                          </>
                        ) : (
                          <Button
                            aria-label={`Mark ${view.team} as owed again`}
                            onClick={() => markOwed(award)}
                            size="sm"
                            variant="ghost"
                          >
                            Mark as owed again
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {voided.length > 0 ? (
            <details className="ev-awards__void">
              <summary>
                {voided.length} earlier{" "}
                {voided.length === 1
                  ? "award no longer stands"
                  : "awards no longer stand"}
              </summary>
              <p className="ev-quiet">
                The results were confirmed again after a correction. An award is
                voided by that confirmation, never by hand.
              </p>
              <ul className="ev-awards__split">
                {voided.map((award) => (
                  <li key={award.id}>
                    <span>
                      {award.team.name}, {placeWords(award.place, false)}
                      {award.paidBeforeCorrection
                        ? " (was marked paid: settle it with the team)"
                        : ""}
                    </span>
                    <span className="ev-num">
                      {formatMoney(award.amountMinor, award.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {!canChange && standing.length > 0 ? (
            <p className="ev-quiet">
              Your role reads the awards. The club&apos;s owner or a director
              marks one paid or edits a split.
            </p>
          ) : null}
        </section>
      )}

      <MarkPaid
        award={paying}
        eventId={eventId}
        onClose={() => setPaying(null)}
        onDone={changed}
      />
      <EditSplit
        award={splitting}
        eventId={eventId}
        onClose={() => setSplitting(null)}
        onDone={changed}
      />
      {confirm.dialog}
    </section>
  );
}

/** Mark an award paid: how, in the person's own words. A record; no money moves. */
function MarkPaid({
  award,
  eventId,
  onClose,
  onDone,
}: {
  readonly award: PrizeAward | null;
  readonly eventId: string;
  readonly onClose: () => void;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const inline = useConfirm({ presentation: "inline" });
  const [how, setHow] = useState("");
  const id = award?.id;
  useEffect(() => setHow(""), [id]);
  const amount = award ? formatMoney(award.amountMinor, award.currency) : "";
  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={award !== null}
    >
      {award ? (
        <DialogContent
          description={`${award.team.name}, ${placeWords(award.place, false)} place: ${amount}. This records that the club paid it. Duna moves no money.`}
          title="Mark paid"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field
                hint='In your own words, for example "Cash at the event" or "Bank transfer on Monday".'
                label="How it was paid"
              >
                <Input
                  maxLength={280}
                  onChange={(event) => setHow(event.currentTarget.value)}
                  value={how}
                />
              </Field>
            </div>
            <DialogActions>
              <DialogClose>Not yet</DialogClose>
              <Button
                disabled={how.trim().length < 1}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Record ${amount} to ${award.team.name} as paid?`,
                      description: `How: "${how.trim()}". Your name and the time are kept with it.`,
                      affected:
                        "Only this record changes. No money moves, nobody is charged and nobody is told: the club pays winners itself.",
                      verb: "Mark paid",
                      cancelLabel: "Go back",
                      agentConfirm: `Marks the prize award of ${award.team.name} as paid`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await markPrizeAwardAction({
                            sessionId: eventId,
                            awardId: award.id,
                            paid: true,
                            how,
                            idempotencyKey,
                          }),
                        ),
                      success: "Marked paid",
                      report: failed("hq.events.prize_mark_paid_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        onClose();
                        void onDone(
                          `${award.team.name}'s award is marked paid. No money moved.`,
                        );
                      }
                    })
                }
                variant="primary"
              >
                Review
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/** Edit how an award is split between the team's own players. */
function EditSplit({
  award,
  eventId,
  onClose,
  onDone,
}: {
  readonly award: PrizeAward | null;
  readonly eventId: string;
  readonly onClose: () => void;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const inline = useConfirm({ presentation: "inline" });
  const [parts, setParts] = useState<readonly (number | null)[]>([]);
  const id = award?.id;
  useEffect(() => {
    setParts(award ? award.split.map((share) => share.amountMinor) : []);
    // A different award opened: start from its split as it stands.
  }, [id]);
  const problem = award ? splitProblem(award, parts) : undefined;
  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={award !== null}
    >
      {award ? (
        <DialogContent
          description={`${award.team.name}: ${formatMoney(award.amountMinor, award.currency)} between its players. The amounts must add up to the award.`}
          title="Edit split"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              {award.split.map((share, index) => (
                <Field key={share.personId} label={share.name}>
                  <MoneyInput
                    currency={award.currency}
                    onValueChange={(minor) =>
                      setParts(
                        parts.map((part, at) => (at === index ? minor : part)),
                      )
                    }
                    value={parts[index] ?? null}
                  />
                </Field>
              ))}
              {problem ? (
                <Notice role="alert" tone="attention">
                  {problem}
                </Notice>
              ) : null}
            </div>
            <DialogActions>
              <DialogClose>Cancel</DialogClose>
              <Button
                disabled={Boolean(problem)}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Change the split for ${award.team.name}?`,
                      description: award.split
                        .map(
                          (share, index) =>
                            `${share.name} ${formatMoney(parts[index] ?? 0, award.currency)}`,
                        )
                        .join(", "),
                      affected:
                        "Only the record of who is owed what changes. No money moves and nobody is told.",
                      verb: "Save split",
                      cancelLabel: "Go back",
                      agentConfirm: `Changes the prize split of ${award.team.name}`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await editPrizeSplitAction({
                            sessionId: eventId,
                            awardId: award.id,
                            split: award.split.map((share, index) => ({
                              personId: share.personId,
                              amountMinor: parts[index] ?? 0,
                            })),
                            idempotencyKey,
                          }),
                        ),
                      success: "Split saved",
                      report: failed("hq.events.prize_split_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        onClose();
                        void onDone(
                          `The split for ${award.team.name} is saved.`,
                        );
                      }
                    })
                }
                variant="primary"
              >
                Review
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
