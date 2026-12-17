/**
 * Who is playing in film of a match that is not on Duna: two sides, each
 * with Duna players and guests by name, and an optional team or club name.
 * The server checks the same limits (packages/api/src/video-film-tags.ts).
 */

export type FilmSide = "A" | "B";

export interface FilmTaggedPerson {
  readonly id: string;
  readonly displayName: string;
}

export interface FilmSideDraft {
  readonly side: FilmSide;
  readonly label: string;
  readonly people: readonly FilmTaggedPerson[];
  readonly guests: readonly string[];
}

export type FilmTagsDraft = readonly [FilmSideDraft, FilmSideDraft];

/** At most this many people (Duna players and guests) on a side. */
export const filmSideLimit = 6;

export const emptyFilmTags: FilmTagsDraft = [
  { side: "A", label: "", people: [], guests: [] },
  { side: "B", label: "", people: [], guests: [] },
];

export function filmSideCount(side: FilmSideDraft): number {
  return side.people.length + side.guests.length;
}

export function filmTagsHasSomeone(draft: FilmTagsDraft | undefined): boolean {
  return Boolean(draft?.some((side) => filmSideCount(side) > 0));
}

/** Adds a guest by name; blank, duplicate or over-limit names change nothing. */
export function addFilmGuest(
  draft: FilmTagsDraft,
  side: FilmSide,
  name: string,
): FilmTagsDraft {
  const trimmed = name.trim().replace(/\s+/g, " ").slice(0, 120);
  return mapSide(draft, side, (current) =>
    trimmed.length === 0 ||
    filmSideCount(current) >= filmSideLimit ||
    current.guests.some(
      (guest) => guest.toLowerCase() === trimmed.toLowerCase(),
    )
      ? current
      : { ...current, guests: [...current.guests, trimmed] },
  );
}

export function removeFilmGuest(
  draft: FilmTagsDraft,
  side: FilmSide,
  index: number,
): FilmTagsDraft {
  return mapSide(draft, side, (current) => ({
    ...current,
    guests: current.guests.filter((_, position) => position !== index),
  }));
}

/**
 * Sets a side's Duna players. A player can be on one side only, so anyone
 * chosen here leaves the other side.
 */
export function setFilmPeople(
  draft: FilmTagsDraft,
  side: FilmSide,
  people: readonly FilmTaggedPerson[],
): FilmTagsDraft {
  const chosen = new Set(people.map((person) => person.id));
  return draft.map((current) => {
    if (current.side === side) {
      const room = Math.max(0, filmSideLimit - current.guests.length);
      return { ...current, people: dedupe(people).slice(0, room) };
    }
    return {
      ...current,
      people: current.people.filter((person) => !chosen.has(person.id)),
    };
  }) as unknown as FilmTagsDraft;
}

export function setFilmLabel(
  draft: FilmTagsDraft,
  side: FilmSide,
  label: string,
): FilmTagsDraft {
  return mapSide(draft, side, (current) => ({
    ...current,
    label: label.slice(0, 80),
  }));
}

/** What beginVideoUpload takes: only sides that name someone or have a name. */
export function filmTagsInput(draft: FilmTagsDraft | undefined):
  | {
      sides: {
        side: FilmSide;
        label?: string;
        personIds: string[];
        guests: string[];
      }[];
    }
  | undefined {
  if (!draft || !filmTagsHasSomeone(draft)) return undefined;
  const sides = draft
    .filter((side) => filmSideCount(side) > 0 || side.label.trim())
    .map((side) => ({
      side: side.side,
      ...(side.label.trim() ? { label: side.label.trim() } : {}),
      personIds: side.people.map((person) => person.id),
      guests: [...side.guests],
    }));
  return { sides };
}

/** A title to suggest when the person has not typed one: "Smith / Jones vs Lee / Park". */
export function suggestedFilmTitle(draft: FilmTagsDraft): string | undefined {
  const names = draft.map((side) => {
    if (side.label.trim()) return side.label.trim();
    const all = [
      ...side.people.map((person) => lastWord(person.displayName)),
      ...side.guests.map(lastWord),
    ];
    return all.join(" / ");
  });
  const [a, b] = names;
  if (a && b) return `${a} vs ${b}`;
  return a || b || undefined;
}

function lastWord(name: string): string {
  const words = name.trim().split(/\s+/);
  return words[words.length - 1] ?? name;
}

function dedupe(people: readonly FilmTaggedPerson[]): FilmTaggedPerson[] {
  const seen = new Set<string>();
  return people.filter((person) =>
    seen.has(person.id) ? false : (seen.add(person.id), true),
  );
}

function mapSide(
  draft: FilmTagsDraft,
  side: FilmSide,
  change: (current: FilmSideDraft) => FilmSideDraft,
): FilmTagsDraft {
  return draft.map((current) =>
    current.side === side ? change(current) : current,
  ) as unknown as FilmTagsDraft;
}
