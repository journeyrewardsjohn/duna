/**
 * The college catalog Recruiting searches. Three layers, best last:
 *
 * 1. every U.S. school of the 2019 federal athletics filings that plays
 *    volleyball (college-programs-data.ts), and the rest of the general
 *    university catalog, which says nothing about sports;
 * 2. what Duna AI found when it looked a school up;
 * 3. what a person confirmed.
 *
 * Layers 2 and 3 live in `universities` and `university_programs`; a school
 * gets a row the first time somebody uses it. Server-only.
 */
import {
  affiliationLabel,
  type GoverningBody,
  type NcaaDivision,
  type RecruitingProgram,
} from "@duna/core";
import { getDatabase, universities, universityPrograms } from "@duna/db";
import { inArray } from "drizzle-orm";
import type {
  RecruitingCollege,
  RecruitingCollegeSearch,
} from "../../contracts/recruiting";
import { usesDemoData } from "../data-source";
import {
  foldForSearch,
  searchUniversities,
  universityById,
} from "../rating-onboarding/universities";
import { badRequest, type Transaction } from "../training-programs/shared";
import type { Reader } from "../training-teams/shared";
import { COLLEGE_PROGRAMS_TSV } from "./college-programs-data";

type CollegeProgram = RecruitingCollege["programs"][number];

interface CatalogCollege extends RecruitingCollege {
  readonly domains: readonly string[];
  readonly folded: string;
}

export const FEDERAL_SOURCE = {
  title: "U.S. Department of Education athletics filing, 2019",
  url: "https://ope.ed.gov/athletics/",
} as const;

/** Every filing says "NCAA", "NAIA", "NJCAA" or a smaller association. */
function bodyOf(association: string): GoverningBody | undefined {
  if (!association) return undefined;
  const known = association.toLowerCase();
  return known === "ncaa" || known === "naia" || known === "njcaa"
    ? known
    : "other";
}

let catalog: ReadonlyMap<string, CatalogCollege> | undefined;
function load(): ReadonlyMap<string, CatalogCollege> {
  if (catalog) return catalog;
  const rows = new Map<string, CatalogCollege>();
  for (const line of COLLEGE_PROGRAMS_TSV.split("\n")) {
    const [id, name, city, state, association, division, programs, domains] =
      line.split("\t");
    if (!id || !name) continue;
    const body = bodyOf(association ?? "");
    rows.set(id, {
      id,
      name,
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      country: "US",
      programs: (programs ?? "")
        .split(",")
        .filter(Boolean)
        .map((program) => ({
          program: program as RecruitingProgram,
          ...(body ? { body } : {}),
          ...(division && (body === "ncaa" || body === "njcaa")
            ? { division: division as NcaaDivision }
            : {}),
          standing: "listed" as const,
        })),
      domains: domains ? domains.split(",") : [],
      folded: foldForSearch(`${name} ${city ?? ""}`),
    });
  }
  catalog = rows;
  return rows;
}

function fromCatalog(id: string): CatalogCollege | undefined {
  const listed = load().get(id);
  if (listed) return listed;
  const known = universityById(id);
  return known
    ? {
        id: known.id,
        name: known.name,
        ...(known.state ? { state: known.state } : {}),
        country: known.country,
        programs: [],
        domains: [],
        folded: foldForSearch(known.name),
      }
    : undefined;
}

function plain(college: CatalogCollege): RecruitingCollege {
  const { domains, folded, ...rest } = college;
  void [domains, folded];
  return rest;
}

/** Colleges by id: the catalog, with what Duna has since checked on top. */
export async function loadColleges(
  ids: readonly string[],
  database?: Reader,
): Promise<Map<string, RecruitingCollege>> {
  const unique = [...new Set(ids)];
  const found = new Map<string, RecruitingCollege>();
  for (const id of unique) {
    const college = fromCatalog(id);
    if (college) found.set(id, plain(college));
  }
  if (unique.length === 0 || usesDemoData()) return found;
  const db = database ?? getDatabase();
  const rows = await db
    .select()
    .from(universities)
    .where(inArray(universities.id, unique));
  if (rows.length === 0) return found;
  const programRows = await db
    .select()
    .from(universityPrograms)
    .where(
      inArray(
        universityPrograms.universityId,
        rows.map((row) => row.id),
      ),
    );
  for (const row of rows) {
    found.set(row.id, {
      id: row.id,
      name: row.name,
      ...(row.city ? { city: row.city } : {}),
      ...(row.state ? { state: row.state } : {}),
      country: row.countryCode,
      programs: programRows
        .filter((item) => item.universityId === row.id && item.offered)
        .sort((a, b) => b.program.localeCompare(a.program))
        .map((item): CollegeProgram => ({
          program: item.program as RecruitingProgram,
          ...(item.governingBody
            ? { body: item.governingBody as GoverningBody }
            : {}),
          ...(item.division ? { division: item.division as NcaaDivision } : {}),
          standing: item.standing as CollegeProgram["standing"],
          ...(item.sources.length ? { sources: item.sources } : {}),
        })),
      ...(row.checkedAt ? { checkedAt: row.checkedAt.toISOString() } : {}),
    });
  }
  return found;
}

export async function loadCollege(
  id: string,
  database?: Reader,
): Promise<RecruitingCollege> {
  const college = (await loadColleges([id], database)).get(id);
  if (!college) badRequest("Duna doesn't know this college. Search again.");
  return college;
}

export function collegeDomains(id: string): readonly string[] {
  return fromCatalog(id)?.domains ?? [];
}

/** "NCAA Division I" for one program, when anyone knows. */
export function programLabel(
  college: RecruitingCollege,
  program: RecruitingProgram | undefined,
): string | undefined {
  const row =
    college.programs.find((item) => item.program === program) ??
    college.programs[0];
  return affiliationLabel(row?.body, row?.division);
}

/** Gives the school its row, seeded from the catalog. Safe to repeat. */
export async function ensureUniversity(
  transaction: Transaction,
  id: string,
): Promise<void> {
  const college = fromCatalog(id);
  if (!college) badRequest("Duna doesn't know this college. Search again.");
  const [created] = await transaction
    .insert(universities)
    .values({
      id: college.id,
      name: college.name,
      countryCode: college.country,
      city: college.city ?? null,
      state: college.state ?? null,
      domains: [...college.domains],
    })
    .onConflictDoNothing()
    .returning({ id: universities.id });
  if (!created || college.programs.length === 0) return;
  await transaction
    .insert(universityPrograms)
    .values(
      college.programs.map((item) => ({
        universityId: college.id,
        program: item.program,
        governingBody: item.body ?? null,
        division: item.division ?? null,
        standing: "listed",
        sources: [FEDERAL_SOURCE],
      })),
    )
    .onConflictDoNothing();
}

/** What people call schools whose full name nobody types. */
const NICKNAMES: Readonly<Record<string, string>> = {
  usc: "us-university-of-southern-california",
  lsu: "us-louisiana-state-university",
  byu: "us-brigham-young-university",
  ucla: "us-university-of-california-los-angeles",
  tcu: "us-texas-christian-university",
  smu: "us-southern-methodist-university",
  "usc upstate": "us-university-of-south-carolina-upstate",
  "uc berkeley": "us-university-of-california-berkeley",
  "unc chapel hill": "us-university-of-north-carolina-at-chapel-hill",
  "ole miss": "us-university-of-mississippi",
  penn: "us-university-of-pennsylvania",
  pitt: "us-university-of-pittsburgh",
  fsu: "us-florida-state-university",
  asu: "us-arizona-state-university",
  uva: "us-university-of-virginia-charlottesville",
};

/** Volleyball schools first; without a sport filter, any university. */
export async function searchColleges(
  input: RecruitingCollegeSearch,
): Promise<{ colleges: RecruitingCollege[] }> {
  const query = foldForSearch(input.q);
  const words = query.split(" ").filter(Boolean);
  const sport = Boolean(input.program || input.body || input.division);
  const state = input.state?.trim().toUpperCase();
  const nickname = NICKNAMES[query];
  const matches: { college: CatalogCollege; score: number }[] = [];
  for (const college of load().values()) {
    if (state && college.state?.toUpperCase() !== state) continue;
    if (
      sport &&
      !college.programs.some(
        (item) =>
          (!input.program || item.program === input.program) &&
          (!input.body || item.body === input.body) &&
          (!input.division || item.division === input.division),
      )
    ) {
      continue;
    }
    const names = college.folded.split(" ");
    if (
      college.id !== nickname &&
      !words.every((word) => names.some((name) => name.startsWith(word)))
    ) {
      continue;
    }
    const top = college.programs[0];
    matches.push({
      college,
      score:
        (college.id === nickname ? 100 : 0) +
        (college.folded.startsWith(query) ? 10 : 0) +
        (top?.body === "ncaa" ? 4 : top?.body === "naia" ? 2 : 0) +
        (top?.division === "I" ? 3 : top?.division === "II" ? 2 : 0) -
        names.length / 10,
    });
  }
  matches.sort(
    (a, b) => b.score - a.score || a.college.name.localeCompare(b.college.name),
  );
  const ids = matches.slice(0, input.limit).map(({ college }) => college.id);
  if (!sport && !state && words.length && ids.length < input.limit) {
    for (const other of searchUniversities({
      query: input.q,
      limit: input.limit,
    })) {
      if (ids.length < input.limit && !ids.includes(other.id)) {
        ids.push(other.id);
      }
    }
  }
  const loaded = await loadColleges(ids);
  return { colleges: ids.flatMap((id) => loaded.get(id) ?? []) };
}
