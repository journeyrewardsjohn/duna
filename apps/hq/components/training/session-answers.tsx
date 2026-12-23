/**
 * Who's coming to a practice or match: the counts, then everyone in the
 * order a coach plans with. First who can't make it and why, then who has
 * not answered, then who is in. Reasons and notes come only to people who
 * may coach (the API leaves them out for front desk).
 */
import {
  type SessionAnswerState,
  sessionAnswerWords,
  sessionOutReasonLabel,
} from "@duna/core";
import type { TrainingProgramsSessionAnswers } from "@duna/api";
import { Avatar, Chip, Icon, ListRow, RowList } from "@duna/ui/tideline";

const ORDER: Readonly<Record<SessionAnswerState, number>> = {
  out: 0,
  "ask-again": 1,
  waiting: 2,
  in: 3,
};
const TONES = {
  in: "positive",
  out: "attention",
  waiting: "neutral",
  "ask-again": "neutral",
} as const;

export function ComingAnswers({
  answers,
}: {
  readonly answers: TrainingProgramsSessionAnswers;
}) {
  const { counts } = answers;
  if (!answers.people.length)
    return (
      <p className="tr-quiet">
        Nobody is on this program yet. Athletes answer here once they are.
      </p>
    );
  const people = [...answers.people].sort(
    (a, b) =>
      ORDER[a.state] - ORDER[b.state] ||
      a.displayName.localeCompare(b.displayName),
  );
  return (
    <div className="tr-stack">
      <p className="tr-chips td-num">
        <Chip tone="positive">{`${counts.in} in`}</Chip>
        <Chip tone={counts.out ? "attention" : "neutral"}>
          {`${counts.out} can’t make it`}
        </Chip>
        <Chip>{`${counts.waiting} not answered`}</Chip>
      </p>
      <RowList className="tr-coming" density="compact" label="Who’s coming">
        {people.map((person) => (
          <ListRow
            key={person.personId}
            leading={<Avatar decorative name={person.displayName} size="sm" />}
            meta={
              [
                person.state === "ask-again"
                  ? "The time changed, so they’re asked again"
                  : undefined,
                person.reason
                  ? sessionOutReasonLabel(person.reason)
                  : undefined,
                person.note,
                person.answeredByName
                  ? `Answered by ${person.answeredByName}`
                  : undefined,
              ]
                .filter(Boolean)
                .join(" · ") || undefined
            }
            title={person.displayName}
            trailing={
              <Chip kind="status" tone={TONES[person.state]}>
                {person.state === "in" ? (
                  <Icon name="check" size="chip" />
                ) : null}
                {sessionAnswerWords({
                  state:
                    person.state === "ask-again" ? "waiting" : person.state,
                  self: false,
                })}
              </Chip>
            }
          />
        ))}
      </RowList>
    </div>
  );
}
