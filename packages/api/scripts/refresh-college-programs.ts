/**
 * Refreshes the college volleyball catalog behind Recruiting:
 *
 *   pnpm --filter @duna/api exec tsx scripts/refresh-college-programs.ts
 *
 * Who plays and in which association comes from the U.S. Department of
 * Education's Equity in Athletics (EADA) filings, in the tidied copy the R for
 * Data Science project publishes. The newest year there is 2019, so a row is
 * a starting point that Duna checks and a person confirms, never a verified
 * fact. Web domains come from the Hipo university-domains-list (MIT).
 *
 * Writes ../src/services/recruiting/college-programs-data.ts: one
 * tab-separated line per school (id, name, city, state, association,
 * division, programs, domains). The id is the university catalog's id when
 * the two lists agree on the name, so `people.college_id` and Recruiting
 * point at the same school. Server-only.
 */
import { writeFileSync } from "node:fs";
import { foldForSearch } from "../src/services/rating-onboarding/universities";
import { UNIVERSITIES_TSV } from "../src/services/rating-onboarding/universities-data";

const EADA =
  "https://raw.githubusercontent.com/rfordatascience/tidytuesday/master/data/2022/2022-03-29/sports.csv";
const HIPO =
  "https://raw.githubusercontent.com/Hipo/university-domains-list/master/world_universities_and_domains.json";

async function load(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

/** One CSV line; the file has quoted commas and no quoted newlines. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (const character of line) {
    if (character === '"') quoted = !quoted;
    else if (character === "," && !quoted) {
      out.push(cell);
      cell = "";
    } else cell += character;
  }
  return [...out, cell];
}

/** Names the two lists write differently for the same school. */
function nameKey(value: string): string {
  return foldForSearch(value)
    .replaceAll(/\b(the|at|of|in|main campus|campus)\b/g, " ")
    .replaceAll(/\bsaint\b/g, "st")
    .replaceAll(/\s+/g, " ")
    .trim();
}

/**
 * Division I schools the two lists name too differently to match by rule,
 * federal name to catalog id, each read and matched by hand.
 */
const SAME_SCHOOL: Readonly<Record<string, string>> = {
  "Arizona State University-Tempe": "us-arizona-state-university",
  "Binghamton University": "us-state-university-of-new-york-at-binghamton",
  "Brigham Young University-Provo": "us-brigham-young-university",
  "Citadel Military College of South Carolina": "us-the-citadel",
  "Columbia University in the City of New York": "us-columbia-university",
  "Elon University": "us-elon-college",
  "Kent State University at Kent": "us-kent-state-university",
  "Louisiana State University and Agricultural & Mechanical College":
    "us-louisiana-state-university",
  "Miami University-Oxford": "us-miami-university-of-ohio",
  "Missouri State University-Springfield": "us-missouri-state-university",
  "North Carolina State University at Raleigh":
    "us-north-carolina-state-university",
  "Ohio State University-Main Campus": "us-ohio-state-university-columbus",
  "Rutgers University-New Brunswick": "us-rutgers-university",
  "SUNY at Albany": "us-state-university-of-new-york-at-albany",
  "Tulane University of Louisiana": "us-tulane-university",
  "University at Buffalo": "us-state-university-of-new-york-at-buffalo",
  "University of Minnesota-Twin Cities": "us-university-of-minnesota",
  "University of Missouri-Columbia": "us-university-of-missouri",
  "University of Oklahoma-Norman Campus": "us-university-of-oklahoma",
  "University of Pittsburgh-Pittsburgh Campus": "us-university-of-pittsburgh",
  "University of South Carolina-Columbia": "us-university-of-south-carolina",
  "University of Virginia-Main Campus":
    "us-university-of-virginia-charlottesville",
  "University of Washington-Seattle Campus": "us-university-of-washington",
  "William & Mary": "us-college-of-william-and-mary",
};

/** The federal list's campus suffixes, which nobody says out loud. */
function plainName(value: string): string {
  return value
    .replace(/-(Main|[A-Z]\w+(?: \w+)?) Campus$/, "")
    .replace(/^SUNY\b/, "State University of New York");
}

function affiliation(name: string): readonly [string, string] {
  const division = /Division (III|II|I)\b/.exec(name)?.[1] ?? "";
  if (name.startsWith("NCAA ")) return ["NCAA", division];
  // The NAIA has had one volleyball division since 2020.
  if (name.startsWith("NAIA ")) return ["NAIA", ""];
  if (name.startsWith("NJCAA ")) return ["NJCAA", division];
  if (name.startsWith("NCCAA ")) return ["NCCAA", division];
  return [name === "Other" || name === "Independent" ? "" : name, ""];
}

const [eada, hipo] = await Promise.all([load(EADA), load(HIPO)]);
const domains = new Map<string, string[]>();
for (const row of JSON.parse(hipo) as {
  name: string;
  alpha_two_code: string;
  domains: string[];
}[]) {
  if (row.alpha_two_code === "US") domains.set(row.name.trim(), row.domains);
}
const catalog = new Map<string, { id: string; name: string }>();
const byId = new Map<string, { id: string; name: string }>();
for (const line of UNIVERSITIES_TSV.split("\n")) {
  const [id, name, country] = line.split("\t");
  if (!id || !name || country !== "US") continue;
  byId.set(id, { id, name });
  if (!catalog.has(nameKey(name))) catalog.set(nameKey(name), { id, name });
}

const [header, ...lines] = eada.split(/\r?\n/).filter(Boolean);
const column = Object.fromEntries(cells(header!).map((name, at) => [name, at]));
interface School {
  name: string;
  city: string;
  state: string;
  classification: string;
  programs: Set<string>;
}
const schools = new Map<string, School>();
for (const line of lines) {
  const row = cells(line);
  const at = (name: string) => row[column[name]!] ?? "";
  const sport = at("sports");
  if (at("year") !== "2019" || !/volleyball/i.test(sport)) continue;
  const plays = (name: string) => Number(at(name)) > 0;
  const programs = /beach/i.test(sport)
    ? plays("partic_women")
      ? ["womens-beach"]
      : []
    : [
        ...(plays("partic_women") ? ["womens-indoor"] : []),
        ...(plays("partic_men") ? ["mens-indoor"] : []),
      ];
  if (programs.length === 0) continue;
  const school = schools.get(at("unitid")) ?? {
    name: at("institution_name").trim(),
    city: at("city_txt").trim(),
    state: at("state_cd").trim(),
    classification: at("classification_name"),
    programs: new Set<string>(),
  };
  for (const program of programs) school.programs.add(program);
  schools.set(at("unitid"), school);
}

const seen = new Set<string>();
let matched = 0;
for (const id of Object.values(SAME_SCHOOL)) {
  if (!byId.has(id)) throw new Error(`No catalog school has the id ${id}`);
}
const rows = [...schools.values()].map((school) => {
  const same = SAME_SCHOOL[school.name];
  const known =
    (same ? byId.get(same) : undefined) ??
    catalog.get(nameKey(school.name)) ??
    catalog.get(nameKey(plainName(school.name)));
  const free = known && !seen.has(known.id) ? known : undefined;
  if (free) matched += 1;
  const slug = foldForSearch(school.name).replaceAll(" ", "-").slice(0, 80);
  let id = free?.id ?? `us-${slug}`;
  if (seen.has(id)) id = `${id}-${school.state.toLowerCase()}`;
  if (seen.has(id))
    id = `${id}-${foldForSearch(school.city).replaceAll(" ", "-")}`;
  if (seen.has(id)) throw new Error(`Two schools share the id ${id}`);
  seen.add(id);
  const [association, division] = affiliation(school.classification);
  return [
    id,
    free?.name ?? plainName(school.name),
    school.city,
    school.state,
    association,
    division,
    [...school.programs].sort().join(","),
    (free ? (domains.get(free.name) ?? []) : []).join(","),
  ].join("\t");
});
rows.sort();
writeFileSync(
  new URL(
    "../src/services/recruiting/college-programs-data.ts",
    import.meta.url,
  ),
  `// Generated by scripts/refresh-college-programs.ts. Do not edit by hand.
// Sources: U.S. Department of Education, Equity in Athletics (EADA) 2019
// filings, public domain, tidied by R for Data Science; web domains from the
// Hipo university-domains-list, MIT licence, Copyright (c) 2014 Hipo.
// One line per school: id, name, city, state, association, division,
// programs, domains (tabs; lists by comma).
export const COLLEGE_PROGRAMS_TSV: string =
  ${JSON.stringify(rows.join("\n"))};
`,
);
console.log(`${rows.length} schools, ${matched} matched to the catalog.`);
