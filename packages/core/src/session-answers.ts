/**
 * "I'm in" and "Can't make it": the words the web, the Player app and Duna
 * HQ share for an answer to a practice or a match, so a coach reads exactly
 * what the player picked. The states are the API's
 * (`trainingPrograms.coming`): `ask-again` is an answer given before the
 * session moved, which no longer counts.
 */
export type SessionAnswerState = "in" | "out" | "waiting" | "ask-again";
export type SessionOutReason =
  "ill" | "injured" | "school" | "family" | "travel" | "other";

export const SESSION_OUT_REASONS: readonly {
  readonly value: SessionOutReason;
  readonly label: string;
}[] = [
  { value: "ill", label: "Not feeling well" },
  { value: "injured", label: "Injured" },
  { value: "school", label: "School or homework" },
  { value: "family", label: "Family plans" },
  { value: "travel", label: "Travel or a ride" },
  { value: "other", label: "Something else" },
];

export function sessionOutReasonLabel(reason: SessionOutReason): string {
  return (
    SESSION_OUT_REASONS.find((item) => item.value === reason)?.label ??
    "Something else"
  );
}

/** One person's answer, said to them ("You're in") or about them. */
export function sessionAnswerWords(person: {
  readonly state: SessionAnswerState;
  readonly self: boolean;
}): string {
  switch (person.state) {
    case "in":
      return person.self ? "You’re in" : "In";
    case "out":
      return person.self ? "You can’t make it" : "Can’t make it";
    case "ask-again":
      return "The time changed, answer again";
    case "waiting":
      return "Not answered yet";
  }
}

/** Only the people a page is about: a junior acted for, or everyone. */
export function sessionsFor<
  P extends { readonly personId: string },
  S extends { readonly people: readonly P[] },
>(sessions: readonly S[], personId: string | null | undefined): S[] {
  if (!personId) return [...sessions];
  return sessions.flatMap((session) => {
    const people = session.people.filter(
      (person) => person.personId === personId,
    );
    return people.length ? [{ ...session, people }] : [];
  });
}

/** How many sessions that go ahead still wait for an answer. */
export function sessionsWaiting(
  sessions: readonly {
    readonly cancelledReason?: string;
    readonly people: readonly { readonly state: SessionAnswerState }[];
  }[],
): number {
  return sessions.filter(
    (session) =>
      !session.cancelledReason &&
      session.people.some(
        (person) => person.state === "waiting" || person.state === "ask-again",
      ),
  ).length;
}
