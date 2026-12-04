"use client";

import type { CSSProperties } from "react";
import { GlassCard } from "../glass-card";
import { useStepLoop } from "./use-step-loop";

/**
 * What the player app does, as live objects on glass over a photograph (the
 * apps page): the day of a tournament, a court booked for the light, the
 * week at your club, a coach's note on a rally, and readiness. Examples, and
 * marked as such; the server renders each at rest (`useStepLoop`).
 */

const vars = (values: Record<string, string | number>) =>
  values as CSSProperties;

/* ------------------------------------------------------------------ */
/* Enter a tournament: which court, when, and what happens next        */
/* ------------------------------------------------------------------ */

const DAY = [
  {
    status: "Up next",
    court: "Court 4",
    when: "10:40 AM",
    line: "Pool B, match 2 of 3, against Mia / Lu",
  },
  {
    status: "Called to court",
    court: "Court 4",
    when: "Now",
    line: "Pool B, match 2 of 3, against Mia / Lu",
  },
  {
    status: "Through",
    court: "Court 1",
    when: "12:10 PM",
    line: "Won 21–17. Quarterfinal against Kai / Rio",
  },
] as const;
const DAY_HOLDS = [2400, 2000, 3600] as const;

export function ConceptEventDay({
  className,
}: {
  readonly className?: string;
}) {
  const { ref, step } = useStepLoop<HTMLDivElement>(DAY.length, {
    hold: DAY_HOLDS,
  });
  const now = DAY[step]!;
  return (
    <GlassCard
      ref={ref}
      className={className ? `dp-day ${className}` : "dp-day"}
      example
      label="Sunset Open · Coed AA"
      status={now.status}
    >
      <p className="dp-day__court">
        <span className="dp-tick" key={now.court + now.when}>
          <b>{now.court}</b>
          <span className="td-num">{now.when}</span>
        </span>
      </p>
      <p className="site-meta">
        <span className="dp-tick" key={now.line}>
          {now.line}
        </span>
      </p>
      <ol aria-hidden="true" className="dp-steps">
        {["Pool play", "Quarterfinal", "Semifinal", "Final"].map(
          (round, index) => (
            <li
              data-on={index <= (step === 2 ? 1 : 0) ? "" : undefined}
              key={round}
            >
              {round}
            </li>
          ),
        )}
      </ol>
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */
/* Book a court: free hours with the light for each                    */
/* ------------------------------------------------------------------ */

const TIMES = [
  { time: "3:00 PM", note: "Full sun" },
  { time: "4:00 PM", note: "Golden hour" },
  { time: "5:00 PM", note: "Lights on" },
] as const;
const BOOK_HOLDS = [2000, 1500, 3400] as const;

export function ConceptCourtBook({
  className,
}: {
  readonly className?: string;
}) {
  const { ref, step } = useStepLoop<HTMLDivElement>(3, { hold: BOOK_HOLDS });
  return (
    <GlassCard
      ref={ref}
      className={className ? `dp-book ${className}` : "dp-book"}
      example
      label="Court 3 · Thursday"
      status={step === 2 ? "Booked" : "3 free hours"}
    >
      <ul className="dp-times">
        {TIMES.map((slot, index) => (
          <li
            data-picked={index === 1 && step >= 1 ? "" : undefined}
            key={slot.time}
          >
            <b className="td-num">{slot.time}</b>
            <span>{slot.note}</span>
          </li>
        ))}
      </ul>
      <p className="site-meta">
        <span className="dp-tick" key={step === 2 ? "done" : "open"}>
          {step === 2
            ? "Booked and paid. Three friends added to the court."
            : "Sunset 4:47 PM · Wind 6 mph from the west"}
        </span>
      </p>
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */
/* With your club: the week, in one list                               */
/* ------------------------------------------------------------------ */

const WEEK = ["M", "T", "W", "T", "F", "S", "S"] as const;
const SESSIONS = [
  { day: 1, when: "Tue 5:00 PM", what: "Team practice", where: "Court 2" },
  { day: 3, when: "Thu 6:30 PM", what: "Open doubles", where: "Court 1" },
  { day: 5, when: "Sat 9:00 AM", what: "Sunset Open", where: "Check in 8:30" },
] as const;
const WEEK_HOLDS = [2200, 2200, 3200] as const;

export function ConceptSchedule({
  className,
}: {
  readonly className?: string;
}) {
  const { ref, step } = useStepLoop<HTMLDivElement>(SESSIONS.length, {
    hold: WEEK_HOLDS,
    rest: 0,
  });
  const current = SESSIONS[step]!;
  return (
    <GlassCard
      ref={ref}
      className={className ? `dp-week ${className}` : "dp-week"}
      example
      label="Your week at the club"
    >
      <ol aria-hidden="true" className="dp-week__days">
        {WEEK.map((day, index) => (
          <li
            data-has={
              SESSIONS.some((session) => session.day === index) ? "" : undefined
            }
            data-on={current.day === index ? "" : undefined}
            key={index}
          >
            {day}
          </li>
        ))}
      </ol>
      <ul className="dp-week__list">
        {SESSIONS.map((session, index) => (
          <li data-on={index === step ? "" : undefined} key={session.when}>
            <b className="td-num">{session.when}</b>
            <span>{session.what}</span>
            <span className="site-meta">{session.where}</span>
          </li>
        ))}
      </ul>
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */
/* Feedback: a coach flags the rally and says what to change           */
/* ------------------------------------------------------------------ */

const NOTES = [
  {
    rally: "Rally 9",
    mark: 28,
    note: "Good read. You were set before the serve.",
  },
  {
    rally: "Rally 14",
    mark: 61,
    note: "Platform out early. Hold the angle through contact.",
  },
  {
    rally: "Rally 22",
    mark: 84,
    note: "First step is late. Start on the server’s toss.",
  },
] as const;
const NOTE_HOLDS = [2600, 2800, 3600] as const;

export function ConceptFeedback({
  className,
}: {
  readonly className?: string;
}) {
  const { ref, step } = useStepLoop<HTMLDivElement>(NOTES.length, {
    hold: NOTE_HOLDS,
    rest: 1,
  });
  const now = NOTES[step]!;
  return (
    <GlassCard
      ref={ref}
      className={className ? `dp-notes ${className}` : "dp-notes"}
      example
      label="From Coach Dana"
      status={now.rally}
    >
      <div aria-hidden="true" className="dp-notes__line">
        {NOTES.map((note, index) => (
          <i
            data-on={index === step ? "" : undefined}
            key={note.rally}
            style={vars({ "--dp-at": `${note.mark}%` })}
          />
        ))}
      </div>
      <p className="dp-notes__text">
        <span className="dp-tick" key={now.note}>
          {now.note}
        </span>
      </p>
      <p className="site-meta">Serve receive · 3 moments flagged on film</p>
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */
/* Health: readiness, private to you                                    */
/* ------------------------------------------------------------------ */

const NIGHTS = [62, 71, 58, 80, 74, 86, 91] as const;
const HEALTH = [
  { shown: 5, readiness: 74, sleep: "7 h 05", resting: 55 },
  { shown: 6, readiness: 86, sleep: "7 h 40", resting: 53 },
  { shown: 7, readiness: 91, sleep: "8 h 10", resting: 52 },
] as const;
const HEALTH_HOLDS = [1800, 1800, 3600] as const;

export function ConceptHealth({ className }: { readonly className?: string }) {
  const { ref, step } = useStepLoop<HTMLDivElement>(HEALTH.length, {
    hold: HEALTH_HOLDS,
  });
  const now = HEALTH[step]!;
  return (
    <GlassCard
      ref={ref}
      className={className ? `dp-health ${className}` : "dp-health"}
      example
      label="Readiness"
      status="Private to you"
    >
      <div className="dp-health__top">
        <p className="dp-health__score td-num">
          <span className="dp-tick" key={now.readiness}>
            {now.readiness}
          </span>
        </p>
        <ul aria-hidden="true" className="dp-bars">
          {NIGHTS.map((night, index) => (
            <li
              data-on={index < now.shown ? "" : undefined}
              key={index}
              style={vars({ "--dp-h": `${night}%` })}
            />
          ))}
        </ul>
      </div>
      <dl className="site-film__legend">
        <div>
          <dt>Time asleep</dt>
          <dd className="td-num">{now.sleep}</dd>
        </div>
        <div>
          <dt>Resting heart rate</dt>
          <dd className="td-num">{now.resting}</dd>
        </div>
      </dl>
    </GlassCard>
  );
}
