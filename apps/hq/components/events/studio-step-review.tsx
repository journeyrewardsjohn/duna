"use client";

import { Icon } from "@duna/ui/icons";
import { report } from "@duna/observability";
import {
  Button,
  Field,
  Notice,
  ReferenceLine,
  StatusChip,
  Textarea,
  useConfirm,
  type useAutosave,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  publishEventAction,
  saveEventDraftAction,
} from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import type { StudioContext } from "./events-data";
import {
  liveOf,
  liveReview,
  NO_PRIZE,
  withDivisionLive,
  type StudioLive,
} from "./studio-live";
import { LiveInfoNotice, PrizePoolTotal } from "./studio-live-parts";
import type { StudioLiveInfo } from "./studio-parts";
import {
  isPublished,
  moneyWords,
  publishWords,
  toPayload,
  type StudioDraft,
  type StudioStep,
} from "./studio-model";
import type { SetupQuotes } from "./studio-quotes";
import {
  applyQuickFix,
  moneyLines,
  readiness,
  readinessHeading,
  type ReadinessItem,
} from "./studio-readiness";
import { schedulePreview } from "./studio-schedule";

/** An error whose words the confirmation shows as they are. */
const said = (message: string) =>
  Object.assign(new Error(message), { userMessage: message });

const failed = (event: string) => (error: unknown) =>
  void report(error, { event });

const STATE_WORD: Readonly<Record<ReadinessItem["state"], string>> = {
  missing: "Missing",
  blocked: "Before publishing",
  note: "Worth a look",
  ready: "Ready",
};

/**
 * Step 6: review and readiness. A checklist in plain words where every
 * missing thing has one fix-it action; what the public page will show;
 * what each entry brings the club after fees (only for people who see
 * money); then the one action: publish, confirmed, restating what becomes
 * public. A published event saves its changes here instead, with a reason.
 */
export function ReviewStep({
  draft,
  context,
  update,
  quotes,
  sessionOf,
  autosave,
  save,
  onGo,
  onDone,
  onPublished,
  liveInfo,
  applyLive,
}: {
  readonly liveInfo: StudioLiveInfo;
  /** Stores who can enter, who may keep score and prize money after a save. */
  readonly applyLive: (
    value: { readonly live?: StudioLive },
    sessionId: string,
  ) => Promise<void>;
  readonly draft: StudioDraft;
  readonly context: StudioContext;
  readonly update: (change: (draft: StudioDraft) => StudioDraft) => void;
  readonly quotes: SetupQuotes;
  /** The saved event's id, read when it is needed (a save may just have made it). */
  readonly sessionOf: () => string | undefined;
  readonly autosave: ReturnType<typeof useAutosave>;
  readonly save: (value: StudioDraft) => Promise<void>;
  readonly onGo: (step: StudioStep, field?: string) => void;
  readonly onDone: (sessionId: string) => void;
  /** The browser's copy is no longer needed. */
  readonly onPublished: () => void;
}) {
  const confirm = useConfirm();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const published = isPublished(draft);
  const words = publishWords(draft, context.currency);
  const ready = useMemo(
    () =>
      readiness(draft, {
        currency: context.currency,
        venues: context.venues,
        paymentsReady: context.paymentsReady,
        money: context.permissions.money,
        schedule: schedulePreview({ draft, venues: context.venues }),
      }),
    [draft, context],
  );
  const money = moneyLines(draft, {
    currency: context.currency,
    money: context.permissions.money,
    quotes: quotes.quotes,
  });
  const liveLines = useMemo(
    () =>
      liveReview({
        live: liveOf(draft),
        divisions: draft.divisions,
        memberships: liveInfo.memberships,
        money: (minor) => moneyWords(minor, context.currency),
      }),
    [draft, liveInfo.memberships, context.currency],
  );
  const liveBlocked = liveLines.some((line) => line.state === "blocked");
  const open = ready.items.filter((item) => item.state !== "ready");
  const done = ready.items.filter((item) => item.state === "ready");
  const title = draft.title.trim() || "this event";

  // Inside a confirmation the lines sit in its one paragraph.
  const publishLines = (
    <span className="ev-setup__lines">
      {words.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </span>
  );
  const publishList = (
    <ul className="ev-studio__publish">
      {words.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );

  return (
    <div className="ev-studio__fields">
      <section
        aria-label="Readiness"
        className="ev-studio__card ev-setup__readiness"
      >
        <header className="ev-setup__readiness-head">
          <h3>{readinessHeading(ready, published)}</h3>
          <StatusChip tone={ready.canPublish ? "ok" : "warn"}>
            {ready.canPublish ? "Ready" : "Not ready"}
          </StatusChip>
        </header>
        {open.length ? (
          <ul aria-label="To do" className="ev-setup__checks">
            {open.map((item) => (
              <li data-state={item.state} key={item.id}>
                <span aria-hidden className="ev-setup__check-mark">
                  <Icon
                    name={item.state === "note" ? "info" : "alert"}
                    size="inline"
                  />
                </span>
                <span className="ev-setup__check-words">
                  <span className="ev-sr">{`${STATE_WORD[item.state]}: `}</span>
                  {item.words}
                </span>
                <span className="ev-setup__check-actions">
                  {item.fix ? (
                    item.fix.href ? (
                      <Button
                        href={item.fix.href}
                        size="sm"
                        variant="secondary"
                      >
                        {item.fix.label}
                      </Button>
                    ) : (
                      <Button
                        onClick={() => onGo(item.fix!.step, item.fix!.field)}
                        size="sm"
                        variant="secondary"
                      >
                        {item.fix.label}
                      </Button>
                    )
                  ) : null}
                  {item.quick ? (
                    <Button
                      onClick={() =>
                        update((current) =>
                          applyQuickFix(current, item.quick!.fix),
                        )
                      }
                      size="sm"
                      variant="ghost"
                    >
                      {item.quick.label}
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {done.length ? (
          <ul aria-label="Ready" className="ev-setup__checks">
            {done.map((item) => (
              <li data-state="ready" key={item.id}>
                <span aria-hidden className="ev-setup__check-mark">
                  <Icon name="check" size="inline" />
                </span>
                <span className="ev-setup__check-words">
                  <span className="ev-sr">Ready: </span>
                  {item.words}
                </span>
                <span className="ev-setup__check-actions">
                  <Button
                    aria-label={`Edit ${item.words.split(":")[0]}`}
                    onClick={() => onGo(item.step)}
                    size="sm"
                    variant="ghost"
                  >
                    Edit
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section
        aria-label="Entry, scoring and prize money"
        className="ev-studio__card"
      >
        <h3>Entry, scoring and prize money</h3>
        <ul className="ev-setup__checks">
          {liveLines.map((line) => (
            <li
              data-state={line.state === "blocked" ? "blocked" : "ready"}
              key={line.id}
            >
              <span aria-hidden className="ev-setup__check-mark">
                <Icon
                  name={line.state === "blocked" ? "alert" : "check"}
                  size="inline"
                />
              </span>
              <span className="ev-setup__check-words">
                <span className="ev-sr">
                  {line.state === "blocked" ? "Before publishing: " : "Ready: "}
                </span>
                {line.words}
              </span>
              <span className="ev-setup__check-actions">
                <Button
                  onClick={() => onGo(line.step, line.field)}
                  size="sm"
                  variant={line.state === "blocked" ? "secondary" : "ghost"}
                >
                  {line.state === "blocked" ? "Fix it" : "Edit"}
                </Button>
                {line.removePrizeKey ? (
                  <Button
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        live: withDivisionLive(
                          liveOf(current),
                          line.removePrizeKey!,
                          (held) => ({ ...held, prize: NO_PRIZE }),
                        ),
                      }))
                    }
                    size="sm"
                    variant="ghost"
                  >
                    Remove the prize money
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        <PrizePoolTotal prizes={liveInfo.prizes} />
        <LiveInfoNotice info={liveInfo} />
      </section>

      {ready.missing === 0 ? (
        <section aria-label="When you publish" className="ev-studio__card">
          <h3>
            {published
              ? "What the public page shows"
              : "When you publish, this becomes public"}
          </h3>
          {publishList}
          {published ? (
            draft.paidRegistrations > 0 ? (
              <p className="ev-quiet">
                {`${draft.paidRegistrations} paid ${draft.paidRegistrations === 1 ? "entry keeps" : "entries keep"} the price they paid; a changed fee applies to new entries only.`}
              </p>
            ) : null
          ) : (
            <p className="ev-quiet">
              Until then it is a private draft: nobody sees it, nobody can enter
              and nobody is charged.
            </p>
          )}
        </section>
      ) : null}

      {context.permissions.money && money.length ? (
        <section
          aria-label="What the club receives"
          className="ev-studio__card"
        >
          <h3>What the club receives</h3>
          <ul className="ev-setup__money">
            {money.map((line) => (
              <li key={line.id}>
                <span className="ev-setup__money-name">
                  <strong>{line.name}</strong>
                  <span className="ev-quiet">{line.price}</span>
                </span>
                <span className="ev-setup__money-figures">
                  {line.receives ? (
                    <>
                      <span className="ev-num">{line.receives}</span>
                      <span className="ev-quiet">{line.pays}</span>
                    </>
                  ) : (
                    <span className="ev-quiet">
                      {line.note ??
                        (quotes.state === "failed"
                          ? "Not available right now."
                          : "Working it out…")}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {quotes.state === "failed" ? (
            <Notice
              action={
                <Button onClick={quotes.retry} size="sm" variant="secondary">
                  Try again
                </Button>
              }
              role="status"
              title="The fees didn't load"
              tone="attention"
            >
              {quotes.message}
              {quotes.reference ? (
                <ReferenceLine reference={quotes.reference} />
              ) : null}
            </Notice>
          ) : (
            <p className="ev-quiet">
              For a card payment, after the fees checkout shows the buyer. Cash
              taken at the club carries no Duna fee.
            </p>
          )}
        </section>
      ) : null}

      {context.demo && !published ? (
        <Notice title="The demo club keeps drafts in this browser" tone="info">
          Saving and publishing need the club&apos;s own data. Everything
          you&apos;ve set stays here for you to try.
        </Notice>
      ) : null}

      {published ? (
        <section aria-label="Save changes" className="ev-studio__card">
          <h3>Save changes to a published event</h3>
          <Field
            hint="Kept with the event's history."
            label="Why you're changing it"
          >
            <Textarea
              maxLength={500}
              onChange={(event) => setReason(event.currentTarget.value)}
              rows={2}
              value={reason}
            />
          </Field>
          <div className="ev-actions">
            <Button href={`/events/${draft.sessionId}`} variant="ghost">
              Back to the event
            </Button>
            <Button
              disabled={
                ready.missing > 0 ||
                liveBlocked ||
                reason.trim().length < 3 ||
                context.demo
              }
              onClick={() =>
                void confirm
                  .run({
                    tier: "confirm",
                    title: `Save the changes to ${title}?`,
                    description: publishLines,
                    affected:
                      "The public page shows them at once. Paid entries keep their price.",
                    verb: "Save changes",
                    cancelLabel: "Keep editing",
                    agentConfirm: `Saves the changes to the published event ${title}`,
                    perform: async ({ idempotencyKey }) => {
                      const saved = unwrap(
                        await saveEventDraftAction({
                          sessionId: draft.sessionId!,
                          payload: toPayload(draft, context),
                          reason,
                          idempotencyKey,
                        }),
                      );
                      await applyLive(draft, draft.sessionId!);
                      return saved;
                    },
                    success: "Changes saved",
                    report: failed("hq.events.studio_update_failed"),
                  })
                  .then((outcome) => {
                    if (outcome.status === "done") onDone(draft.sessionId!);
                  })
              }
              variant="primary"
            >
              Review and save
            </Button>
          </div>
        </section>
      ) : (
        <div className="ev-actions ev-setup__publish">
          <Button
            disabled={ready.missing > 0 && !context.demo}
            loading={autosave.status === "saving"}
            onClick={() =>
              void autosave
                .flush()
                .then(() => save(draft))
                .then(() => {
                  if (!context.demo) router.push("/events?view=drafts");
                })
                .catch(failed("hq.events.studio_save_failed"))
            }
            variant="secondary"
          >
            {context.demo ? "Keep in this browser" : "Save draft and leave"}
          </Button>
          <Button
            disabled={!ready.canPublish || liveBlocked}
            onClick={() =>
              void confirm
                .run({
                  tier: "confirm",
                  title: `Publish ${title}?`,
                  description: publishLines,
                  affected:
                    "Anyone can find it on Duna and enter. You can close entries or cancel from the event.",
                  verb: "Publish and open entries",
                  cancelLabel: "Not yet",
                  agentConfirm: `Publishes ${title} and opens registration`,
                  perform: async ({ idempotencyKey }) => {
                    if (context.demo) {
                      throw said(
                        "The demo club can't publish new events. Nothing was published.",
                      );
                    }
                    await autosave.flush();
                    await save(draft);
                    const id = sessionOf();
                    if (!id) {
                      throw said(
                        "The draft isn't saved to Duna yet. Nothing was published.",
                      );
                    }
                    return unwrap(
                      await publishEventAction({
                        sessionId: id,
                        idempotencyKey,
                      }),
                    );
                  },
                  success: `${title} is published`,
                  report: failed("hq.events.studio_publish_failed"),
                })
                .then((outcome) => {
                  if (outcome.status === "done") {
                    onPublished();
                    onDone(outcome.result.id);
                  }
                })
            }
            variant="primary"
          >
            Publish
          </Button>
        </div>
      )}
      {confirm.dialog}
    </div>
  );
}
