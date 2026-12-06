"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Input,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  closeRegistrationAction,
  publishEventAction,
  publishLiveAction,
  updateDetailsAction,
} from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { failed, Lines } from "./event-actions";
import {
  ConfirmResults,
  FinishEvent,
  ReopenResults,
  UnpublishEvent,
} from "./event-finish";
import { PublishSchedule, SchedulePublished } from "./event-publish";
import {
  goLiveNotifies,
  publishRestates,
  type PublishFacts,
  type StagesView,
} from "./stage-model";

export interface StageFacts {
  readonly id: string;
  readonly title: string;
  readonly publish: PublishFacts;
  readonly players: number;
  readonly entries: number;
  readonly divisions: number;
  readonly matches: number;
  /** For reopening registration: the event's own times and size. */
  readonly localStartsAt: string;
  readonly localEndsAt: string;
  readonly capacity: number;
  readonly timeZone: string;
}

/**
 * Where the event is from draft to finished, on every tab: the stages in
 * order, the stage it is in, the one next action, and whether that stage
 * can still be undone (and why not, when it cannot). Each action is a
 * person's confirmed step that says what becomes public and who is told.
 * On the day it gains Finish event; once finished, Confirm results, and for
 * the owner Reopen results; a published event nobody entered can be
 * unpublished (`event-finish.tsx`). A scheduled event can publish its
 * schedule before going live, and the header then says when it was
 * published (`event-publish.tsx`).
 */
export function EventStages({
  stages,
  facts,
  primary,
  compact = false,
}: {
  readonly stages: StagesView;
  readonly facts: StageFacts;
  /** The next action is the view's one dark button. */
  readonly primary: boolean;
  /** The rail alone (the event-day desk, where the day is the page). */
  readonly compact?: boolean;
}) {
  const current = stages.stages.find((stage) => stage.state === "current");
  const next = stages.stages.find((stage) => stage.state === "upcoming");
  // On a phone the rail scrolls: open it on the stage the event is in.
  const rail = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = rail.current;
    const now = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (list && now)
      list.scrollLeft = Math.max(0, now.offsetLeft - list.offsetLeft - 24);
  }, [stages.current]);
  return (
    <section
      aria-label="Event stage"
      className="ev-stage"
      data-compact={compact || undefined}
    >
      <ol className="ev-stage__rail" ref={rail}>
        {stages.stages.map((stage, index) => (
          <li
            aria-current={stage.state === "current" ? "step" : undefined}
            className="ev-stage__item"
            data-state={stage.state}
            key={stage.id}
          >
            <span aria-hidden className="ev-stage__mark">
              {stage.state === "done" ? (
                <Icon name="check" size="chip" />
              ) : (
                index + 1
              )}
            </span>
            {stage.label}
            <span className="ev-sr">
              {stage.state === "done"
                ? " (done)"
                : stage.state === "current"
                  ? " (now)"
                  : " (to come)"}
            </span>
          </li>
        ))}
      </ol>
      {compact ? (
        <>
          <p className="ev-sr">
            {stages.summary} {current?.detail}
          </p>
          {stages.more.includes("finish") ? (
            <div className="ev-stage__acts">
              <FinishEvent facts={facts} variant="ghost" />
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="ev-stage__now">
            <p className="ev-stage__words">
              <strong>{stages.summary}</strong>
              <span className="ev-quiet">
                {current?.detail}
                {next && stages.action.kind !== "none"
                  ? ` Next: ${next.label.toLowerCase()}.`
                  : ""}
                {stages.action.kind === "none" && stages.action.why
                  ? ` ${stages.action.why}`
                  : ""}
              </span>
              {stages.schedulePublishedAt ? (
                <SchedulePublished
                  at={stages.schedulePublishedAt}
                  timeZone={facts.timeZone}
                />
              ) : null}
            </p>
            <div className="ev-stage__acts">
              {stages.undo.possible &&
              stages.undo.action === "reopen-registration" ? (
                <ReopenRegistration facts={facts} />
              ) : null}
              {stages.more.includes("unpublish") ? (
                <UnpublishEvent facts={facts} />
              ) : null}
              {stages.more.includes("reopen") ? (
                <ReopenResults facts={facts} />
              ) : null}
              {stages.more.includes("finish") ? (
                <FinishEvent facts={facts} />
              ) : null}
              {stages.more.includes("publish-schedule") ? (
                <PublishSchedule facts={facts} />
              ) : null}
              <StageActionButton
                facts={facts}
                primary={primary}
                stages={stages}
              />
            </div>
          </div>
          <p className="ev-stage__undo">
            <strong>
              {stages.undo.possible ? "Can be undone. " : "Can't be undone. "}
            </strong>
            {stages.undo.words}
          </p>
        </>
      )}
    </section>
  );
}

function StageActionButton({
  stages,
  facts,
  primary,
}: {
  readonly stages: StagesView;
  readonly facts: StageFacts;
  readonly primary: boolean;
}) {
  const router = useRouter();
  const action = stages.action;
  const variant = primary ? "primary" : "secondary";
  const go = (href: string, label: string) => (
    <Button
      href={href}
      onClick={(event) => {
        event.preventDefault();
        router.push(href);
      }}
      variant={variant}
    >
      {label}
    </Button>
  );
  switch (action.kind) {
    case "none":
      return null;
    case "publish":
      return <Publish facts={facts} variant={variant} />;
    case "close-registration":
      return (
        <CloseRegistration
          eventId={facts.id}
          teams={facts.entries}
          title={facts.title}
          variant={variant}
        />
      );
    case "division":
      return go(
        `/events/${facts.id}/divisions/${action.divisionId}`,
        action.label,
      );
    case "schedule":
      return go(`/events/${facts.id}/schedule`, action.label);
    case "go-live":
      return <GoLive facts={facts} variant={variant} />;
    case "desk":
      return go(`/events/${facts.id}/desk`, "Open the event-day desk");
    case "confirm-results":
      return <ConfirmResults facts={facts} variant={variant} />;
  }
}

type Variant = "primary" | "secondary";

function Publish({
  facts,
  variant,
}: {
  readonly facts: StageFacts;
  readonly variant: Variant;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const lines = publishRestates(facts.publish);
  return (
    <>
      <Button
        onClick={() =>
          void confirm
            .run({
              tier: "confirm",
              title: `Publish ${facts.title}?`,
              description: (
                <>
                  This becomes public:
                  <Lines items={lines} />
                </>
              ),
              affected:
                "Anyone can find the page and enter. Nobody is sent a message. While nobody has entered you can unpublish it; once someone has, publishing can't be undone: to take the event down, cancel it and entrants are refunded.",
              verb: "Publish event",
              cancelLabel: "Not yet",
              agentConfirm: `Publishes ${facts.title} and opens registration`,
              perform: async ({ idempotencyKey }) =>
                unwrap(
                  await publishEventAction({
                    sessionId: facts.id,
                    idempotencyKey,
                  }),
                ),
              success: `${facts.title} is published`,
              report: failed("hq.events.publish_failed"),
            })
            .then((outcome) => {
              if (outcome.status === "done") router.refresh();
            })
        }
        variant={variant}
      >
        Publish
      </Button>
      {confirm.dialog}
    </>
  );
}

/** Close registration: a note for the record, then a confirmation. */
export function CloseRegistration({
  eventId,
  title,
  teams,
  variant = "secondary",
}: {
  readonly eventId: string;
  readonly title: string;
  readonly teams: number;
  readonly variant?: Variant;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(
    "Director closed registration to begin final seeding.",
  );
  const inline = useConfirm({ presentation: "inline" });
  return (
    <>
      <Button onClick={() => setOpen(true)} variant={variant}>
        Close registration
      </Button>
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="New entries and roster changes stop at once. Kept with the event's history."
          title="Close registration"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field
                hint="Kept with the event's history."
                label="Note for the record"
              >
                <Textarea
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                  rows={2}
                  value={reason}
                />
              </Field>
            </div>
            <DialogActions>
              <DialogClose>Not yet</DialogClose>
              <Button
                disabled={reason.trim().length < 3}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Close registration for ${title}?`,
                      description:
                        "Checkout stops and nobody can change a team after this.",
                      affected: `${teams} ${teams === 1 ? "entry stays" : "entries stay"} in the field as they are. Nobody is sent a message. You can reopen registration until a division's seeds are final.`,
                      verb: "Close registration",
                      cancelLabel: "Keep it open",
                      agentConfirm: `Closes registration for ${title}`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await closeRegistrationAction({
                            sessionId: eventId,
                            reason,
                            idempotencyKey,
                          }),
                        ),
                      success: "Registration is closed",
                      report: failed("hq.events.close_failed"),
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
                Review and close
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Undo "Registration closed": a new closing time, while no seeds are final. */
function ReopenRegistration({ facts }: { readonly facts: StageFacts }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [closesAt, setClosesAt] = useState(facts.localStartsAt);
  const [reason, setReason] = useState("");
  const inline = useConfirm({ presentation: "inline" });
  const valid =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(closesAt) &&
    closesAt <= facts.localStartsAt &&
    reason.trim().length >= 3;
  return (
    <>
      <Button onClick={() => setOpen(true)} variant="ghost">
        Reopen registration
      </Button>
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Entries open again until the time you choose. It can't be later than the start."
          title="Reopen registration"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field label="Entries close">
                <Input
                  max={facts.localStartsAt}
                  onChange={(event) => setClosesAt(event.target.value)}
                  type="datetime-local"
                  value={closesAt}
                />
              </Field>
              <Field hint="Kept with the event's history." label="Why">
                <Textarea
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                  rows={2}
                  value={reason}
                />
              </Field>
            </div>
            <DialogActions>
              <DialogClose>Keep it closed</DialogClose>
              <Button
                disabled={!valid}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Reopen registration for ${facts.title}?`,
                      description:
                        "Checkout opens again on the public page and teams can change their rosters.",
                      affected: `${facts.entries} ${facts.entries === 1 ? "entry stays" : "entries stay"} as they are. Nobody is sent a message.`,
                      verb: "Reopen registration",
                      cancelLabel: "Keep it closed",
                      agentConfirm: `Reopens registration for ${facts.title}`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await updateDetailsAction({
                            sessionId: facts.id,
                            title: facts.title,
                            localStartsAt: facts.localStartsAt,
                            localEndsAt: facts.localEndsAt,
                            localRegistrationClosesAt: closesAt,
                            capacity: facts.capacity,
                            timeZone: facts.timeZone,
                            reason: `Reopened registration: ${reason.trim()}`,
                            idempotencyKey,
                          }),
                        ),
                      success: "Registration is open again",
                      report: failed("hq.events.reopen_failed"),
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

/** Go live: the message the field receives, then one confirmation that says who is told. */
function GoLive({
  facts,
  variant,
}: {
  readonly facts: StageFacts;
  readonly variant: Variant;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState(
    "The official pools and match schedule are live. Check your first match and court before play begins.",
  );
  const inline = useConfirm({ presentation: "inline" });
  const words = goLiveNotifies(facts);
  return (
    <>
      <Button onClick={() => setOpen(true)} variant={variant}>
        Go live
      </Button>
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent description={words.description} title="Go live">
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <Field
                error={
                  message.trim().length < 10
                    ? "Write at least 10 characters."
                    : undefined
                }
                hint="Sent with the link to their day."
                label="Message to the field"
              >
                <Textarea
                  maxLength={500}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={3}
                  value={message}
                />
              </Field>
              <p className="ev-quiet">{words.affected}</p>
            </div>
            <DialogActions>
              <DialogClose>Not yet</DialogClose>
              <Button
                disabled={message.trim().length < 10}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Take ${facts.title} live?`,
                      description: words.description,
                      affected: `${words.affected} After this, courts and times change on the event-day desk and the teams affected are told each time.`,
                      verb: "Go live",
                      cancelLabel: "Not yet",
                      agentConfirm: `Takes ${facts.title} live and tells every entrant their first court`,
                      perform: async ({ idempotencyKey }) =>
                        unwrap(
                          await publishLiveAction({
                            sessionId: facts.id,
                            message,
                            idempotencyKey,
                          }),
                        ),
                      success: `${facts.title} is live`,
                      report: failed("hq.events.publish_live_failed"),
                    })
                    .then((outcome) => {
                      if (outcome.status === "done") {
                        setOpen(false);
                        router.push(`/events/${facts.id}/desk`);
                        router.refresh();
                      }
                    })
                }
                variant="primary"
              >
                Review and go live
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}
