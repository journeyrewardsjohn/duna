/**
 * College search for Duna Rating onboarding, over the Hipo
 * university-domains-list (see ./universities-data.ts and
 * ../../../scripts/refresh-universities.ts). Server-only: callers get at most
 * `limit` rows, never the list.
 */
import { UNIVERSITIES_TSV } from "./universities-data";

export interface University {
  readonly id: string;
  readonly name: string;
  readonly country: string;
  readonly state?: string;
}

interface Indexed extends University {
  readonly folded: string;
  readonly words: readonly string[];
  readonly domain?: string;
}

let index: readonly Indexed[] | undefined;
let byId: ReadonlyMap<string, Indexed> | undefined;

export function foldForSearch(value: string): string {
  return value
    .normalize("NFKD")
    .replaceAll(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim();
}

function load(): readonly Indexed[] {
  if (index) return index;
  const rows: Indexed[] = [];
  for (const line of UNIVERSITIES_TSV.split("\n")) {
    const [id, name, country, state, domain] = line.split("\t");
    if (!id || !name || !country) continue;
    const folded = foldForSearch(name);
    rows.push({
      id,
      name,
      country,
      ...(state ? { state } : {}),
      folded,
      words: folded.split(" "),
      ...(domain ? { domain } : {}),
    });
  }
  index = rows;
  byId = new Map(rows.map((row) => [row.id, row]));
  return rows;
}

/** The school's own web domain, for its mark. Never sent to a browser. */
export function universityDomain(id: string): string | undefined {
  load();
  return byId?.get(id)?.domain;
}

export function universityById(id: string): University | undefined {
  load();
  const row = byId?.get(id);
  return row ? strip(row) : undefined;
}

function strip(row: Indexed): University {
  return {
    id: row.id,
    name: row.name,
    country: row.country,
    ...(row.state ? { state: row.state } : {}),
  };
}

/** Levenshtein distance capped at `max` (returns max + 1 when over). */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      current.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  return previous[b.length] ?? max + 1;
}

/** How well one query token matches a name's words (lower is better). */
function tokenScore(token: string, words: readonly string[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (const word of words) {
    if (word === token) return 0;
    if (word.startsWith(token)) best = Math.min(best, 1);
    else if (token.length >= 4 && word.includes(token))
      best = Math.min(best, 3);
    else if (token.length >= 4) {
      const allowed = token.length >= 7 ? 2 : 1;
      const d = distance(token, word.slice(0, token.length + 1), allowed);
      if (d <= allowed) best = Math.min(best, 4 + d);
    }
  }
  return best;
}

/**
 * Prefix and typo-tolerant search. Every query word must match a word of the
 * name; whole-name prefix matches rank first, then the closest matches. US
 * universities come before the rest of the world at the same quality.
 */
export function searchUniversities(input: {
  readonly query: string;
  readonly limit?: number;
}): University[] {
  const limit = Math.max(1, Math.min(50, input.limit ?? 20));
  const query = foldForSearch(input.query);
  if (query.length < 2) return [];
  const tokens = query.split(" ").filter(Boolean);
  const scored: { row: Indexed; score: number }[] = [];
  for (const row of load()) {
    let score = row.folded.startsWith(query) ? -10 : 0;
    let matched = true;
    for (const token of tokens) {
      const value = tokenScore(token, row.words);
      if (!Number.isFinite(value)) {
        matched = false;
        break;
      }
      score += value;
    }
    if (!matched) continue;
    if (row.country !== "US") score += 2.5;
    scored.push({ row, score });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.row.name.length - b.row.name.length ||
      a.row.name.localeCompare(b.row.name),
  );
  return scored.slice(0, limit).map(({ row }) => strip(row));
}
