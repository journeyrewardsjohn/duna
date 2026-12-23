"use client";

/**
 * Practices and matches coming up, each with "I'm in" and "Can't make it"
 * for the person (and for the juniors they look after). "I'm in" goes at
 * once and can be changed until the session starts; "Can't make it" asks
 * why, for the coaches only. A session that moved after an answer asks
 * again, and a cancelled one says so and asks nothing.
 */
import {
  SESSION_OUT_REASONS,
  sessionAnswerWords,
  type SessionOutReason,
  sessionOutReasonLabel,
} from "@duna/core";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Icon,
  RadioGroup,
  RadioOption,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import { unwrap } from "../action-result";
import { answerSessionAction } from "./actions";
import {
  answersKey,
  type ComingPerson,
  type ComingSession,
  dateParts,
  dayLabel,
  firstName,
  timeRange,
} from "./teams-model";

/** Shown before "Show all": about a week and a half of a busy team. */
const FIRST = 4;

export function ComingList({
  sessions,
  label,
}: {
  readonly sessions: readonly ComingSession[];
  readonly label: string;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? sessions : sessions.slice(0, FIRST);
  return (
    <>
      <ul aria-label={label} className="tm-coming">
        {shown.map((session) => (
          <li key={session.id}>
            <SessionRow session={session} />
          </li>
        ))}
      </ul>
      {sessions.length > shown.length ? (
        <div>
          <Button onClick={() => setAll(true)} size="sm" variant="ghost">
            {`Show all ${sessions.length}`}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function SessionRow({ session }: { readonly session: ComingSession }) {
  const [people, setPeople] = useState(session.people);
  // A refresh replaces an answer only when what the club has changed: the
  // same page read again must not undo what was just tapped.
  const saved = answersKey(session);
  const [seen, setSeen] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    setPeople(session.people);
  }
  const { weekday, day } = dateParts(session.startsAt, session.timezone);
  const headingId = `tm-coming-${session.id}`;
  const answered = (next: ComingSession) =>
    setPeople((current) =>
      current.map(
        (person) =>
          next.people.find((item) => item.personId === person.personId) ??
          person,
      ),
    );
  return (
    <article
      aria-labelledby={headingId}
      className="tm-coming__row"
      data-cancelled={session.cancelledReason ? "" : undefined}
    >
      <span aria-hidden="true" className="tm-coming__date">
        {weekday}
        <strong className="td-num">{day}</strong>
      </span>
      <div className="tm-coming__text">
        <h3 className="td-title" id={headingId}>
          {session.title}
        </h3>
        <p className="td-num">
          <span className="td-sr">
            {dayLabel(session.startsAt, session.timezone)}{" "}
          </span>
          {timeRange(session.startsAt, session.endsAt, session.timezone)}
        </p>
        <p className="td-meta">
          {[session.venueName, session.courtName, session.programTitle]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {session.cancelledReason ? (
          <p>{`Cancelled: ${session.cancelledReason}`}</p>
        ) : null}
      </div>
      {session.cancelledReason ? null : (
        <ul
          aria-label={`Answers for ${session.title}, ${dayLabel(session.startsAt, session.timezone)}`}
          className="tm-coming__people"
        >
          {people.map((person) => (
            <PersonAnswer
              key={person.personId}
              onAnswered={answered}
              person={person}
              session={session}
            />
          ))}
        </ul>
      )}
    </article>
  );
}

const TONES = {
  in: "positive",
  out: "neutral",
  waiting: "neutral",
  "ask-again": "warning",
} as const;

function PersonAnswer({
  session,
  person,
  onAnswered,
}: {
  readonly session: ComingSession;
  readonly person: ComingPerson;
  readonly onAnswered: (session: ComingSession) => void;
}) {
  const [asking, setAsking] = useState(false);
  const name = firstName(person.displayName);
  const day = dayLabel(session.startsAt, session.timezone);
  const about = `${session.title}, ${day}`;
  const say = useAction(
    async () =>
      unwrap(
        await answerSessionAction({
          sessionId: session.id,
          personId: person.personId,
          startsAt: session.startsAt,
          answer: "in",
        }),
      ),
    {
      messages: {
        success: person.self
          ? `You’re in for ${day}`
          : `${name} is in for ${day}`,
        error: (error) =>
          error instanceof Error ? error.message : "That didn’t go through.",
      },
      onSuccess: onAnswered,
      report: (error) =>
        report(error, { event: "web.teams.answer_session_failed" }),
    },
  );
  const { state } = person;
  return (
    <li className="tm-coming__person" data-state={state}>
      <div className="tm-person__who">
        {person.self ? null : (
          <span className="tm-person__name">{person.displayName}</span>
        )}
        <Chip kind="status" tone={TONES[state]}>
          {state === "in" ? <Icon name="check" size="chip" /> : null}
          {sessionAnswerWords(person)}
        </Chip>
      </div>
      <div className="tm-person__actions">
        {state === "in" ? null : (
          <Button
            {...say.buttonProps}
            aria-label={
              person.self ? `I’m in: ${about}` : `${name} is in: ${about}`
            }
            size="sm"
            variant="secondary"
          >
            {person.self ? "I’m in" : `${name} is in`}
          </Button>
        )}
        <Button
          aria-label={
            state === "out"
              ? `Change the reason: ${about}`
              : person.self
                ? `Can’t make it: ${about}`
                : `${name} can’t make it: ${about}`
          }
          onClick={() => setAsking(true)}
          size="sm"
          variant="ghost"
        >
          {state === "out"
            ? "Change the reason"
            : person.self
              ? "Can’t make it"
              : `${name} can’t make it`}
        </Button>
      </div>
      {state === "out" && person.reason ? (
        <p className="tm-coming__reason">
          {[sessionOutReasonLabel(person.reason), person.note]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      <Dialog onOpenChange={setAsking} open={asking}>
        {asking ? (
          <DialogContent
            description={`${about}. Only the coaches see why.`}
            title={person.self ? "Can’t make it?" : `${name} can’t make it?`}
          >
            <OutFields
              onAnswered={(next) => {
                setAsking(false);
                onAnswered(next);
              }}
              person={person}
              session={session}
            />
          </DialogContent>
        ) : null}
      </Dialog>
    </li>
  );
}

function OutFields({
  session,
  person,
  onAnswered,
}: {
  readonly session: ComingSession;
  readonly person: ComingPerson;
  readonly onAnswered: (session: ComingSession) => void;
}) {
  const [reason, setReason] = useState<SessionOutReason | undefined>(
    person.state === "out" ? person.reason : undefined,
  );
  const [note, setNote] = useState(
    person.state === "out" ? (person.note ?? "") : "",
  );
  const [problem, setProblem] = useState<string | undefined>();
  const send = useAction(
    async () => {
      if (!reason) throw new Error("Choose a reason.");
      return unwrap(
        await answerSessionAction({
          sessionId: session.id,
          personId: person.personId,
          startsAt: session.startsAt,
          answer: "out",
          reason,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      );
    },
    {
      messages: {
        success: "The coaches know. Thank you for telling them",
        error: (error) =>
          error instanceof Error ? error.message : "That didn’t go through.",
      },
      onSuccess: onAnswered,
      report: (error) =>
        report(error, { event: "web.teams.answer_session_failed" }),
    },
  );
  return (
    <div className="tm-decline">
      <Field error={problem} label="What’s the reason?">
        <RadioGroup
          onValueChange={(value) => {
            setReason(value as SessionOutReason);
            setProblem(undefined);
          }}
          required
          value={reason ?? ""}
        >
          {SESSION_OUT_REASONS.map((item) => (
            <RadioOption
              key={item.value}
              label={item.label}
              value={item.value}
            />
          ))}
        </RadioGroup>
      </Field>
      <Field label="Anything the coach should know?" optional>
        <Textarea
          maxLength={300}
          onChange={(event) => setNote(event.currentTarget.value)}
          rows={2}
          value={note}
        />
      </Field>
      <DialogActions>
        <DialogClose>Not now</DialogClose>
        <Button
          loading={send.pending}
          onClick={() => {
            if (!reason) return setProblem("Choose a reason to continue.");
            void send.run();
          }}
          variant="primary"
        >
          Tell the coaches
        </Button>
      </DialogActions>
    </div>
  );
}
