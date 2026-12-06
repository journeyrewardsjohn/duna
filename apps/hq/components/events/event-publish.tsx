"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Notice,
  Switch,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  publishScheduleAction,
  publishSchedulePreviewAction,
  setSpectatorCourtsAction,
} from "@/app/(next)/(hq)/events/live-event-actions";
import { MoneyActionError, unwrap } from "../money/money-action-result";
import { failed } from "./event-actions";
import {
  moved,
  PreviewBody,
  usePreview,
  type DialogControl,
} from "./event-finish";
import type { PublishSchedulePreview } from "./live-words";
import { spectatorCourtsWords } from "./studio-live";
import {
  publishScheduleWords,
  scheduleDivisionWords,
  schedulePublishedWords,
} from "./stage-model";

interface Facts {
  readonly id: string;
  readonly title: string;
  readonly timeZone: string;
}

type Variant = "primary" | "secondary" | "ghost";

/** "Sat, Dec 5, 9:00 AM" in the event's own time zone. */
export function publishedAtWords(instant: string, timeZone: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** The header's line once the schedule is out. */
export function SchedulePublished({
  at,
  timeZone,
}: {
  readonly at: string;
  readonly timeZone: string;
}) {
  const when = publishedAtWords(at, timeZone);
  return (
    <span className="ev-stage__published">
      <Icon name="check" size="inline" />
      Schedule published{when ? ` ${when}` : ""}
    </span>
  );
}

/**
 * Publish schedule (LIVE-FINISH), separate from Go live: the review says
 * what each division has, how many people are told and what they see, and
 * what still blocks it in the server's words. One confirmation publishes
 * exactly the reviewed schedule. Go live stays the next step.
 */
export function PublishSchedule({
  facts,
  variant = "secondary",
  control,
}: {
  readonly facts: Facts;
  readonly variant?: Variant;
  readonly control?: DialogControl;
}) {
  const router = useRouter();
  const own = useState(false);
  const [open, setOpen] = control
    ? ([control.open, control.onOpenChange] as const)
    : own;
  const [note, setNote] = useState<string>();
  const [done, setDone] = useState<string>();
  const inline = useConfirm({ presentation: "inline" });
  const [load, reload] = usePreview<PublishSchedulePreview>(open, () =>
    publishSchedulePreviewAction({ sessionId: facts.id }),
  );
  useEffect(() => {
    if (open) setNote(undefined);
  }, [open]);
  return (
    <>
      {control ? null : (
        <Button onClick={() => setOpen(true)} variant={variant}>
          Publish schedule
        </Button>
      )}
      {done && !control ? (
        <p className="ev-finish__done" role="status">
          {done}
        </p>
      ) : null}
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Shows courts and match times to players and the public before the event goes live, and tells each entered player once. Going live stays its own step."
          title="Publish schedule"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form ev-finish">
              {note ? (
                <Notice role="status" tone="info">
                  {note}
                </Notice>
              ) : null}
              <PreviewBody
                label="Reading the schedule"
                load={load}
                reload={reload}
              >
                {(preview) => (
                  <SchedulePreview
                    preview={preview}
                    timeZone={facts.timeZone}
                  />
                )}
              </PreviewBody>
            </div>
            <DialogActions>
              <DialogClose>
                {load.state === "ready" && !load.data.canPublish
                  ? "Close"
                  : "Not yet"}
              </DialogClose>
              {load.state === "ready" && load.data.canPublish ? (
                <Button
                  onClick={() => {
                    const preview = load.data;
                    const words = publishScheduleWords(preview);
                    void inline
                      .run({
                        tier: "confirm",
                        title: `Publish the schedule of ${facts.title}?`,
                        description:
                          "Courts and match times appear in players' apps and on the event's public page now. The event is not live yet: scoring and the event-day desk turn on when you go live.",
                        affected: `${words.told} This can't be undone; courts and times can still be moved, and the published schedule shows each change.`,
                        verb: "Publish schedule",
                        cancelLabel: "Go back",
                        agentConfirm: `Publishes the schedule of ${facts.title} to players and the public`,
                        perform: async ({ idempotencyKey }) => {
                          const saved = await publishScheduleAction({
                            sessionId: facts.id,
                            previewHash: preview.previewHash,
                            idempotencyKey,
                          });
                          if (!saved.ok && moved(saved.message)) {
                            setNote(
                              "The schedule changed while you were reading this. This is the schedule now.",
                            );
                            void reload();
                            throw new MoneyActionError(
                              "The schedule changed since you reviewed it, so nothing was published. Review it again.",
                              saved.code,
                              saved.reference,
                            );
                          }
                          return unwrap(saved);
                        },
                        success: "The schedule is published",
                        report: failed("hq.events.publish_schedule_failed"),
                      })
                      .then((outcome) => {
                        if (outcome.status !== "done") return;
                        setDone(schedulePublishedWords(outcome.result));
                        setOpen(false);
                        router.refresh();
                      });
                  }}
                  variant="primary"
                >
                  Review and publish
                </Button>
              ) : null}
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The review's body: what is published, who is told, what blocks it. */
export function SchedulePreview({
  preview,
  timeZone,
}: {
  readonly preview: PublishSchedulePreview;
  readonly timeZone: string;
}) {
  const words = publishScheduleWords(preview);
  return (
    <>
      {words.state === "published" && preview.publishedAt ? (
        <Notice role="status" title="Already published" tone="info">
          The schedule was published{" "}
          {publishedAtWords(preview.publishedAt, timeZone)}. Players and the
          public see it; nobody is told again.
        </Notice>
      ) : words.state === "live" ? (
        <Notice role="status" title="Already public" tone="info">
          This event is already live, so its schedule is already public.
        </Notice>
      ) : null}
      {preview.blockers.length > 0 ? (
        <Notice
          role="alert"
          title="The schedule can't be published yet"
          tone="attention"
        >
          <ul className="ev-desk__lines">
            {preview.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      <section aria-label="Divisions" className="ev-finish__division">
        <h3 className="ev-desk__h">
          <span>What is published</span>
        </h3>
        {preview.divisions.length === 0 ? (
          <p className="ev-quiet">This event has no division yet.</p>
        ) : (
          <ul className="ev-finish__placings">
            {preview.divisions.map((division) => (
              <li key={division.id}>
                <span>{division.name}</span>
                <span className="ev-num">
                  {scheduleDivisionWords(division)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {words.state === "ready" || words.state === "blocked" ? (
        <>
          <p className="ev-quiet">{words.told}</p>
          <p className="ev-quiet">{words.sees}</p>
        </>
      ) : null}
    </>
  );
}

/* ───────────────────── Spectators see court numbers ───────────────────── */

/**
 * "Spectators see court numbers" on the event-day desk (LIVE-FINISH): one
 * switch for people who can assign courts. Each change asks once and says
 * what it does; nobody is told.
 */
export function SpectatorCourtsSwitch({
  eventId,
  title,
  visible,
  onDone,
}: {
  readonly eventId: string;
  readonly title: string;
  /** The club's setting as the desk last read it. */
  readonly visible: boolean;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const confirm = useConfirm();
  // The demo club saves nothing: the switch keeps what the server answered.
  const [answered, setAnswered] = useState<boolean>();
  useEffect(() => setAnswered(undefined), [visible]);
  const shown = answered ?? visible;
  const change = (next: boolean) =>
    void confirm
      .run({
        tier: "confirm",
        title: next
          ? "Show court numbers to spectators?"
          : "Hide court numbers from spectators?",
        description: spectatorCourtsWords(next),
        affected: `Changes the public page of ${title} at once. Nobody is sent a message.`,
        verb: next ? "Show court numbers" : "Hide court numbers",
        cancelLabel: "Keep it as it is",
        agentConfirm: `${next ? "Shows" : "Hides"} court numbers for signed-out visitors of ${title}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await setSpectatorCourtsAction({
              sessionId: eventId,
              visible: next,
              idempotencyKey,
            }),
          ),
        success: next
          ? "Spectators see court numbers"
          : "Spectators don't see court numbers",
        report: failed("hq.events.spectator_courts_failed"),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setAnswered(outcome.result.visible);
        void onDone(spectatorCourtsWords(outcome.result.visible));
      });
  return (
    <>
      <Switch
        checked={shown}
        className="ev-desk__auto"
        description={
          shown
            ? "On: anyone with the link sees which court a match is on."
            : "Off: only players, guardians and staff see which court a match is on."
        }
        label="Spectators see court numbers"
        onCheckedChange={(checked) => change(Boolean(checked))}
      />
      {confirm.dialog}
    </>
  );
}
