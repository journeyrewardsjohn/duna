"use client";

import {
  GOVERNING_BODIES,
  NCAA_DIVISIONS,
  RECRUITING_PROGRAMS,
  schoolYearOf,
  type GoverningBody,
  type NcaaDivision,
  type RecruitingAction,
  type RecruitingActionStatus,
  type RecruitingPeriod,
  type RecruitingProgram,
  type RecruitingRulebook,
} from "@duna/core/recruiting";
import { useState } from "react";
import { Icon } from "../base/icons";
import { Field } from "../field/field";
import { useAction } from "../interactions/kit-hooks";
import { Select } from "../select/select";
import { Notice } from "../surfaces/surfaces";
import { ContactActions } from "./contact-actions";
import { calendarDay, recruitingPeriods } from "./recruiting-core";
import { type SeasonMilestone, SeasonTimeline } from "./season-timeline";

export interface RulesQuestion {
  readonly program: RecruitingProgram;
  readonly body: GoverningBody;
  readonly division?: NcaaDivision;
  readonly gradYear?: number;
}
export interface RulesAnswer {
  readonly rulebook?: RecruitingRulebook;
  /** The season after it, once its dates are approved. */
  readonly upcoming?: RecruitingRulebook;
  readonly on: string;
  readonly gradYear?: number;
  readonly schoolYear?: string;
  readonly actions: readonly RecruitingActionStatus[];
  readonly period?: RecruitingPeriod;
  readonly next?: { readonly date: string; readonly period?: RecruitingPeriod };
  readonly checkedAt?: string;
  readonly changePending: boolean;
  readonly overdue: boolean;
}

const levels = [
  ...NCAA_DIVISIONS.map((division) => ({
    value: `ncaa:${division}`,
    label: `NCAA Division ${division}`,
  })),
  ...GOVERNING_BODIES.filter((body) => body.value !== "ncaa").map((body) => ({
    value: body.value,
    label: body.value === "other" ? "Another association" : body.label,
  })),
];

/** What opens for this class and when, one line per day. */
function milestonesOf(answer: RulesAnswer): SeasonMilestone[] {
  const days = new Map<string, string[]>();
  for (const item of answer.actions) {
    if (item.state !== "closed" || item.because !== "class") continue;
    if (!item.opensOn) continue;
    const words = milestoneWords[item.action];
    days.set(item.opensOn, [
      ...new Set([...(days.get(item.opensOn) ?? []), words]),
    ]);
  }
  return [...days].map(([date, words]) => {
    const list =
      words.length > 1
        ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`
        : words[0]!;
    return { date, label: `${list[0]!.toUpperCase()}${list.slice(1)} open` };
  });
}
const milestoneWords: Record<RecruitingAction, string> = {
  materials: "recruiting mail",
  messages: "messages",
  calls: "calls",
  club: "talks with the club",
  evaluate: "watching off campus",
  "off-campus": "talks off campus",
  "unofficial-visit": "unofficial visits",
  "official-visit": "official visits",
};

export interface RulesExplorerProps {
  question: RulesQuestion;
  answer: RulesAnswer;
  /** Asks for other rules. Throws with words when it can't. */
  ask: (question: RulesQuestion) => Promise<RulesAnswer>;
  /** Classes to offer, first year first. */
  gradYears: readonly number[];
}

/**
 * "When may a coach contact me?": pick a program, a level and a class, and
 * read what is open today, what opens when, and the season's calendar, with
 * the document each answer came from.
 */
export function RulesExplorer({
  question: first,
  answer: firstAnswer,
  ask,
  gradYears,
}: RulesExplorerProps) {
  const [question, setQuestion] = useState(first);
  const [answer, setAnswer] = useState(firstAnswer);
  const asking = useAction(
    async (_context: { idempotencyKey: string }, next: RulesQuestion) => ({
      next,
      answer: await ask(next),
    }),
    {
      messages: {
        error: "Could not load those dates. The last answer is still shown.",
      },
      onSuccess: (result: { next: RulesQuestion; answer: RulesAnswer }) => {
        setQuestion(result.next);
        setAnswer(result.answer);
      },
    },
  );
  const change = (part: Partial<RulesQuestion>) =>
    void asking.run({ ...question, ...part });
  const { rulebook, period, next } = answer;
  const open = answer.actions.filter((item) => item.state === "open").length;

  return (
    <div
      aria-busy={asking.showPending || undefined}
      className="td-rules"
      data-pending={asking.showPending || undefined}
    >
      <div className="td-rules__ask">
        <Field confirm={false} label="Program">
          <Select
            onValueChange={(value) =>
              value && change({ program: value as RecruitingProgram })
            }
            options={RECRUITING_PROGRAMS.map(({ value, label }) => ({
              value,
              label,
            }))}
            value={question.program}
          />
        </Field>
        <Field confirm={false} label="Level">
          <Select
            onValueChange={(value) => {
              if (!value) return;
              const [body, division] = value.split(":");
              change({
                body: body as GoverningBody,
                division: division as NcaaDivision | undefined,
              });
            }}
            options={levels}
            value={
              question.division
                ? `${question.body}:${question.division}`
                : question.body
            }
          />
        </Field>
        <Field confirm={false} label="High school class">
          <Select
            onValueChange={(value) =>
              value && change({ gradYear: Number(value) })
            }
            options={gradYears.map((year) => ({
              value: String(year),
              label: `Class of ${year} (${schoolYearOf(year, new Date(`${answer.on}T12:00:00Z`))})`,
            }))}
            value={question.gradYear ? String(question.gradYear) : null}
          />
        </Field>
      </div>

      <div aria-live="polite" className="td-rules__answer">
        {rulebook ? (
          <>
            <div className="td-rules__now">
              <p className="td-rules__headline">
                {open === answer.actions.length
                  ? "Everything is open today"
                  : open === 0
                    ? "Nothing is open yet"
                    : `${open} of ${answer.actions.length} kinds of contact are open today`}
              </p>
              <p className="td-rules__line">
                {period
                  ? `${recruitingPeriods[period.kind].label} today. ${recruitingPeriods[period.kind].means}${period.note ? ` ${period.note}` : ""}`
                  : rulebook.calendar === "none"
                    ? "This level has no recruiting calendar, so only the class dates count."
                    : rulebook.calendar === "not-found"
                      ? "Duna could not find this season's calendar. Ask compliance before going anywhere."
                      : "No special period today."}
                {next
                  ? ` Next change: ${calendarDay(next.date)}${next.period ? `, ${recruitingPeriods[next.period.kind].label.toLowerCase()}` : ""}.`
                  : ""}
              </p>
            </div>
            <ContactActions actions={answer.actions} />
            {rulebook.periods.length ? (
              <SeasonTimeline
                milestones={milestonesOf(answer)}
                seasons={[rulebook, answer.upcoming].flatMap((book) =>
                  book
                    ? [
                        {
                          start: book.seasonStart,
                          end: book.seasonEnd,
                          periods: book.periods,
                        },
                      ]
                    : [],
                )}
                today={answer.on}
              />
            ) : null}
            {rulebook.notes.length ? (
              <ul className="td-rules__notes">
                {rulebook.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <Notice title="Duna has no rules for this level yet" tone="info">
            Ask the college&apos;s compliance office before making contact.
          </Notice>
        )}
        {answer.changePending || answer.overdue ? (
          <Notice
            title={
              answer.changePending
                ? "These rules may have changed"
                : "These rules are due a check"
            }
            tone="attention"
          >
            {answer.changePending
              ? "Our last check found a difference that a person at Duna is reading. Confirm dates with compliance."
              : "Confirm dates with compliance until they have been checked again."}
          </Notice>
        ) : null}
        {rulebook ? (
          <footer className="td-rules__sources">
            <p>
              {answer.checkedAt
                ? `Checked ${calendarDay(answer.checkedAt)}. `
                : ""}
              A guide for planning. The association&apos;s manual and the
              school&apos;s compliance office decide.
            </p>
            <ul>
              {rulebook.sources.map((source) => (
                <li key={source.id}>
                  <a href={source.url} rel="noreferrer" target="_blank">
                    {source.title}
                    <Icon name="chevron-right" size="sm" />
                  </a>
                  <span>
                    {source.standing === "official"
                      ? source.publisher
                      : `${source.publisher}, not the official document`}
                  </span>
                </li>
              ))}
            </ul>
          </footer>
        ) : null}
      </div>
    </div>
  );
}
