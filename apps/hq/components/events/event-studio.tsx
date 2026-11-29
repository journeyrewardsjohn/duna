"use client";

import { Icon } from "@duna/ui/icons";
import { report } from "@duna/observability";
import {
  AutosaveStatus,
  Button,
  Chip,
  Field,
  Notice,
  PaneTransition,
  Textarea,
  useAutosave,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  eventDraftIdsAction,
  publishEventAction,
  saveEventDraftAction,
} from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { useShell } from "../shell/shell-context";
import type { StudioContext } from "./events-data";
import {
  askBrief,
  isPaid,
  isPublished,
  LOCAL_DRAFT_KEY,
  pairSavedIds,
  parseStoredDraft,
  problems,
  publishWords,
  STUDIO_STEPS,
  summary,
  toPayload,
  withIds,
  worthResuming,
  type Problem,
  type StudioDraft,
  type StudioStep,
} from "./studio-model";
import {
  BasicsStep,
  DivisionsStep,
  RegistrationStep,
  ScheduleStep,
  type StepProps,
} from "./studio-steps";

const EXAMPLES = [
  "Plan a doubles tournament with two divisions and a waitlist.",
  "Set up a weekly league using our available courts.",
] as const;

/** An error whose words the confirmation shows as they are. */
const said = (message: string) =>
  Object.assign(new Error(message), { userMessage: message });

function readLocal(): StudioDraft | undefined {
  try {
    return parseStoredDraft(window.localStorage.getItem(LOCAL_DRAFT_KEY));
  } catch {
    return undefined;
  }
}

function writeLocal(draft: StudioDraft | undefined) {
  try {
    if (draft) {
      window.localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draft));
    } else {
      window.localStorage.removeItem(LOCAL_DRAFT_KEY);
    }
  } catch {
    // Storage blocked: the draft lives on the page until it can be saved.
  }
}

/**
 * The event studio (H-EVENTS-2): describe the event in words and let Ask
 * Duna propose a draft, or fill it in yourself in five steps with a running
 * summary of what will be created. A new event is kept in this browser as
 * it is typed and, once everything it needs is there, saved to Duna as a
 * private draft that can be left and resumed from Events › Drafts.
 * Publishing is its own confirmed step that says what becomes public; a
 * published event's changes are saved on purpose, with a reason.
 */
export function EventStudio({
  context,
  initial,
  startWith,
}: {
  readonly context: StudioContext;
  readonly initial: StudioDraft;
  /** "describe" opens on the words box; "form" goes straight to the steps. */
  readonly startWith: "describe" | "form";
}) {
  const router = useRouter();
  const shell = useShell();
  const [draft, setDraft] = useState(initial);
  const [phase, setPhase] = useState<"describe" | "form">(startWith);
  const [step, setStep] = useState<StudioStep>("basics");
  const [tried, setTried] = useState<ReadonlySet<StudioStep>>(new Set());
  const [resume, setResume] = useState<StudioDraft>();
  const [sessionId, setSessionId] = useState(initial.sessionId);
  const sessionRef = useRef(initial.sessionId);
  const ids = useRef(new Map<string, string>());
  const [localAt, setLocalAt] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const published = isPublished(draft);
  const remote = !context.demo && !published;

  // A new event: offer what this browser kept last time.
  useEffect(() => {
    if (initial.sessionId) return;
    const kept = readLocal();
    if (kept && !kept.sessionId && worthResuming(kept)) setResume(kept);
  }, [initial.sessionId]);

  const update = useCallback(
    (change: (current: StudioDraft) => StudioDraft) => setDraft(change),
    [],
  );

  const open = problems(draft);
  const ready = open.length === 0;

  // A new event is kept in this browser on every change, so leaving at any
  // moment loses nothing; once Duna has it, the browser copy is dropped.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (phase !== "form" || sessionRef.current || isPublished(draft)) return;
    writeLocal(draft);
    setLocalAt(Date.now());
  }, [draft, phase]);

  /** Saves to Duna when it can (a private draft, every step complete). */
  const save = useCallback(
    async (value: StudioDraft) => {
      if (context.demo || isPublished(value) || problems(value).length) return;
      const current = withIds(value, ids.current);
      const result = unwrap(
        await saveEventDraftAction({
          ...(sessionRef.current ? { sessionId: sessionRef.current } : {}),
          payload: toPayload(current, context),
          reason: "Updated the private event draft.",
          idempotencyKey: crypto.randomUUID(),
        }),
      );
      if (!sessionRef.current) {
        sessionRef.current = result.id;
        setSessionId(result.id);
        writeLocal(undefined);
        // The address now resumes this draft (no reload: the page keeps its state).
        window.history.replaceState(
          null,
          "",
          `/events/create?draft=${encodeURIComponent(result.id)}`,
        );
      }
      if (
        current.divisions.some((division) => !division.id) ||
        current.tickets.some((ticket) => !ticket.id)
      ) {
        const saved = unwrap(
          await eventDraftIdsAction({ sessionId: result.id }),
        );
        for (const [key, id] of [
          ...pairSavedIds(current.divisions, saved.divisions),
          ...pairSavedIds(current.tickets, saved.tickets),
        ]) {
          ids.current.set(key, id);
        }
      }
    },
    [context],
  );

  const autosave = useAutosave(draft, {
    save: (value) =>
      save(value).catch((error: unknown) => {
        void report(error, { event: "hq.events.studio_autosave_failed" });
        throw error;
      }),
    enabled: !published && phase === "form",
    guardLeave: !published,
  });

  // A published event: ask before leaving with changes not saved.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!published || !touched) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [published, touched]);
  const edit = useCallback(
    (change: (current: StudioDraft) => StudioDraft) => {
      setTouched(true);
      update(change);
    },
    [update],
  );

  const index = STUDIO_STEPS.findIndex((entry) => entry.id === step);
  // On a narrow screen the steps scroll sideways: keep the current one in view.
  const steps = useRef<HTMLElement>(null);
  useEffect(() => {
    const list = steps.current?.querySelector("ol");
    const current = steps.current?.querySelector<HTMLElement>(
      '[aria-current="step"]',
    );
    if (!list || !current) return;
    list.scrollTo({
      left: Math.max(0, current.offsetLeft - list.offsetLeft - 16),
      behavior: "smooth",
    });
  }, [step, phase]);
  const go = (next: StudioStep) => {
    void autosave.flush();
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus());
  };
  const forward = () => {
    const mine = open.filter((problem) => problem.step === step);
    if (mine.length) {
      setTried((current) => new Set([...current, step]));
      return;
    }
    const next = STUDIO_STEPS[index + 1];
    if (next) go(next.id);
  };
  const errorOf = (field: string) =>
    tried.has(step) || step === "review"
      ? open.find((problem) => problem.field === field)?.message
      : undefined;

  const sections = useMemo(
    () =>
      summary(draft, { currency: context.currency, venues: context.venues }),
    [draft, context.currency, context.venues],
  );

  if (phase === "describe") {
    return (
      <Describe
        kind={draft.kind}
        onAsk={(words) => shell.openAsk(askBrief(draft.kind, words))}
        onForm={() => {
          setPhase("form");
          requestAnimationFrame(() => heading.current?.focus());
        }}
        onResume={
          resume
            ? () => {
                setDraft(resume);
                setResume(undefined);
                setPhase("form");
              }
            : undefined
        }
        onStartOver={
          resume
            ? () => {
                writeLocal(undefined);
                setResume(undefined);
              }
            : undefined
        }
        resumeTitle={resume?.title.trim() || "An event without a name yet"}
      />
    );
  }

  const stepProps: StepProps = {
    draft,
    update: published ? edit : update,
    context,
    errorOf,
  };
  const current = STUDIO_STEPS[index]!;
  const stepProblems = open.filter((problem) => problem.step === step);

  return (
    <div className="ev-studio">
      {resume ? (
        <Notice
          action={
            <span className="ev-actions">
              <Button
                onClick={() => {
                  setDraft(resume);
                  setResume(undefined);
                }}
                size="sm"
                variant="primary"
              >
                Pick up where you left off
              </Button>
              <Button
                onClick={() => {
                  writeLocal(undefined);
                  setResume(undefined);
                }}
                size="sm"
                variant="ghost"
              >
                Start over
              </Button>
            </span>
          }
          title="You have an unsaved event"
          tone="info"
        >
          {resume.title.trim() || "An event without a name yet"}, kept in this
          browser.
        </Notice>
      ) : null}
      <nav aria-label="Steps" className="ev-studio__steps" ref={steps}>
        <ol>
          {STUDIO_STEPS.map((entry, at) => {
            const todo = open.filter((problem) => problem.step === entry.id);
            const state =
              entry.id === step
                ? "current"
                : at < index && todo.length === 0
                  ? "done"
                  : "upcoming";
            return (
              <li key={entry.id}>
                <button
                  aria-current={entry.id === step ? "step" : undefined}
                  className="ev-studio__step"
                  data-state={state}
                  onClick={() => go(entry.id)}
                  type="button"
                >
                  <span aria-hidden className="ev-studio__step-mark">
                    {state === "done" ? (
                      <Icon name="check" size="chip" />
                    ) : (
                      <span className="ev-num">{at + 1}</span>
                    )}
                  </span>
                  <span className="ev-studio__step-text">
                    <span>{entry.title}</span>
                    {todo.length && entry.id !== "review" && at < index ? (
                      <span className="ev-quiet">{`${todo.length} to finish`}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="ev-studio__layout">
        <section aria-labelledby="ev-studio-step" className="ev-studio__main">
          <header className="ev-studio__head">
            <h2 id="ev-studio-step" ref={heading} tabIndex={-1}>
              {current.title}
            </h2>
            <p className="ev-quiet">{current.description}</p>
          </header>
          <PaneTransition direction="forward" transitionKey={step}>
            {step === "basics" ? (
              <BasicsStep {...stepProps} />
            ) : step === "divisions" ? (
              <DivisionsStep {...stepProps} />
            ) : step === "registration" ? (
              <RegistrationStep {...stepProps} />
            ) : step === "schedule" ? (
              <ScheduleStep {...stepProps} />
            ) : (
              <Review
                autosave={autosave}
                context={context}
                draft={draft}
                onDone={(id) => router.push(`/events/${id}`)}
                onGo={go}
                open={open}
                save={save}
                sessionOf={() => sessionRef.current}
              />
            )}
          </PaneTransition>
          {tried.has(step) && stepProblems.length ? (
            <Notice role="alert" title="Still to do here" tone="attention">
              <ul className="ev-studio__todo">
                {stepProblems.map((problem) => (
                  <li key={problem.field}>{problem.message}</li>
                ))}
              </ul>
            </Notice>
          ) : null}
          <footer className="ev-studio__foot">
            <span className="ev-studio__saved">
              {published ? (
                <span className="ev-quiet">
                  {touched
                    ? "Changes aren't saved until you save them on Review."
                    : "Published: changes are saved on Review, with a reason."}
                </span>
              ) : sessionId && remote ? (
                <AutosaveStatus
                  onRetry={() => void autosave.retry()}
                  savedAt={autosave.savedAt}
                  status={autosave.status}
                />
              ) : (
                <span aria-live="polite" className="ev-quiet">
                  {localAt
                    ? `Kept in this browser at ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(localAt)}`
                    : "Kept in this browser as you type"}
                  {context.demo
                    ? ". The demo club doesn't save events to Duna."
                    : ready
                      ? ""
                      : ". Saved to Duna as a private draft once each step is done."}
                </span>
              )}
            </span>
            <span className="ev-actions">
              {index > 0 ? (
                <Button
                  onClick={() => go(STUDIO_STEPS[index - 1]!.id)}
                  variant="ghost"
                >
                  Back
                </Button>
              ) : null}
              {step !== "review" ? (
                <Button onClick={forward} variant="primary">
                  Continue
                </Button>
              ) : null}
            </span>
          </footer>
        </section>

        <aside aria-label="What will be created" className="ev-studio__summary">
          <h2 className="ev-studio__summary-title">What will be created</h2>
          <ol className="ev-studio__summary-list">
            {sections.map((section) => (
              <li key={section.step}>
                <div className="ev-studio__summary-head">
                  <span className="ev-label">{section.title}</span>
                  {section.todo ? (
                    <Chip tone="attention">{`${section.todo} to do`}</Chip>
                  ) : (
                    <Chip tone="positive">Ready</Chip>
                  )}
                </div>
                <ul className="ev-studio__summary-lines">
                  {section.lines.map((line, at) => (
                    <li key={`${section.step}-${at}`}>{line}</li>
                  ))}
                </ul>
                {section.step !== step ? (
                  <button
                    aria-label={`Edit ${section.title}`}
                    className="ev-link"
                    onClick={() => go(section.step)}
                    type="button"
                  >
                    Edit
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}

/* ───────────────────────────── Describe it ───────────────────────────── */

function Describe({
  kind,
  onAsk,
  onForm,
  onResume,
  onStartOver,
  resumeTitle,
}: {
  readonly kind: StudioDraft["kind"];
  readonly onAsk: (words: string) => void;
  readonly onForm: () => void;
  readonly onResume?: () => void;
  readonly onStartOver?: () => void;
  readonly resumeTitle: string;
}) {
  const [words, setWords] = useState("");
  const [asked, setAsked] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const noun = kind === "league" ? "league" : "event";
  return (
    <div className="ev-studio ev-studio--describe">
      {onResume ? (
        <Notice
          action={
            <span className="ev-actions">
              <Button onClick={onResume} size="sm" variant="primary">
                Pick up where you left off
              </Button>
              <Button onClick={onStartOver} size="sm" variant="ghost">
                Start over
              </Button>
            </span>
          }
          title="You have an unsaved event"
          tone="info"
        >
          {resumeTitle}, kept in this browser.
        </Notice>
      ) : null}
      <section
        aria-label={`Describe your ${noun}`}
        className="ev-studio__card ev-studio__describe"
      >
        <h2>Describe your {noun}</h2>
        <p className="ev-quiet">
          Duna drafts it from your words with your places, courts and staff, and
          shows you the draft to check before anything is created. Nothing is
          published, charged or sent from here.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!words.trim()) return;
            onAsk(words);
            setAsked(true);
          }}
        >
          <Field
            hint="Dates, divisions, fees, waivers: whatever you know."
            label="What would you like to create?"
          >
            <Textarea
              autoResize
              maxLength={4_000}
              onChange={(event) => {
                setWords(event.currentTarget.value);
                setAsked(false);
              }}
              placeholder={`Describe your ${noun}, with any dates, fees or rules`}
              ref={box}
              rows={4}
              value={words}
            />
          </Field>
          <div className="ev-actions">
            <Button disabled={!words.trim()} type="submit" variant="primary">
              Continue with Duna
            </Button>
            <Button onClick={onForm} variant="secondary">
              Fill it in yourself
            </Button>
          </div>
        </form>
        {asked ? (
          <Notice role="status" title="Ask Duna is drafting it" tone="info">
            Its proposal opens in the Ask Duna panel. Check it and change what
            you like; the private draft is created only when you approve it, and
            you can finish it here from Events › Drafts.
          </Notice>
        ) : null}
        <div aria-label="Examples" className="ev-studio__examples" role="group">
          <span className="ev-label">Try an example</span>
          {EXAMPLES.map((example) => (
            <Button
              key={example}
              onClick={() => {
                setWords(example);
                setAsked(false);
                box.current?.focus();
              }}
              size="sm"
              variant="ghost"
            >
              {example}
            </Button>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ───────────────────────────── Review ───────────────────────────── */

function Review({
  draft,
  context,
  open,
  sessionOf,
  autosave,
  save,
  onGo,
  onDone,
}: {
  readonly draft: StudioDraft;
  readonly context: StudioContext;
  readonly open: readonly Problem[];
  /** The saved event's id, read when it is needed (a save may just have made it). */
  readonly sessionOf: () => string | undefined;
  readonly autosave: ReturnType<typeof useAutosave>;
  readonly save: (value: StudioDraft) => Promise<void>;
  readonly onGo: (step: StudioStep) => void;
  readonly onDone: (sessionId: string) => void;
}) {
  const confirm = useConfirm();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const published = isPublished(draft);
  const paid = isPaid(draft);
  const words = publishWords(draft, context.currency);
  const failed = (event: string) => (error: unknown) =>
    void report(error, { event });

  if (open.length) {
    const steps = [...new Set(open.map((problem) => problem.step))];
    return (
      <div className="ev-studio__fields">
        <Notice
          title={
            open.length === 1
              ? "One thing is still missing"
              : `${open.length} things are still missing`
          }
          tone="attention"
        >
          <ul className="ev-studio__todo">
            {open.map((problem) => (
              <li key={problem.field}>{problem.message}</li>
            ))}
          </ul>
        </Notice>
        <div className="ev-actions">
          {steps.map((step) => (
            <Button key={step} onClick={() => onGo(step)} variant="secondary">
              {`Go to ${STUDIO_STEPS.find((entry) => entry.id === step)!.title}`}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  const moneyGate: ReactNode =
    paid && !context.paymentsReady ? (
      <Notice
        action={
          context.permissions.money ? (
            <Button href="/money/duna-pay" size="sm" variant="secondary">
              Set up Duna Pay
            </Button>
          ) : undefined
        }
        title="Online payments aren't set up yet"
        tone="attention"
      >
        Save the draft now. It can be published once the club takes payments;
        {context.permissions.money
          ? " finish Duna Pay first."
          : " the club's owner finishes Duna Pay."}
      </Notice>
    ) : null;

  if (published) {
    return (
      <div className="ev-studio__fields">
        <section aria-label="What changes" className="ev-studio__card">
          <h3>Save changes to a published event</h3>
          <ul className="ev-studio__publish">
            {words.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {draft.paidRegistrations > 0 ? (
            <p className="ev-quiet">
              {`${draft.paidRegistrations} paid ${draft.paidRegistrations === 1 ? "entry keeps" : "entries keep"} the price they paid; a changed fee applies to new entries only.`}
            </p>
          ) : null}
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
            <Button
              disabled={reason.trim().length < 3 || context.demo}
              onClick={() =>
                void confirm
                  .run({
                    tier: "confirm",
                    title: `Save the changes to ${draft.title.trim()}?`,
                    description: (
                      <ul className="ev-studio__publish">
                        {words.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    ),
                    affected:
                      "The public page shows them at once. Paid entries keep their price.",
                    verb: "Save changes",
                    cancelLabel: "Keep editing",
                    agentConfirm: `Saves the changes to the published event ${draft.title.trim()}`,
                    perform: async ({ idempotencyKey }) =>
                      unwrap(
                        await saveEventDraftAction({
                          sessionId: draft.sessionId!,
                          payload: toPayload(draft, context),
                          reason,
                          idempotencyKey,
                        }),
                      ),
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
            <Button href={`/events/${draft.sessionId}`} variant="ghost">
              Back to the event
            </Button>
          </div>
        </section>
        {confirm.dialog}
      </div>
    );
  }

  return (
    <div className="ev-studio__fields">
      <section aria-label="When you publish" className="ev-studio__card">
        <h3>When you publish, this becomes public</h3>
        <ul className="ev-studio__publish">
          {words.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="ev-quiet">
          Until then it is a private draft: nobody sees it, nobody can enter and
          nobody is charged.
        </p>
      </section>
      {moneyGate}
      {context.demo ? (
        <Notice title="The demo club keeps drafts in this browser" tone="info">
          Saving and publishing need the club&apos;s own data. Everything
          you&apos;ve set stays here for you to try.
        </Notice>
      ) : null}
      <div className="ev-actions">
        <Button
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
          disabled={paid && !context.paymentsReady}
          onClick={() =>
            void confirm
              .run({
                tier: "confirm",
                title: `Publish ${draft.title.trim()}?`,
                description: (
                  <ul className="ev-studio__publish">
                    {words.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                ),
                affected:
                  "Anyone can find it on Duna and enter. You can close entries or cancel from the event.",
                verb: "Publish and open entries",
                cancelLabel: "Not yet",
                agentConfirm: `Publishes ${draft.title.trim()} and opens registration`,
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
                    await publishEventAction({ sessionId: id, idempotencyKey }),
                  );
                },
                success: `${draft.title.trim()} is published`,
                report: failed("hq.events.studio_publish_failed"),
              })
              .then((outcome) => {
                if (outcome.status === "done") {
                  writeLocal(undefined);
                  onDone(outcome.result.id);
                }
              })
          }
          variant="primary"
        >
          Publish
        </Button>
      </div>
      {confirm.dialog}
    </div>
  );
}
