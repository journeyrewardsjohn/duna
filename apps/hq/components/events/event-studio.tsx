"use client";

import { DunaMark } from "@duna/ui";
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
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  eventDraftIdsAction,
  saveEventDraftAction,
} from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { useShell } from "../shell/shell-context";
import type { StudioContext } from "./events-data";
import {
  askBrief,
  isPublished,
  LOCAL_DRAFT_KEY,
  pairSavedIds,
  parseStoredDraft,
  problems,
  stepBrief,
  STUDIO_STEPS,
  summary,
  toPayload,
  withIds,
  worthResuming,
  type StudioDraft,
  type StudioStep,
} from "./studio-model";
import type { StepProps } from "./studio-parts";
import { useStudioLive } from "./studio-live-sync";
import { useSetupQuotes } from "./studio-quotes";
import { DivisionsStep } from "./studio-step-divisions";
import { KindStep } from "./studio-step-kind";
import { PlaceStep } from "./studio-step-place";
import { RegistrationStep } from "./studio-step-registration";
import { ReviewStep } from "./studio-step-review";
import { SpectatorsStep } from "./studio-step-spectators";

const EXAMPLES = [
  "Plan a doubles tournament with two divisions and a waitlist.",
  "Set up a weekly league using our available courts.",
] as const;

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
 * The event setup (H-LIVE, on H-EVENTS-2's studio): describe the event in
 * words and let Ask Duna propose a draft, or go through six steps, each one
 * screen with one main action: what kind of event, divisions, spectators,
 * where and when, registration, then review and readiness. A new event is
 * kept in this browser as it is typed and, once everything it needs is
 * there, saved to Duna as a private draft that can be left and resumed from
 * Events › Drafts. Publishing is its own confirmed step that says what
 * becomes public; a published event's changes are saved on purpose, with a
 * reason.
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
  const [step, setStep] = useState<StudioStep>("kind");
  const [tried, setTried] = useState<ReadonlySet<StudioStep>>(new Set());
  /** The field a fix-it action is taking the person to. */
  const [target, setTarget] = useState<{
    readonly field: string;
    readonly at: number;
  }>();
  const [resume, setResume] = useState<StudioDraft>();
  const [sessionId, setSessionId] = useState(initial.sessionId);
  const sessionRef = useRef(initial.sessionId);
  const ids = useRef(new Map<string, string>());
  const [localAt, setLocalAt] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const main = useRef<HTMLElement>(null);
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

  // Who can enter, who may keep score and prize money live in Duna Live:
  // read for a saved event, and stored after each save of the draft.
  const latest = useRef(draft);
  latest.current = draft;
  const liveSync = useStudioLive({
    demo: context.demo,
    sessionId,
    canSetPrizes: context.permissions.refund,
    divisionsOf: () => withIds(latest.current, ids.current).divisions,
    hydrate: (live) =>
      setDraft((current) => (current.live ? current : { ...current, live })),
  });
  const applyLive = liveSync.apply;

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
      await applyLive(current, result.id);
    },
    [context, applyLive],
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

  // What a buyer pays and the club receives: asked for only by people who
  // see money, and only on the two steps that show it.
  const quotes = useSetupQuotes(draft, {
    currency: context.currency,
    enabled:
      context.permissions.money &&
      phase === "form" &&
      (step === "spectators" || step === "review"),
  });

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

  // After a step change focus goes to the step's heading; after a fix-it
  // action, to the field it names (once the step has drawn it).
  useEffect(() => {
    if (phase !== "form") return;
    if (!target) return;
    let frames = 0;
    let handle = 0;
    const seek = () => {
      const spot = main.current?.querySelector<HTMLElement>(
        `[data-field="${CSS.escape(target.field)}"]`,
      );
      const control = spot?.matches("input, select, textarea, button")
        ? spot
        : spot?.querySelector<HTMLElement>(
            'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), [role="combobox"], [role="radio"][tabindex="0"], [role="switch"], button:not([disabled])',
          );
      if (control) {
        control.scrollIntoView({ block: "center" });
        control.focus({ preventScroll: true });
        return;
      }
      frames += 1;
      if (frames < 30) handle = requestAnimationFrame(seek);
      else heading.current?.focus();
    };
    handle = requestAnimationFrame(seek);
    return () => cancelAnimationFrame(handle);
  }, [target, phase]);

  const go = (next: StudioStep, field?: string) => {
    void autosave.flush();
    setStep(next);
    if (field) {
      // The field's error shows where the person lands.
      setTried((current) => new Set([...current, next]));
      setTarget({ field, at: Date.now() });
    } else {
      setTarget(undefined);
      requestAnimationFrame(() => heading.current?.focus());
    }
  };
  const forward = () => {
    const mine = open.filter((problem) => problem.step === step);
    if (mine.length) {
      setTried((current) => new Set([...current, step]));
      setTarget({ field: mine[0]!.field, at: Date.now() });
      return;
    }
    const next = STUDIO_STEPS[index + 1];
    if (next) go(next.id);
  };
  const errorOf = (field: string) =>
    tried.has(step)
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
    liveInfo: liveSync.info,
  };
  const current = STUDIO_STEPS[index]!;
  const stepProblems = open.filter((problem) => problem.step === step);
  // The table of divisions and the review page use the full width.
  const wide = step === "divisions" || step === "review";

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
                variant="secondary"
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

      <div className="ev-studio__layout" data-wide={wide || undefined}>
        <section
          aria-labelledby="ev-studio-step"
          className="ev-studio__main"
          ref={main}
        >
          <header className="ev-studio__head">
            <span>
              <h2 id="ev-studio-step" ref={heading} tabIndex={-1}>
                {current.heading}
              </h2>
              <p className="ev-quiet">{current.description}</p>
            </span>
            {step !== "review" ? (
              <AskStep
                key={step}
                onAsk={(words) => shell.openAsk(stepBrief(step, draft, words))}
                title={current.heading}
              />
            ) : null}
          </header>
          <PaneTransition direction="forward" transitionKey={step}>
            {step === "kind" ? (
              <KindStep {...stepProps} />
            ) : step === "divisions" ? (
              <DivisionsStep {...stepProps} target={target?.field} />
            ) : step === "spectators" ? (
              <SpectatorsStep {...stepProps} quotes={quotes} />
            ) : step === "place" ? (
              <PlaceStep {...stepProps} />
            ) : step === "registration" ? (
              <RegistrationStep {...stepProps} onGo={go} />
            ) : (
              <ReviewStep
                applyLive={applyLive}
                autosave={autosave}
                liveInfo={liveSync.info}
                context={context}
                draft={draft}
                onDone={(id) => router.push(`/events/${id}`)}
                onGo={go}
                onPublished={() => writeLocal(undefined)}
                quotes={quotes}
                save={save}
                sessionOf={() => sessionRef.current}
                update={stepProps.update}
              />
            )}
          </PaneTransition>
          {step !== "review" && tried.has(step) && stepProblems.length ? (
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
                      : ". Saved to Duna as a private draft once nothing is missing."}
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

        {wide ? null : (
          <aside
            aria-label="What will be created"
            className="ev-studio__summary"
          >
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
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── Ask on a step ───────────────────────────── */

/**
 * "Ask Duna" on a step: one sentence about what the person wants here. Duna
 * answers in its own panel with a proposal to accept or change there; this
 * page changes only when the person changes it.
 */
function AskStep({
  title,
  onAsk,
}: {
  readonly title: string;
  readonly onAsk: (words: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
  const [asked, setAsked] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  return (
    <div className="ev-setup__ask">
      <Button
        aria-expanded={open}
        icon={<DunaMark decorative size={16} />}
        onClick={() => setOpen((value) => !value)}
        size="sm"
        variant="ghost"
      >
        Ask Duna
      </Button>
      {open ? (
        <form
          aria-label={`Ask Duna about ${title}`}
          className="ev-setup__ask-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!words.trim()) return;
            onAsk(words);
            setAsked(true);
          }}
        >
          <Field
            hint="Duna proposes; you accept or change it. Nothing here changes on its own."
            label="What do you want for this step?"
          >
            <Textarea
              autoResize
              maxLength={1_000}
              onChange={(event) => {
                setWords(event.currentTarget.value);
                setAsked(false);
              }}
              ref={box}
              rows={2}
              value={words}
            />
          </Field>
          <div className="ev-actions">
            <Button
              disabled={!words.trim()}
              size="sm"
              type="submit"
              variant="secondary"
            >
              Ask for a proposal
            </Button>
          </div>
          {asked ? (
            <p className="ev-quiet" role="status">
              Its proposal is in the Ask Duna panel.
            </p>
          ) : null}
        </form>
      ) : null}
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
              <Button onClick={onResume} size="sm" variant="secondary">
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
