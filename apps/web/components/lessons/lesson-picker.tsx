"use client";

/**
 * Choosing the coach, day and time of a paid lesson on the web (PAY-FOLLOW,
 * Tideline 5). One page, three choices in order, each narrowing the next;
 * every coach, day and time is the server's. The button is never silently
 * off: it names the choice still missing and a tap leads to it. Booking
 * ends on the booking, with add to calendar and directions.
 */
import type { LessonBooking, LessonToSchedule } from "@duna/api";
import {
  ANY_COACH,
  lessonButton,
  lessonCoaches,
  lessonDayLabel,
  lessonDays,
  lessonSummary,
  lessonTimeLabel,
  lessonTimesOn,
  reconcileLessonSelection,
  requestedCoach,
  type LessonSelection,
  type LessonStep,
} from "@duna/tideline-core/lesson-times";
import {
  Button,
  EmptyState,
  Notice,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import { useState, useTransition } from "react";
import {
  lessonTimesAction,
  scheduleLessonAction,
} from "@/app/(next)/(app)/app/lessons/[orderId]/actions";
import {
  calendarHref,
  directionsHref,
} from "@/components/checkout/confirmation-links";
import { PurchaseConfirmation } from "@/components/checkout/purchase-confirmation";

type Target = Exclude<LessonStep, "confirm">;

function Option({
  selected,
  onSelect,
  label,
  note,
  testId,
}: {
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly label: string;
  readonly note?: string;
  readonly testId?: string;
}) {
  return (
    <button
      aria-checked={selected}
      className="ls-option"
      data-selected={selected ? "" : undefined}
      data-testid={testId}
      onClick={onSelect}
      role="radio"
      type="button"
    >
      <span className="ls-option__label">{label}</span>
      {note ? <span className="ls-option__note">{note}</span> : null}
    </button>
  );
}

export function LessonPicker({
  initial,
  venue,
}: {
  readonly initial: LessonToSchedule;
  readonly venue?: {
    readonly name: string;
    readonly latitude?: number;
    readonly longitude?: number;
    readonly addressLine1?: string;
    readonly locality?: string;
  };
}) {
  const [lesson, setLesson] = useState(initial);
  const coaches = lesson.chooseCoach
    ? lessonCoaches({ coaches: lesson.coaches, times: lesson.times })
    : [];
  const [selection, setSelection] = useState<LessonSelection>(
    coaches.length > 0 ? {} : { coach: ANY_COACH },
  );
  const [pointed, setPointed] = useState<{
    readonly target: Target;
    readonly nonce: number;
  }>();
  const [booked, setBooked] = useState<LessonBooking | undefined>(
    initial.booking,
  );
  const [notice, setNotice] = useState<string>();
  const [isPending, startTransition] = useTransition();
  const clubHref = `/clubs/${lesson.organizationSlug}`;

  if (booked) {
    const directions = venue ? directionsHref(venue) : undefined;
    return (
      <PurchaseConfirmation
        confirmation={{
          heading: "You're booked",
          lines: [
            `${lesson.title} · ${lessonSummary({
              time: booked,
              coachName: booked.coachNames.join(" and ") || undefined,
            })}`,
            [
              `${lesson.durationMinutes} min`,
              venue?.name,
              lesson.organizationName,
            ]
              .filter(Boolean)
              .join(" · "),
          ],
          next: {
            kind: "booking",
            label: "Add to calendar",
            startsAt: booked.startsAt,
            endsAt: booked.endsAt,
          },
        }}
        nextDownload="lesson.ics"
        nextHref={calendarHref({
          uid: booked.occurrenceId,
          title: `${lesson.title} · ${lesson.organizationName}`,
          startsAt: booked.startsAt,
          endsAt: booked.endsAt,
          location: venue?.name,
        })}
        secondary={[
          ...(directions
            ? [{ label: "Directions", href: directions, external: true }]
            : []),
          { label: "Your bookings", href: "/app/play" },
          { label: `Back to ${lesson.organizationName}`, href: clubHref },
        ]}
      />
    );
  }

  if (lesson.mode !== "pick" || lesson.times.length === 0) {
    return (
      <EmptyState
        actions={
          <Button href={clubHref} variant="primary">
            Back to {lesson.organizationName}
          </Button>
        }
        description={
          lesson.mode === "pick"
            ? `${lesson.title} stays paid. New times appear here as coaches open them.`
            : `${lesson.title} is paid. ${lesson.organizationName} arranges lesson times directly, so there is nothing to pick here.`
        }
        icon="schedule"
        title={
          lesson.mode === "pick"
            ? "No open times in the next three weeks"
            : `${lesson.organizationName} confirms the time with you`
        }
      />
    );
  }

  const days = lessonDays(lesson.times, selection.coach);
  const times = lessonTimesOn(lesson.times, selection);
  const chosen = lesson.times.find(
    (time) => time.startsAt === selection.startsAt,
  );
  const button = lessonButton(selection);
  const coachName =
    selection.coach && selection.coach !== ANY_COACH
      ? coaches.find((coach) => coach.personId === selection.coach)?.displayName
      : undefined;
  const choose = (next: LessonSelection) => {
    setNotice(undefined);
    setSelection(reconcileLessonSelection(lesson.times, next));
  };
  const step = (target: Target) => ({
    id: `lesson-${target}`,
    "data-pointed":
      pointed?.target === target && button.target === target ? "" : undefined,
    tabIndex: -1,
  });
  const needed = (target: Target) =>
    pointed?.target === target && button.target === target ? (
      <p className="ck-needed" role="alert">
        {button.label}
      </p>
    ) : null;
  const numbered = coaches.length > 0 ? ["1", "2", "3"] : ["", "1", "2"];

  const book = () => {
    if (!button.ready || !selection.startsAt) {
      if (button.target) {
        setPointed({ target: button.target, nonce: Date.now() });
        const target = document.getElementById(`lesson-${button.target}`);
        target?.scrollIntoView({ block: "center", behavior: "smooth" });
        target?.focus({ preventScroll: true });
      }
      return;
    }
    const startsAt = selection.startsAt;
    setNotice(undefined);
    startTransition(async () => {
      const result = await scheduleLessonAction({
        orderId: lesson.orderId,
        startsAt,
        coachPersonId: requestedCoach(selection),
      });
      if (result.ok) {
        setBooked(result.booking);
        return;
      }
      setNotice(
        result.message ||
          `That did not book. Nothing changed; try again. Reference ${result.reference ?? ""}`,
      );
      // A time that was just taken is no longer offered or selected.
      const fresh = await lessonTimesAction(lesson.orderId);
      if (fresh.ok) {
        setLesson(fresh.lesson);
        if (fresh.lesson.booking) setBooked(fresh.lesson.booking);
        setSelection((current) =>
          reconcileLessonSelection(fresh.lesson.times, current),
        );
      }
    });
  };

  return (
    <div className="ls" data-testid="lesson-picker">
      <Surface as="header" className="ls-head td-rise" variant="night-court">
        <SectionHeadline level={1}>Pick a time</SectionHeadline>
        <p>
          {lesson.title} at {lesson.organizationName}, {lesson.durationMinutes}{" "}
          min. Already paid: booking a time takes nothing more.
        </p>
      </Surface>

      {coaches.length > 0 ? (
        <section className="ls-step ck-required" {...step("coach")}>
          <h2 className="ls-step__title">{numbered[0]} · Coach</h2>
          <div aria-label="Coach" className="ls-list" role="radiogroup">
            <Option
              label="Any coach"
              note="The club assigns a coach who is free at your time"
              onSelect={() => choose({ ...selection, coach: ANY_COACH })}
              selected={selection.coach === ANY_COACH}
              testId="lesson-coach-any"
            />
            {coaches.map((coach) => (
              <Option
                key={coach.personId}
                label={coach.displayName}
                note={`${coach.openTimes} open time${coach.openTimes === 1 ? "" : "s"}`}
                onSelect={() => choose({ ...selection, coach: coach.personId })}
                selected={selection.coach === coach.personId}
                testId="lesson-coach"
              />
            ))}
          </div>
          {needed("coach")}
        </section>
      ) : null}

      {selection.coach ? (
        <section className="ls-step ck-required td-rise" {...step("day")}>
          <h2 className="ls-step__title">{numbered[1]} · Day</h2>
          <div aria-label="Day" className="ls-pills" role="radiogroup">
            {days.map((day) => (
              <Option
                key={day.localDate}
                label={lessonDayLabel(day.localDate)}
                onSelect={() =>
                  choose({ coach: selection.coach, localDate: day.localDate })
                }
                selected={selection.localDate === day.localDate}
                testId="lesson-day"
              />
            ))}
          </div>
          {needed("day")}
        </section>
      ) : null}

      {selection.localDate ? (
        <section className="ls-step ck-required td-rise" {...step("time")}>
          <h2 className="ls-step__title">{numbered[2]} · Time</h2>
          <p className="ls-step__hint">
            Times at the club ({lesson.timezone.replaceAll("_", " ")})
          </p>
          <div aria-label="Time" className="ls-pills" role="radiogroup">
            {times.map((time) => (
              <Option
                key={time.startsAt}
                label={lessonTimeLabel(time.localTime)}
                onSelect={() =>
                  choose({ ...selection, startsAt: time.startsAt })
                }
                selected={selection.startsAt === time.startsAt}
                testId="lesson-time"
              />
            ))}
          </div>
          {needed("time")}
        </section>
      ) : null}

      <section className="ls-step ls-confirm">
        {chosen ? (
          <p className="ls-summary" data-testid="lesson-summary">
            <strong>{lesson.title}</strong>
            <span>{lessonSummary({ time: chosen, coachName })}</span>
          </p>
        ) : null}
        {notice ? (
          <Notice role="alert" tone="warning">
            {notice}
          </Notice>
        ) : null}
        <Button
          block
          data-agent-confirm={
            chosen
              ? `Books ${lesson.title} on ${lessonSummary({ time: chosen, coachName })}`
              : undefined
          }
          data-testid="lesson-book"
          loading={isPending}
          onClick={book}
          size="lg"
          variant="primary"
        >
          {isPending ? "Booking…" : button.label}
        </Button>
      </section>
    </div>
  );
}
