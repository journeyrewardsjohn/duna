"use client";

import {
  Button,
  Checkbox,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  ErrorState,
  Field,
  Notice,
  Skeleton,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  confirmPreviewAction,
  confirmResultsAction,
  finishEventAction,
  finishPreviewAction,
  reopenResultsAction,
  unpublishEventAction,
} from "@/app/(next)/(hq)/events/live-event-actions";
import { MoneyActionError, unwrap } from "../money/money-action-result";
import { failed } from "./event-actions";
import {
  finishSections,
  placeWords,
  placingNotice,
  type ConfirmPreview,
  type FinishPreview,
} from "./live-words";

type Variant = "primary" | "secondary" | "ghost";

interface Facts {
  readonly id: string;
  readonly title: string;
}

/**
 * Opens a dialog from somewhere else (the event's More menu, a row of the
 * Events list): the dialog then draws no button of its own.
 */
export interface DialogControl {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

function useOpen(control: DialogControl | undefined) {
  const own = useState(false);
  return control ? ([control.open, control.onOpenChange] as const) : own;
}

type Load<T> =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly data: T }
  | {
      readonly state: "failed";
      readonly message: string;
      readonly reference?: string;
    };

/** Reads a preview when its dialog opens, and again when asked. */
export function usePreview<T>(
  open: boolean,
  read: () => Promise<
    | { readonly ok: true; readonly data: T }
    | {
        readonly ok: false;
        readonly message: string;
        readonly reference?: string;
      }
  >,
): readonly [Load<T>, () => Promise<void>] {
  const [load, setLoad] = useState<Load<T>>({ state: "loading" });
  const reload = useCallback(async () => {
    setLoad({ state: "loading" });
    try {
      const answer = await read();
      setLoad(
        answer.ok
          ? { state: "ready", data: answer.data }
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
    }
    // `read` closes over the event's id only.
  }, []);
  useEffect(() => {
    if (open) void reload();
  }, [open, reload]);
  return [load, reload];
}

/** A save refused because the event moved: read the preview again. */
export const moved = (message: string) =>
  /changed since you reviewed/.test(message);

function Blockers({
  sections,
}: {
  readonly sections: ReturnType<typeof finishSections>;
}) {
  return (
    <>
      {sections.map((section) => (
        <Notice
          key={section.id}
          title={section.title}
          tone={section.blocks === "decision" ? "info" : "attention"}
        >
          <p className="ev-finish__effect">{section.effect}</p>
          <ul className="ev-desk__lines">
            {section.lines.slice(0, 8).map((line) => (
              <li key={line}>{line}</li>
            ))}
            {section.lines.length > 8 ? (
              <li>and {section.lines.length - 8} more</li>
            ) : null}
          </ul>
        </Notice>
      ))}
    </>
  );
}

export function PreviewBody<T>({
  load,
  reload,
  label,
  children,
}: {
  readonly load: Load<T>;
  readonly reload: () => Promise<void>;
  readonly label: string;
  readonly children: (data: T) => ReactNode;
}) {
  if (load.state === "loading")
    return (
      <div aria-busy>
        <Skeleton label={label} lines={4} />
      </div>
    );
  if (load.state === "failed")
    return (
      <ErrorState
        action={<Button onClick={() => void reload()}>Try again</Button>}
        message={load.message}
        reference={load.reference}
        title="This didn't load"
      />
    );
  return <>{children(load.data)}</>;
}

/**
 * Finish event: what blocks it (a match in play), what needs a decision (a
 * match never played, left unplayed on purpose), and what blocks confirming
 * afterwards. Scoring claims and court calls stop; results stay open.
 */
export function FinishEvent({
  facts,
  variant = "secondary",
  control,
}: {
  readonly facts: Facts;
  readonly variant?: Variant;
  readonly control?: DialogControl;
}) {
  const router = useRouter();
  const [open, setOpen] = useOpen(control);
  const [leave, setLeave] = useState(false);
  const [note, setNote] = useState<string>();
  const inline = useConfirm({ presentation: "inline" });
  const [load, reload] = usePreview<FinishPreview>(open, () =>
    finishPreviewAction({ sessionId: facts.id }),
  );
  useEffect(() => {
    if (open) {
      setLeave(false);
      setNote(undefined);
    }
  }, [open]);
  return (
    <>
      {control ? null : (
        <Button onClick={() => setOpen(true)} variant={variant}>
          Finish event
        </Button>
      )}
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Marks the day as over. Scoring claims and court calls stop; results can still be recorded and corrected until you confirm them."
          title="Finish event"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form ev-finish">
              {note ? (
                <Notice role="status" tone="info">
                  {note}
                </Notice>
              ) : null}
              <PreviewBody
                label="Checking what is left"
                load={load}
                reload={reload}
              >
                {(preview) => {
                  const sections = finishSections(preview);
                  const undecided = preview.undecided.length;
                  return (
                    <>
                      {sections.length === 0 ? (
                        <p>
                          Every match is decided and nothing waits for a
                          decision. The event can be finished.
                        </p>
                      ) : (
                        <Blockers sections={sections} />
                      )}
                      {undecided > 0 && preview.inPlay.length === 0 ? (
                        <Checkbox
                          checked={leave}
                          description="Their teams get no final place."
                          label={`Leave ${undecided === 1 ? "this match" : `these ${undecided} matches`} unplayed`}
                          onCheckedChange={(checked) =>
                            setLeave(Boolean(checked))
                          }
                        />
                      ) : null}
                    </>
                  );
                }}
              </PreviewBody>
            </div>
            <DialogActions>
              <DialogClose>Not yet</DialogClose>
              {load.state === "ready" ? (
                <Button
                  disabled={
                    load.data.inPlay.length > 0 ||
                    (load.data.undecided.length > 0 && !leave)
                  }
                  onClick={() => {
                    const preview = load.data;
                    void inline
                      .run({
                        tier: "confirm",
                        title: `Finish ${facts.title}?`,
                        description: `No new scorekeeper can claim a match and no team can be called to court.${preview.undecided.length ? ` ${preview.undecided.length} ${preview.undecided.length === 1 ? "match is" : "matches are"} left unplayed.` : ""} Results stay open: record a late score or correct one until you confirm them.`,
                        affected:
                          'Anyone still keeping score sees "This event is finished, so scoring is closed." Nobody is sent a message. Players see "Finished" on the event.',
                        verb: "Finish event",
                        cancelLabel: "Go back",
                        agentConfirm: `Marks ${facts.title} finished`,
                        perform: async ({ idempotencyKey }) => {
                          const saved = await finishEventAction({
                            sessionId: facts.id,
                            previewHash: preview.previewHash,
                            leaveUndecided: leave,
                            idempotencyKey,
                          });
                          if (!saved.ok && moved(saved.message)) {
                            setNote(
                              "The event changed while you were reading this. This is what is left now.",
                            );
                            void reload();
                            throw new MoneyActionError(
                              "The event changed since you reviewed it, so nothing was changed. Review it again.",
                              saved.code,
                              saved.reference,
                            );
                          }
                          return unwrap(saved);
                        },
                        success: `${facts.title} is finished`,
                        report: failed("hq.events.finish_failed"),
                      })
                      .then((outcome) => {
                        if (outcome.status === "done") {
                          setOpen(false);
                          router.refresh();
                        }
                      });
                  }}
                  variant="primary"
                >
                  Review and finish
                </Button>
              ) : null}
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Confirm results: the final placings per division exactly as the server
 * would store them, what each entrant is told, and what still blocks it.
 */
export function ConfirmResults({
  facts,
  variant = "primary",
  control,
}: {
  readonly facts: Facts;
  readonly variant?: Variant;
  readonly control?: DialogControl;
}) {
  const router = useRouter();
  const [open, setOpen] = useOpen(control);
  const [note, setNote] = useState<string>();
  const [done, setDone] = useState<string>();
  const inline = useConfirm({ presentation: "inline" });
  const [load, reload] = usePreview<ConfirmPreview>(open, () =>
    confirmPreviewAction({ sessionId: facts.id }),
  );
  useEffect(() => {
    if (open) setNote(undefined);
  }, [open]);
  return (
    <>
      {control ? null : (
        <Button onClick={() => setOpen(true)} variant={variant}>
          Confirm results
        </Button>
      )}
      {done && !control ? (
        <p className="ev-finish__done" role="status">
          {done}
        </p>
      ) : null}
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Locks every result and stores the final placings. Each entrant with a place hears once."
          title="Confirm results"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form ev-finish">
              {note ? (
                <Notice role="status" tone="info">
                  {note}
                </Notice>
              ) : null}
              <PreviewBody
                label="Working out the final placings"
                load={load}
                reload={reload}
              >
                {(preview) => <ConfirmPreviewBody preview={preview} />}
              </PreviewBody>
            </div>
            <DialogActions>
              <DialogClose>Not yet</DialogClose>
              {load.state === "ready" ? (
                <Button
                  disabled={!load.data.canConfirm}
                  onClick={() => {
                    const preview = load.data;
                    const teams = preview.divisions.reduce(
                      (sum, division) => sum + division.placings.length,
                      0,
                    );
                    void inline
                      .run({
                        tier: "confirm",
                        title: `Confirm the results of ${facts.title}?`,
                        description: `Final placings for ${teams} ${teams === 1 ? "team" : "teams"} in ${preview.divisions.length} ${preview.divisions.length === 1 ? "division" : "divisions"} are stored and every result is locked. For a division with prize money, what each team is owed is recorded; no money moves.`,
                        affected:
                          'Every player with a final place gets one notice ("Results are confirmed. You finished ..."). A junior is reached through a verified guardian; a team with no final place is not told. Only the club\'s owner can reopen confirmed results.',
                        verb: "Confirm results",
                        cancelLabel: "Go back",
                        agentConfirm: `Confirms the results of ${facts.title}`,
                        perform: async ({ idempotencyKey }) => {
                          const saved = await confirmResultsAction({
                            sessionId: facts.id,
                            previewHash: preview.previewHash,
                            idempotencyKey,
                          });
                          if (!saved.ok && moved(saved.message)) {
                            setNote(
                              "The results changed while you were reading this. These are the placings now.",
                            );
                            void reload();
                            throw new MoneyActionError(
                              "The results changed since you reviewed them, so nothing was changed. Review them again.",
                              saved.code,
                              saved.reference,
                            );
                          }
                          return unwrap(saved);
                        },
                        success: "Results confirmed",
                        report: failed("hq.events.confirm_results_failed"),
                      })
                      .then((outcome) => {
                        if (outcome.status !== "done") return;
                        const result = outcome.result;
                        setDone(
                          [
                            `${result.teamsPlaced} ${result.teamsPlaced === 1 ? "team" : "teams"} placed.`,
                            result.prizeAwards
                              ? `${result.prizeAwards} prize ${result.prizeAwards === 1 ? "award" : "awards"} recorded as owed.`
                              : "",
                            result.prizeAwardsToReview
                              ? `${result.prizeAwardsToReview} ${result.prizeAwardsToReview === 1 ? "award was" : "awards were"} already marked paid and changed: settle ${result.prizeAwardsToReview === 1 ? "it" : "them"} with the team.`
                              : "",
                            `${result.notices.sent} ${result.notices.sent === 1 ? "notice" : "notices"} sent.`,
                            result.notices.notConfigured
                              ? `${result.notices.notConfigured} recorded only: phone notifications aren't available for your club yet.`
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" "),
                        );
                        setOpen(false);
                        router.refresh();
                      });
                  }}
                  variant="primary"
                >
                  Review and confirm
                </Button>
              ) : null}
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ConfirmPreviewBody({ preview }: { readonly preview: ConfirmPreview }) {
  const blockers = finishSections({
    inPlay: [],
    undecided: [],
    needsDecision: preview.needsDecision,
    flagged: preview.flagged,
  });
  const first = preview.divisions
    .flatMap((division) =>
      division.placings.slice(0, 1).map((placing) => ({ division, placing })),
    )
    .at(0);
  return (
    <>
      {preview.phase === "live" || preview.phase === "upcoming" ? (
        <Notice role="alert" tone="attention">
          Mark the event finished before confirming its results.
        </Notice>
      ) : null}
      <Blockers sections={blockers} />
      {preview.divisions.length === 0 ? (
        <p className="ev-quiet">No division has a final place to store yet.</p>
      ) : (
        preview.divisions.map((division) => (
          <section
            aria-label={`${division.name}: final placings`}
            className="ev-finish__division"
            key={division.id}
          >
            <h3 className="ev-desk__h">
              <span>{division.name}</span>
              <span>
                {division.placings.length}{" "}
                {division.placings.length === 1 ? "team" : "teams"} placed
              </span>
            </h3>
            {division.placings.length === 0 ? (
              <p className="ev-quiet">No team has a final place here.</p>
            ) : (
              <ol className="ev-finish__placings">
                {division.placings.map((placing) => (
                  <li key={placing.team.id}>
                    <span className="ev-num">
                      {placeWords(placing.place, placing.tied)}
                    </span>
                    <span>{placing.team.name}</span>
                  </li>
                ))}
              </ol>
            )}
            {division.unplaced > 0 ? (
              <p className="ev-quiet">
                {division.unplaced}{" "}
                {division.unplaced === 1 ? "team has" : "teams have"} no final
                place, because a match of theirs was never played. They are not
                told a place.
              </p>
            ) : null}
          </section>
        ))
      )}
      {first ? (
        <p className="ev-quiet">
          What an entrant is told, for example {first.placing.team.name}:{" "}
          &ldquo;
          {placingNotice(
            first.placing.place,
            first.placing.tied,
            first.division.name,
          )}
          &rdquo; One notice per player, per division; a junior&apos;s goes to
          their verified guardian.
        </p>
      ) : null}
    </>
  );
}

/** Reopen confirmed results: the owner, with a reason. */
export function ReopenResults({
  facts,
  control,
}: {
  readonly facts: Facts;
  readonly control?: DialogControl;
}) {
  const router = useRouter();
  const [open, setOpen] = useOpen(control);
  const [reason, setReason] = useState("");
  const [resume, setResume] = useState(false);
  const inline = useConfirm({ presentation: "inline" });
  return (
    <>
      {control ? null : (
        <Button onClick={() => setOpen(true)} variant="ghost">
          Reopen results
        </Button>
      )}
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Unlocks the results so a match can be corrected. The stored placings stay as history; confirming again stores new ones."
          title="Reopen results"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field
                hint="Kept in the audit log. 3 to 280 characters."
                label="Why"
              >
                <Textarea
                  maxLength={280}
                  onChange={(event) => setReason(event.target.value)}
                  rows={2}
                  value={reason}
                />
              </Field>
              <Checkbox
                checked={resume}
                description="Scoring and court calls work again, so a replayed match can be played. Finish the event again afterwards."
                label="Also go back to live"
                onCheckedChange={(checked) => setResume(Boolean(checked))}
              />
            </div>
            <DialogActions>
              <DialogClose>Keep them confirmed</DialogClose>
              <Button
                disabled={reason.trim().length < 3}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Reopen the results of ${facts.title}?`,
                      description: resume
                        ? "Results unlock and the event goes back to live: matches can be scored and teams called to court."
                        : "Results unlock for correction. The event stays finished.",
                      affected:
                        "Nobody is sent a message now. The public page stops showing final placings until you confirm again; then every entrant hears their place once more, and prize awards are worked out again (one already marked paid that changes is flagged for you to settle).",
                      verb: "Reopen results",
                      cancelLabel: "Go back",
                      agentConfirm: `Reopens the results of ${facts.title}`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await reopenResultsAction({
                            sessionId: facts.id,
                            reason,
                            resumePlay: resume,
                            idempotencyKey,
                          }),
                        ),
                      success: "Results are open again",
                      report: failed("hq.events.reopen_results_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        setOpen(false);
                        router.refresh();
                      }
                    })
                }
                variant="primary"
              >
                Review and reopen
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Unpublish: a published event nobody has entered goes back to a draft. */
export function UnpublishEvent({
  facts,
  control,
}: {
  readonly facts: Facts;
  readonly control?: DialogControl;
}) {
  const router = useRouter();
  const [open, setOpen] = useOpen(control);
  const [reason, setReason] = useState("");
  const inline = useConfirm({ presentation: "inline" });
  return (
    <>
      {control ? null : (
        <Button onClick={() => setOpen(true)} variant="ghost">
          Unpublish
        </Button>
      )}
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Takes the public page down and makes the event a private draft again. Possible only while nobody has entered."
          title="Unpublish"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field
                hint="Kept with the event's history. 3 to 280 characters."
                label="Why"
              >
                <Textarea
                  maxLength={280}
                  onChange={(event) => setReason(event.target.value)}
                  rows={2}
                  value={reason}
                />
              </Field>
            </div>
            <DialogActions>
              <DialogClose>Keep it published</DialogClose>
              <Button
                disabled={reason.trim().length < 3}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Unpublish ${facts.title}?`,
                      description:
                        "The public page and registration come down at once. Everything you set up stays, as a private draft you can publish again.",
                      affected:
                        "Nobody has entered, so nobody is refunded and nobody is sent a message. Anyone with the link sees that the page is not available.",
                      verb: "Unpublish",
                      cancelLabel: "Go back",
                      agentConfirm: `Unpublishes ${facts.title}`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await unpublishEventAction({
                            sessionId: facts.id,
                            reason,
                            idempotencyKey,
                          }),
                        ),
                      success: `${facts.title} is a draft again`,
                      report: failed("hq.events.unpublish_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        setOpen(false);
                        router.refresh();
                      }
                    })
                }
                variant="primary"
              >
                Review and unpublish
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}
