/**
 * The one headline of Find a game: the result in words, from what the
 * search really found ("6 games this week near Manhattan Beach Pier").
 * Pure, so the server renders it and the tests pin every phrase. Numbers
 * come back as their own parts: the page sets them in tabular Geist, never
 * in the headline face.
 */
import type { DiscoverResults, ResultKind } from "./results";
import { type DiscoverState, DAYPARTS, formatIsoDate } from "./search-state";

export type HeadlinePart = string | { readonly count: number };

function plural(count: number, one: string, many: string) {
  return count === 1 ? one : many;
}

/** "tonight", "this week, in the evenings", "on Dec 3"; empty for any time. */
export function whenPhrase(state: Pick<DiscoverState, "when" | "time">) {
  const part = state.time
    ? DAYPARTS.find((item) => item.id === state.time)!.label.toLowerCase()
    : null;
  const { when } = state;
  if (when.kind === "dates") {
    const days =
      when.from === when.to
        ? `on ${formatIsoDate(when.from)}`
        : `from ${formatIsoDate(when.from)} to ${formatIsoDate(when.to)}`;
    return part ? `${days}, in the ${part}` : days;
  }
  switch (when.preset) {
    case "any":
      return part ? `in the ${part}` : "";
    case "today":
      return part ? `this ${part}` : "today";
    case "tonight":
      return "tonight";
    case "tomorrow":
      return part ? `tomorrow ${part}` : "tomorrow";
    case "weekend":
      return part ? `this weekend, in the ${part}s` : "this weekend";
    case "week":
      return part ? `this week, in the ${part}s` : "this week";
  }
}

/** "near Manhattan Beach Pier", "near you", "on Duna". */
export function wherePhrase(
  state: Pick<DiscoverState, "where">,
  results: Pick<DiscoverResults, "whereText">,
) {
  switch (state.where.kind) {
    case "anywhere":
      return "on Duna";
    case "near-me":
      return "near you";
    default:
      return `near ${results.whereText}`;
  }
}

const PLACE_WORDS: Partial<Record<ResultKind, readonly [string, string]>> = {
  court: ["place to play", "places to play"],
  club: ["club", "clubs"],
  coach: ["coach", "coaches"],
  pro: ["pro", "pros"],
};

function joinParts(groups: HeadlinePart[][]): HeadlinePart[] {
  const out: HeadlinePart[] = [];
  groups.forEach((group, index) => {
    if (index > 0) out.push(index === groups.length - 1 ? " and " : ", ");
    out.push(...group);
  });
  return out;
}

/**
 * The headline as parts. Games lead when there are any; with none, the
 * courts, clubs and coaches found; with nothing, an honest "No games".
 */
export function resultHeadline(
  state: DiscoverState,
  results: DiscoverResults,
): HeadlinePart[] {
  const when = whenPhrase(state);
  const where = wherePhrase(state, results);
  const tail = [when, where].filter(Boolean).join(" ");
  const games = results.days.reduce((sum, day) => sum + day.rows.length, 0);
  if (games > 0) {
    return [{ count: games }, ` ${plural(games, "game", "games")} ${tail}`];
  }
  // Places have no time: with a time asked for, the honest answer is games.
  if (results.places.length > 0 && !when) {
    const counts = new Map<string, { count: number; words: string[] }>();
    for (const row of results.places) {
      const words = PLACE_WORDS[row.kind] ?? ["listing", "listings"];
      const key = words[0];
      const entry = counts.get(key) ?? { count: 0, words: [...words] };
      entry.count += 1;
      counts.set(key, entry);
    }
    const groups = [...counts.values()].map(({ count, words }) => [
      { count } as HeadlinePart,
      ` ${plural(count, words[0]!, words[1]!)}`,
    ]);
    return [...joinParts(groups), ` ${where}`];
  }
  return [`No games ${tail}`];
}

/** The same headline as plain words (titles, tests). */
export function headlineText(parts: readonly HeadlinePart[]) {
  return parts
    .map((part) => (typeof part === "string" ? part : String(part.count)))
    .join("");
}
