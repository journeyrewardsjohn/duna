/**
 * "Who's coming" in Duna Pro: the words and the Lock Screen state for one
 * session's arrivals. Pure. The counts and the order come from the server
 * (`operator.arrival.whoIsComing`); this file never sees a position.
 */
import type { WhoIsComing } from "@duna/api";
import { arrivalActivityUpdateDue } from "@duna/core";

export type ComingPerson = WhoIsComing["people"][number];

/** What a row says on the right: "Here", "10 min", or a quiet dash. */
export function comingTrailing(person: ComingPerson): string {
  if (person.state === "here") return "Here";
  if (person.state === "on-the-way") return `${person.etaMinutes ?? "?"} min`;
  return "—";
}

/** What a row says under the name. */
export function comingNote(person: ComingPerson): string {
  switch (person.state) {
    case "here":
      return person.checkedIn
        ? "Checked in"
        : "At the club, not checked in yet";
    case "on-the-way":
      return "On the way";
    case "no-signal":
      return "Sharing is on; nothing yet";
    case "not-sharing":
      return "Not sharing";
  }
}

export function comingTone(
  person: ComingPerson,
): "positive" | "text" | "text-3" {
  return person.state === "here"
    ? "positive"
    : person.state === "on-the-way"
      ? "text"
      : "text-3";
}

/** VoiceOver reads one sentence per person. */
export function comingLabel(person: ComingPerson): string {
  const eta =
    person.state === "on-the-way" && person.etaMinutes
      ? `, about ${person.etaMinutes} minutes away`
      : "";
  return `${person.displayName}. ${comingNote(person)}${eta}`;
}

/**
 * How many rows to show before "Show everyone": a large group leads with
 * the summary and the people still to come; the rest are a tap away.
 */
export function comingPreview(board: WhoIsComing): {
  readonly rows: readonly ComingPerson[];
  readonly hidden: number;
} {
  if (!board.summary.large) return { rows: board.people, hidden: 0 };
  const coming = board.people.filter((person) => person.state === "on-the-way");
  const rows = (coming.length > 0 ? coming : board.people).slice(0, 5);
  return { rows, hidden: board.people.length - rows.length };
}

/** The Lock Screen summary for the coach's next session. */
export function comingActivity(board: WhoIsComing) {
  const [first, second] = board.people.filter(
    (person) => person.state === "on-the-way",
  );
  const status = (person?: ComingPerson) =>
    person ? (person.state === "here" ? "arrived" : "on-time") : undefined;
  return {
    subjectId: board.target.id,
    kind: "coach" as const,
    title: board.title,
    subtitle: board.placeName ?? "Who's coming",
    status: `${board.summary.here} of ${board.summary.total} here`,
    startsAt: board.startsAt,
    phase: "prepare" as const,
    ...(board.placeName ? { venueName: board.placeName } : {}),
    rosterSummary: board.summary.line,
    playerOneName: first?.displayName,
    playerOneEtaMinutes: first?.etaMinutes,
    playerOneStatus: status(first),
    playerTwoName: second?.displayName,
    playerTwoEtaMinutes: second?.etaMinutes,
    playerTwoStatus: status(second),
  };
}

export interface ActivitySent {
  readonly here: number;
  readonly nextMinutes?: number;
  readonly sentAt: number;
}

/**
 * Whether to update the Lock Screen from the app: when the number here or
 * the next arrival changed, and not within a minute of the last update.
 */
export function comingActivityDue(
  last: ActivitySent | undefined,
  board: WhoIsComing,
  now: number,
): ActivitySent | undefined {
  const next = {
    here: board.summary.here,
    nextMinutes: board.summary.nextMinutes,
  };
  return arrivalActivityUpdateDue({ last, next, now })
    ? { ...next, sentAt: now }
    : undefined;
}
