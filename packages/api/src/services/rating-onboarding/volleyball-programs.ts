/**
 * US colleges with a volleyball program, so a player typing "Cal" in the
 * onboarding's college search finds Cal (UC Berkeley) and Cal Poly before
 * Calvin and Caldwell. A small curated set (./volleyball-programs-data.ts)
 * ranked ahead of the full Hipo list (./universities.ts), which stays the
 * long tail.
 *
 * Sources, read 8 December 2026 (Wikipedia's lists, which cite the NCAA's
 * own sport-sponsorship records; text CC BY-SA 4.0):
 * - NCAA Division I women's indoor programs:
 *   https://en.wikipedia.org/wiki/List_of_NCAA_Division_I_women%27s_volleyball_programs
 * - NCAA women's beach programs, Divisions I to III:
 *   https://en.wikipedia.org/wiki/List_of_NCAA_women%27s_beach_volleyball_programs
 * - NCAA men's indoor programs (National Collegiate and Division III):
 *   https://en.wikipedia.org/wiki/List_of_NCAA_men%27s_volleyball_programs
 * - City and state: https://en.wikipedia.org/wiki/List_of_NCAA_Division_I_institutions
 *   and the lists above.
 *
 * Not yet in the set: NCAA Division II and III women's indoor and NAIA
 * programs (they are still found through the full list). Ids reuse the
 * Hipo id where the school is in that list, so a saved college keeps
 * resolving; the rest are `us-vb-…`.
 */
import { VOLLEYBALL_PROGRAMS_TSV } from "./volleyball-programs-data";

export type ProgramDivision = "D1" | "D2" | "D3";

export interface VolleyballSchool {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly city: string;
  readonly state: string;
  readonly womenIndoor: ProgramDivision | null;
  readonly menIndoor: ProgramDivision | null;
  readonly beach: ProgramDivision | null;
}

interface Indexed extends VolleyballSchool {
  readonly foldedName: string;
  readonly words: readonly string[];
  readonly foldedAliases: readonly string[];
}

let schools: readonly Indexed[] | undefined;
let byId: ReadonlyMap<string, Indexed> | undefined;

export function foldName(value: string): string {
  return value
    .replaceAll(/[ʻ'’]/g, "")
    .normalize("NFKD")
    .replaceAll(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}

function division(value: string | undefined): ProgramDivision | null {
  return value === "D1" || value === "D2" || value === "D3" ? value : null;
}

function load(): readonly Indexed[] {
  if (schools) return schools;
  const rows: Indexed[] = [];
  for (const line of VOLLEYBALL_PROGRAMS_TSV.split("\n")) {
    const [id, name, aliases, city, state, women, men, beach] =
      line.split("\t");
    if (!id || !name) continue;
    const others = aliases ? aliases.split("|").filter(Boolean) : [];
    const foldedName = foldName(name);
    rows.push({
      id,
      name,
      aliases: others,
      city: city ?? "",
      state: state ?? "",
      womenIndoor: division(women),
      menIndoor: division(men),
      beach: division(beach),
      foldedName,
      words: foldedName.split(" "),
      foldedAliases: others.map(foldName),
    });
  }
  schools = rows;
  byId = new Map(rows.map((row) => [row.id, row]));
  return rows;
}

export function volleyballSchoolById(id: string): VolleyballSchool | undefined {
  load();
  return byId?.get(id);
}

/** "D1 · Beach & Indoor", "D2 · Beach", "D3 · Men's indoor". */
export function programLabel(school: VolleyballSchool): string {
  const divisions = [school.womenIndoor, school.menIndoor, school.beach]
    .filter((value): value is ProgramDivision => value !== null)
    .sort();
  const best = divisions[0] ?? "";
  const indoor = school.womenIndoor ?? school.menIndoor;
  const kind =
    indoor && school.beach
      ? "Beach & Indoor"
      : school.beach
        ? "Beach"
        : school.womenIndoor
          ? "Indoor"
          : "Men's indoor";
  return best ? `${best} · ${kind}` : kind;
}

function programWeight(school: VolleyballSchool): number {
  const all = [school.womenIndoor, school.menIndoor, school.beach];
  const count = all.filter(Boolean).length;
  const d1 = all.includes("D1") ? 1 : 0;
  return -(count + d1 * 2);
}

export interface VolleyballMatch {
  readonly school: VolleyballSchool;
  /** The other name the query matched ("Cal", "Long Beach State"), if any. */
  readonly matchedAlias: string | null;
}

/**
 * Schools with a program whose name or a common name matches the query:
 * an exact common name first ("Cal"), then common names that start with it
 * ("Cal Poly"), then names that start with it, then every word matching.
 * Ties go to the shorter name, then to the bigger program.
 */
export function searchVolleyballSchools(
  query: string,
  limit = 8,
): VolleyballMatch[] {
  const folded = foldName(query);
  if (folded.length < 2) return [];
  const tokens = folded.split(" ");
  const scored: {
    match: VolleyballMatch;
    score: number;
    length: number;
    weight: number;
  }[] = [];
  for (const school of load()) {
    let score = Number.POSITIVE_INFINITY;
    let alias: string | null = null;
    let length = school.foldedName.length;
    for (const [index, value] of school.foldedAliases.entries()) {
      const rank = value === folded ? 0 : value.startsWith(folded) ? 1 : null;
      if (
        rank !== null &&
        (rank < score || (rank === score && value.length < length))
      ) {
        score = rank;
        alias = school.aliases[index] ?? null;
        length = value.length;
      }
    }
    if (score > 2 && school.foldedName.startsWith(folded)) score = 2;
    const words = [
      ...school.words,
      ...school.foldedAliases.flatMap((value) => value.split(" ")),
    ];
    if (
      !Number.isFinite(score) &&
      tokens.every((token) => words.some((word) => word.startsWith(token)))
    ) {
      score = 3;
    }
    if (!Number.isFinite(score)) continue;
    scored.push({
      match: { school, matchedAlias: alias },
      score,
      length,
      weight: programWeight(school),
    });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.length - b.length ||
      a.weight - b.weight ||
      a.match.school.name.localeCompare(b.match.school.name),
  );
  return scored.slice(0, limit).map((entry) => entry.match);
}
