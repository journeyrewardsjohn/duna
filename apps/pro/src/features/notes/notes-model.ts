/**
 * Session notes as pure logic: the draft a coach types or speaks, how it is
 * kept on the phone so a rotation, a trip to another app or a failed save
 * never loses it, the short summary, the roster names a transcript mentions,
 * and what stops a save. No React, no network, no storage calls.
 */
export type Visibility = "private" | "player";

export interface NoteDraft {
  readonly transcript: string;
  readonly summary: string;
  readonly subject: string;
  readonly visibility: Visibility;
  /** People chosen by hand (people named in the transcript are added). */
  readonly selectedIds: readonly string[];
  /** Whether any of the transcript came from the microphone. */
  readonly recorded: boolean;
}

export interface Attendee {
  readonly personId: string;
  readonly displayName: string;
}

export function emptyDraft(initialPersonId?: string): NoteDraft {
  return {
    transcript: "",
    summary: "",
    subject: "",
    visibility: "private",
    selectedIds: initialPersonId ? [initialPersonId] : [],
    recorded: false,
  };
}

/** Whether the draft holds words worth keeping. */
export function hasWords(draft: NoteDraft): boolean {
  return Boolean(
    draft.transcript.trim() || draft.summary.trim() || draft.subject.trim(),
  );
}

export const draftKey = (sessionId: string) =>
  `duna-pro-note-draft-${sessionId}`;

interface StoredDraft extends NoteDraft {
  readonly version: 1;
  readonly savedAt: string;
}

export function serializeDraft(draft: NoteDraft, now: Date): string {
  const stored: StoredDraft = {
    ...draft,
    version: 1,
    savedAt: now.toISOString(),
  };
  return JSON.stringify(stored);
}

/** A stored draft, or null when there is none or it cannot be read. */
export function parseDraft(raw: string | null | undefined): NoteDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredDraft> | null;
    if (!value || value.version !== 1) return null;
    const text = (item: unknown) => (typeof item === "string" ? item : "");
    const draft: NoteDraft = {
      transcript: text(value.transcript),
      summary: text(value.summary),
      subject: text(value.subject),
      visibility: value.visibility === "player" ? "player" : "private",
      selectedIds: Array.isArray(value.selectedIds)
        ? value.selectedIds.filter((id): id is string => typeof id === "string")
        : [],
      recorded: value.recorded === true,
    };
    return hasWords(draft) ? draft : null;
  } catch {
    return null;
  }
}

/** The first few sentences, as a starting summary a coach then edits. */
export function summarize(value: string): string {
  const transcript = value.replace(/\s+/g, " ").trim();
  if (!transcript) return "";
  const selected = transcript
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean)
    .slice(0, 4)
    .join(" ");
  return selected.length <= 650
    ? selected
    : `${selected.slice(0, 647).trimEnd()}…`;
}

/**
 * Roster people a transcript names: a full name, or a first name that only
 * one person on the roster has.
 */
export function detectedPeople(
  transcript: string,
  attendees: readonly Attendee[],
): ReadonlySet<string> {
  const text = transcript.toLocaleLowerCase();
  const firstNameCounts = new Map<string, number>();
  for (const person of attendees) {
    const first = person.displayName.trim().split(/\s+/)[0]?.toLowerCase();
    if (first)
      firstNameCounts.set(first, (firstNameCounts.get(first) ?? 0) + 1);
  }
  return new Set(
    attendees
      .filter((person) => {
        const name = person.displayName.trim().toLowerCase();
        const first = name.split(/\s+/)[0];
        if (name.length > 1 && text.includes(name)) return true;
        return Boolean(
          first &&
          first.length > 2 &&
          firstNameCounts.get(first) === 1 &&
          new RegExp(
            `\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
            "i",
          ).test(text),
        );
      })
      .map((person) => person.personId),
  );
}

/** Words already written, then what the microphone has heard since. */
export function joinSpoken(before: string, segments: Iterable<string>): string {
  const spoken = [...segments].filter(Boolean).join(" ").trim();
  return [before.trim(), spoken].filter(Boolean).join(" ");
}

export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Minutes and seconds in words, for VoiceOver. */
export function clockWords(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const part = (count: number, word: string) =>
    `${count} ${word}${count === 1 ? "" : "s"}`;
  return minutes
    ? `${part(minutes, "minute")} ${part(rest, "second")}`
    : part(rest, "second");
}

export type SaveIssue = "empty" | "no-recipient";

export function saveIssue(
  draft: NoteDraft,
  recipientCount: number,
): SaveIssue | undefined {
  if (!draft.transcript.trim() && !draft.summary.trim()) return "empty";
  if (draft.visibility === "player" && recipientCount === 0)
    return "no-recipient";
  return undefined;
}

/** What `operator.createSessionNote` receives. */
export function noteInput(
  sessionId: string,
  draft: NoteDraft,
  recipientIds: readonly string[],
  idempotencyKey: string,
) {
  const transcript = draft.transcript.trim();
  const summary = (draft.summary.trim() || summarize(transcript)).trim();
  return {
    sessionId,
    subject: draft.subject.trim() || undefined,
    visibility: draft.visibility,
    source: draft.recorded ? ("livekit-voice" as const) : ("typed" as const),
    transcript: transcript || undefined,
    summary: summary || undefined,
    recipientPersonIds: [...recipientIds],
    idempotencyKey,
  };
}

/** "Maya, Jordan and 2 more": who a shared note goes to. */
export function namesLine(names: readonly string[]): string {
  if (names.length <= 3) {
    if (names.length <= 1) return names[0] ?? "";
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}
