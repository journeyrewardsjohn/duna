"use client";

/**
 * "How do you feel?": the daily check-in, on the page. Four answers from 1
 * to 5, optionally today's practice and a note. Native controls inside a
 * real form, so it saves without script too (the form posts to the server
 * action and the page says what happened).
 *
 * Private: nothing typed here is logged, reported or put in a URL, and no
 * answer is ever in an `aria-label`.
 */
import { report } from "@duna/observability";
import {
  Button,
  Card,
  Chip,
  Field,
  Notice,
  Textarea,
  useOnline,
  useSubmit,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  saveCheckInAction,
  saveCheckInFormAction,
} from "@/app/(next)/(app)/app/health/actions";
import { unwrap } from "../action-result";
import {
  CHECK_IN_QUESTIONS,
  checkInFacts,
  PRACTICE_EFFORTS,
  PRACTICE_MINUTES,
  type CheckInScale,
} from "./health-model";

/** What the page says after a save made without script. */
export type CheckInOutcome =
  | { readonly kind: "saved" }
  | { readonly kind: "busy" }
  | { readonly kind: "incomplete" }
  | { readonly kind: "refused" }
  | { readonly kind: "failed"; readonly reference: string };

export interface SavedCheckIn extends Readonly<Record<CheckInScale, number>> {
  readonly practiceRpe?: number;
  readonly practiceMinutes?: number;
  readonly note?: string;
}

const SCALE = [1, 2, 3, 4, 5] as const;

function effortValue(rpe: number | undefined): string {
  if (rpe === undefined) return "";
  const match = PRACTICE_EFFORTS.slice()
    .reverse()
    .find((effort) => effort.rpe !== undefined && rpe >= effort.rpe);
  return String(match?.rpe ?? PRACTICE_EFFORTS[1]!.rpe);
}

function Form({
  date,
  saved,
  idempotencyKey,
}: {
  readonly date: string;
  readonly saved: SavedCheckIn | undefined;
  readonly idempotencyKey: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const submit = useSubmit(
    async (values, context) =>
      unwrap(
        await saveCheckInAction({
          values,
          idempotencyKey: context.idempotencyKey,
        }),
      ),
    {
      messages: {
        success: saved ? "Check-in changed" : "Check-in saved",
      },
      // The error carries words and a reference only, never an answer.
      report: (error) => report(error, { event: "web.health.check_in_failed" }),
      onSuccess: () => router.refresh(),
    },
  );
  const failure =
    submit.status === "error" && submit.error instanceof Error
      ? submit.error.message
      : undefined;
  const minutes = saved?.practiceMinutes;
  return (
    <form
      {...submit.formProps}
      action={saveCheckInFormAction}
      className="hl-form"
    >
      <input name="date" type="hidden" value={date} />
      <input name="idempotencyKey" type="hidden" value={idempotencyKey} />
      <div className="hl-questions">
        {CHECK_IN_QUESTIONS.map((question) => (
          <fieldset className="hl-question" key={question.key}>
            <legend className="hl-question__ask">{question.ask}</legend>
            <div className="hl-scale">
              {SCALE.map((value) => (
                <label className="hl-scale__step" key={value}>
                  <input
                    className="hl-scale__input"
                    defaultChecked={saved?.[question.key] === value}
                    name={question.key}
                    required
                    type="radio"
                    value={value}
                  />
                  <span className="hl-scale__face td-num">{value}</span>
                </label>
              ))}
            </div>
            <p className="hl-scale__ends td-meta">
              <span>{question.low}</span>
              <span>{question.high}</span>
            </p>
          </fieldset>
        ))}
      </div>

      <div className="hl-practice">
        <fieldset className="hl-question">
          <legend className="hl-question__ask">Practice effort today</legend>
          <div className="hl-choices">
            {PRACTICE_EFFORTS.map((effort) => {
              const value = effort.rpe === undefined ? "" : String(effort.rpe);
              return (
                <label className="hl-choice" key={effort.label}>
                  <input
                    className="hl-scale__input"
                    defaultChecked={effortValue(saved?.practiceRpe) === value}
                    name="practiceRpe"
                    type="radio"
                    value={value}
                  />
                  <span className="hl-choice__face">{effort.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <fieldset className="hl-question">
          <legend className="hl-question__ask">How long</legend>
          <div className="hl-choices">
            {PRACTICE_MINUTES.map((option) => (
              <label className="hl-choice" key={option}>
                <input
                  className="hl-scale__input"
                  defaultChecked={(minutes ?? 75) === option}
                  name="practiceMinutes"
                  type="radio"
                  value={option}
                />
                <span className="hl-choice__face">
                  <span className="td-num">{option}</span> min
                </span>
              </label>
            ))}
          </div>
          <p className="td-meta hl-quiet">
            Counted only when you choose an effort.
          </p>
        </fieldset>
      </div>

      <Field label="A note for yourself" optional>
        <Textarea
          defaultValue={saved?.note ?? ""}
          maxLength={280}
          name="note"
          placeholder="Anything worth remembering?"
          rows={3}
        />
      </Field>

      {online ? null : (
        <p className="td-meta hl-quiet" role="status">
          You are offline. Your answers stay on this page; save when you are
          back online.
        </p>
      )}
      <div aria-live="polite" className="hl-form__status">
        {failure ? (
          <Notice role="alert" title="Not saved" tone="danger">
            {failure}
            {submit.reference ? (
              <>
                {" "}
                Reference: <span className="td-num">{submit.reference}</span>
              </>
            ) : null}
          </Notice>
        ) : null}
      </div>
      <div className="hl-form__actions">
        <Button
          disabled={!online}
          loading={submit.pending}
          type="submit"
          variant="primary"
        >
          {submit.pending
            ? "Saving…"
            : saved
              ? "Save changes"
              : "Save check-in"}
        </Button>
      </div>
    </form>
  );
}

function OutcomeNotice({ outcome }: { readonly outcome: CheckInOutcome }) {
  if (outcome.kind === "saved")
    return (
      <Notice role="status" title="Check-in saved" tone="positive">
        It is part of your readiness.
      </Notice>
    );
  if (outcome.kind === "busy")
    return (
      <Notice role="alert" title="Duna is busy" tone="warning">
        Nothing was saved. Wait a few seconds and save again.
      </Notice>
    );
  if (outcome.kind === "incomplete")
    return (
      <Notice role="alert" title="Not saved" tone="warning">
        Answer all four questions, then save.
      </Notice>
    );
  if (outcome.kind === "refused")
    return (
      <Notice role="alert" title="Not saved" tone="warning">
        Check-ins are not available for your account.
      </Notice>
    );
  return (
    <Notice role="alert" title="Not saved" tone="danger">
      That didn’t work on our side. Nothing changed. Try again in a moment.
      Reference: <span className="td-num">{outcome.reference}</span>
    </Notice>
  );
}

export function HealthCheckIn({
  date,
  saved,
  idempotencyKey,
  outcome,
}: {
  /** Today, in the time zone the readings are kept in. */
  readonly date: string;
  /** Today's saved check-in, when there is one. */
  readonly saved?: SavedCheckIn;
  /** For a save made without script; with script the kit makes its own. */
  readonly idempotencyKey: string;
  readonly outcome?: CheckInOutcome;
}) {
  return (
    <section aria-labelledby="hl-checkin-title" className="hl-section">
      <Card className="hl-checkin" id="check-in">
        <header className="hl-checkin__head">
          <div className="hl-stack">
            <h2 className="hl-h2" id="hl-checkin-title">
              How do you feel?
            </h2>
            <p className="td-meta hl-quiet">
              {saved
                ? "Today's check-in is in. It is part of your readiness."
                : "Four taps. The part a watch cannot know."}
            </p>
          </div>
          {saved ? (
            <Chip kind="status" tone="positive">
              Done today
            </Chip>
          ) : null}
        </header>
        {outcome ? <OutcomeNotice outcome={outcome} /> : null}
        {saved ? (
          <>
            <dl className="hl-facts">
              {checkInFacts(saved).map((fact) => (
                <div className="hl-fact" key={fact.label}>
                  <dt className="td-meta">{fact.label}</dt>
                  <dd className="td-num">{fact.value}</dd>
                </div>
              ))}
            </dl>
            {saved.note ? (
              <p className="hl-note">{`Your note: ${saved.note}`}</p>
            ) : null}
            <details className="hl-change">
              <summary className="hl-change__summary">
                Change today’s answers
              </summary>
              <Form date={date} idempotencyKey={idempotencyKey} saved={saved} />
            </details>
          </>
        ) : (
          <Form date={date} idempotencyKey={idempotencyKey} saved={undefined} />
        )}
        <p className="td-meta hl-quiet">
          Private to you. Your answers and note are never shared; only their
          effect on readiness can be part of a summary you choose to share.
        </p>
      </Card>
    </section>
  );
}
