/**
 * Ask Duna as pure logic: the questions offered from the day's own context,
 * the question kept on the phone while it is being typed, the history sent
 * with a question, and where a proposed change stands. No React, no network.
 *
 * A proposed change is never run from here: the screen sends it only when a
 * person taps Approve on that exact change.
 */

export interface AskTurn {
  readonly id: string;
  readonly role: "assistant" | "user";
  readonly body: string;
}

export interface DayEntry {
  readonly id: string;
  readonly title: string;
  readonly startsAt: string;
  readonly endsAt?: string;
  readonly participantCount?: number;
}

const HISTORY_TURNS = 8;
export const SUGGESTION_LIMIT = 4;

export const draftKey = (organizationId: string) =>
  `duna-pro-ask-draft-${organizationId}`;

/** The stored question, or "" when there is none or it cannot be read. */
export function parseDraft(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    const value = JSON.parse(raw) as { version?: unknown; text?: unknown };
    return value?.version === 1 && typeof value.text === "string"
      ? value.text
      : "";
  } catch {
    return "";
  }
}

export function serializeDraft(text: string): string {
  return JSON.stringify({ version: 1, text });
}

/** The last turns, oldest first, as the service receives them. */
export function historyFor(
  turns: readonly AskTurn[],
): readonly { role: "assistant" | "user"; body: string }[] {
  return turns.slice(-HISTORY_TURNS).map(({ role, body }) => ({ role, body }));
}

const sameDay = (left: Date, right: Date) =>
  left.toDateString() === right.toDateString();

const timeWords = (date: Date) =>
  date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/**
 * Questions from today's schedule: what is next, what is on now, the rest
 * of the day, and tomorrow when today is done. They name real sessions and
 * never a figure. With nothing scheduled they ask about the week.
 */
export function daySuggestions(
  entries: readonly DayEntry[],
  now: Date,
): readonly string[] {
  const today = entries
    .map((entry) => ({ entry, starts: new Date(entry.startsAt) }))
    .filter(({ starts }) => !Number.isNaN(starts.getTime()))
    .filter(({ starts }) => sameDay(starts, now))
    .sort((left, right) => left.starts.getTime() - right.starts.getTime());
  const current = today.find(({ entry, starts }) => {
    const ends = entry.endsAt ? new Date(entry.endsAt) : undefined;
    return (
      starts.getTime() <= now.getTime() &&
      ends !== undefined &&
      ends.getTime() > now.getTime()
    );
  });
  const next = today.find(({ starts }) => starts.getTime() > now.getTime());
  const out: string[] = [];
  if (current) out.push(`Who has not checked in for ${current.entry.title}?`);
  if (next)
    out.push(
      `What should I know before ${next.entry.title} at ${timeWords(next.starts)}?`,
    );
  if (today.length > 1)
    out.push("Is anything on today's schedule in conflict?");
  if (today.length > 0)
    out.push("Draft a reminder for the people coming today.");
  else out.push("What does my week look like?");
  if (!next) out.push("What is first on tomorrow's schedule?");
  out.push("Where could another coach help most this week?");
  return [...new Set(out)].slice(0, SUGGESTION_LIMIT);
}

/** Duna's suggestions when it sent some, otherwise the day's own. */
export function mergeSuggestions(
  fromDuna: readonly string[] | undefined,
  fromDay: readonly string[],
): readonly string[] {
  const clean = (fromDuna ?? [])
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return [...new Set(clean.length > 0 ? clean : fromDay)].slice(
    0,
    SUGGESTION_LIMIT,
  );
}

export type ProposalState =
  "open" | "running" | "applied" | "planned" | "failed" | "expired";

/** Where a proposed change stands, given what happened and the time. */
export function proposalState(
  outcome: "applied" | "approved-plan" | "failed" | "running" | undefined,
  expiresAt: string,
  now: Date,
): ProposalState {
  if (outcome === "running") return "running";
  if (outcome === "applied") return "applied";
  if (outcome === "approved-plan") return "planned";
  const expires = new Date(expiresAt).getTime();
  if (!Number.isNaN(expires) && expires <= now.getTime()) return "expired";
  return outcome === "failed" ? "failed" : "open";
}

/** Whether a tap may run the change now. */
export function canApprove(state: ProposalState): boolean {
  return state === "open" || state === "failed";
}

export function proposalWords(state: ProposalState, expiresAt: string): string {
  switch (state) {
    case "running":
      return "Making the change";
    case "applied":
      return "Done";
    case "planned":
      return "Approved. Duna will carry it out.";
    case "expired":
      return "This expired. Ask again to get a fresh one.";
    case "failed":
      return "Nothing was changed. You can try again.";
    default:
      return `Nothing happens until you approve. Open until ${timeWords(new Date(expiresAt))}.`;
  }
}
