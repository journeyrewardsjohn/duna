/**
 * Reads a club's rosters the way directors keep them: a workbook with a
 * sheet per team, one long sheet with a team column, or a table exported
 * from another system. Pure: it creates nothing, matches nobody and asks no
 * model. What it cannot place it hands back in words, so a person decides.
 *
 * docs/product/club-entries.md
 */

export const CLUB_ROSTER_LIMITS = {
  teams: 200,
  playersPerTeam: 40,
  sheets: 60,
  rowsPerSheet: 2_000,
  columns: 60,
  cell: 300,
  teamName: 80,
  personName: 120,
} as const;

export type RosterRole =
  "player" | "head-coach" | "assistant-coach" | "manager";
export type RosterCommitment = "uncommitted" | "committed" | "signed";

export interface RosterSheet {
  /** The sheet's or the file's own name: often the team. */
  readonly name: string;
  readonly rows: readonly (readonly string[])[];
}

export interface RosterPerson {
  readonly name: string;
  readonly role: RosterRole;
  readonly jerseyNumber?: number;
  readonly position?: string;
  readonly isCaptain?: boolean;
  readonly birthDate?: string;
  readonly graduationYear?: number;
  readonly highSchool?: string;
  readonly commitment?: RosterCommitment;
  readonly college?: string;
  readonly playerEmail?: string;
  readonly parentName?: string;
  readonly parentEmail?: string;
  /** An address with no word about whose it is. */
  readonly email?: string;
}

export interface RosterTeam {
  readonly name: string;
  readonly people: readonly RosterPerson[];
}

export interface RosterReading {
  readonly teams: readonly RosterTeam[];
  /** Sheets nobody could be read from, by name. */
  readonly unread: readonly string[];
}

export interface TeamFacts {
  readonly ageLimit?: number;
  readonly gender?: "girls" | "boys" | "women" | "men" | "coed";
}

const clean = (value: string | undefined): string =>
  (value ?? "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CLUB_ROSTER_LIMITS.cell);

const key = (value: string): string =>
  clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9#]/g, "");

type Column =
  | "team"
  | "name"
  | "first"
  | "last"
  | "jersey"
  | "position"
  | "role"
  | "birth"
  | "graduation"
  | "school"
  | "commitment"
  | "college"
  | "playerEmail"
  | "parentEmail"
  | "email"
  | "parentName"
  | "parentFirst"
  | "parentLast"
  | "captain";

/** Tested in order; the first that fits names the column. */
const COLUMNS: readonly (readonly [Column, RegExp])[] = [
  // "Parent 2 email" is a second address: only the first of each is read.
  [
    "parentEmail",
    /^(?:parent|guardian|mother|father|mom|dad|family|primarycontact)s?(?:guardian|parent)?s?[0-9]?s?(?:contact)?(?:e?mail)(?:address)?[0-9]?$/,
  ],
  [
    "parentFirst",
    /^(?:parent|guardian|mother|father|mom|dad)s?(?:guardian)?[0-9]?s?first(?:name)?$/,
  ],
  [
    "parentLast",
    /^(?:parent|guardian|mother|father|mom|dad)s?(?:guardian)?[0-9]?s?last(?:name)?$/,
  ],
  [
    "parentName",
    /^(?:parent|guardian|mother|father|mom|dad|primarycontact)s?(?:guardian)?s?[0-9]?s?(?:full)?(?:names?)?$/,
  ],
  [
    "playerEmail",
    /^(?:player|athlete|student|member)s?(?:e?mail)(?:address)?$/,
  ],
  ["email", /^(?:contact|primary)?e?mail(?:address)?[0-9]?$/],
  [
    "graduation",
    /^(?:hs|highschool)?(?:grad(?:uation|uating)?|class)(?:of)?(?:yr|year|class|date)?$|^(?:gradyear|classyear|yearofgraduation|classof)$/,
  ],
  ["school", /^(?:hs|highschool|school)(?:name)?$/],
  [
    "college",
    /^(?:college|university|committedto|collegecommitted|committedcollege|committedschool|commitedto)(?:name)?$/,
  ],
  [
    "commitment",
    /^(?:college)?(?:commit(?:t?ed|t?ment|ment)?)(?:status|yn|yesno)?$/,
  ],
  ["birth", /^(?:dob|birthdate|dateofbirth|birthday|birth)$/],
  [
    "jersey",
    /^(?:#|no|num|number|jersey|uniform)(?:jersey|uniform)?(?:#|no|num|number)?$/,
  ],
  ["captain", /^(?:is)?(?:team)?captain$/],
  ["position", /^(?:primary)?pos(?:ition)?s?[0-9]?$/],
  ["role", /^(?:role|type|membertype|playercoach)$/],
  ["team", /^(?:team|teamname|squad|rosterteam|teamassignment)$/],
  ["first", /^(?:player|athlete)?s?(?:first|given|preferred)(?:name)?$/],
  ["last", /^(?:player|athlete)?s?(?:last|family|sur)(?:name)?$/],
  [
    "name",
    /^(?:name|fullname|player|players|playername|athlete|athletename|athletes|playersname|member|membername)$/,
  ],
];

function columnsOf(row: readonly string[]): Map<Column, number> {
  const found = new Map<Column, number>();
  row.slice(0, CLUB_ROSTER_LIMITS.columns).forEach((cell, index) => {
    const name = key(cell);
    if (!name) return;
    const column = COLUMNS.find(([, pattern]) => pattern.test(name))?.[0];
    if (column && !found.has(column)) found.set(column, index);
  });
  return found;
}

const namesPeople = (columns: Map<Column, number>): boolean =>
  columns.has("name") || columns.has("first") || columns.has("last");

/** A header names people and says at least one more thing about them. */
const isHeader = (columns: Map<Column, number>): boolean =>
  namesPeople(columns) && columns.size >= 2;

const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/;

export function readEmail(value: string | undefined): string | undefined {
  const found = clean(value)
    .toLowerCase()
    .split(/[\s,;/<>()]+/)
    .find((part) => EMAIL.test(part));
  return found && found.length <= 254 ? found : undefined;
}

export function readJersey(value: string | undefined): number | undefined {
  const match = /^#?\s*(\d{1,2})(?:\.0+)?$/.exec(clean(value));
  return match ? Number(match[1]) : undefined;
}

/** "2027", "'27", "Class of 2027" and "06/2027" are all 2027. */
export function readGraduationYear(
  value: string | undefined,
  now: Date,
): number | undefined {
  const text = clean(value);
  const full = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(text);
  const short = /^['’]?(\d{2})$/.exec(text);
  const year = full
    ? Number(full[1])
    : short
      ? 2000 + Number(short[1])
      : undefined;
  const current = now.getUTCFullYear();
  // Short years are only read as a class close to today's.
  if (!year || (short && !full && Math.abs(year - current) > 15)) {
    return undefined;
  }
  return year >= 1950 && year <= current + 20 ? year : undefined;
}

function isoDate(
  year: number,
  month: number,
  day: number,
  now: Date,
): string | undefined {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date > now ||
    year < 1920
  ) {
    return undefined;
  }
  return date.toISOString().slice(0, 10);
}

/** ISO, month/day/year, or the day number a spreadsheet stores. */
export function readBirthDate(
  value: string | undefined,
  now: Date,
): string | undefined {
  const text = clean(value);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(text);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]), now);
  const us = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(text);
  if (us) {
    const short = Number(us[3]);
    const year =
      us[3]!.length === 4
        ? short
        : 2000 + short > now.getUTCFullYear()
          ? 1900 + short
          : 2000 + short;
    return isoDate(year, Number(us[1]), Number(us[2]), now);
  }
  const serial = /^(\d{5})(?:\.0+)?$/.exec(text);
  if (serial) {
    const date = new Date(Date.UTC(1899, 11, 30) + Number(serial[1]) * 864e5);
    return isoDate(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      now,
    );
  }
  return undefined;
}

const NOTHING = /^(?:|n\/?a|none|tbd|tba|unknown|[-–—?.]+)$/i;

/** A commitment is only read when a college is named with it. */
export function readCommitment(
  status: string | undefined,
  college: string | undefined,
): { commitment?: RosterCommitment; college?: string } {
  const said = clean(status);
  let named = clean(college);
  if (NOTHING.test(named) || /^(?:no|uncommitted|undecided)$/i.test(named)) {
    if (/^(?:no|uncommitted|undecided)$/i.test(named)) {
      return { commitment: "uncommitted" };
    }
    named = "";
  }
  if (/^(?:n|no|not yet|uncommitted|undecided|open|false)$/i.test(said)) {
    return { commitment: "uncommitted" };
  }
  const signed = /\bsigned\b/i.test(said);
  if (!named && !NOTHING.test(said)) {
    // "Committed: Lakeshore State" and a bare "Lakeshore State".
    const rest = said
      .replace(/^(?:verbally\s+)?(?:committed|signed|yes|y|true)\b/i, "")
      .replace(/^\s*(?:to\b|with\b|[-–—:(,])\s*/i, "")
      .replace(/\)$/, "")
      .trim();
    if (!NOTHING.test(rest)) named = rest;
  }
  if (!named) return {};
  return {
    commitment: signed ? "signed" : "committed",
    college: named.slice(0, 160),
  };
}

function readRole(value: string | undefined): RosterRole | undefined {
  const text = clean(value).toLowerCase();
  if (/\b(?:asst|assistant)\b/.test(text)) return "assistant-coach";
  if (/\bcoach\b|^hc$/.test(text)) return "head-coach";
  if (/\b(?:manager|chaperone|team rep)\b/.test(text)) return "manager";
  return undefined;
}

/** "Reyes, Ana (C)" is Ana Reyes, the captain. */
export function readName(value: string | undefined): {
  readonly name?: string;
  readonly captain?: boolean;
} {
  let text = clean(value).replace(/^\d{1,2}[.)]\s+/, "");
  const captain = /\((?:c|capt\.?|captain)\)\s*$/i.test(text);
  text = text.replace(/\s*[([][^()[\]]*[)\]]\s*$/g, "").trim();
  const comma = /^([^,]+),\s*([^,]+)$/.exec(text);
  if (comma && !/^(?:jr|sr|i{1,3}|iv)\.?$/i.test(comma[2]!)) {
    text = `${comma[2]!.trim()} ${comma[1]!.trim()}`;
  }
  if (
    text.length < 2 ||
    text.includes("@") ||
    !/\p{L}{2}/u.test(text) ||
    NOTHING.test(text) ||
    /^(?:total|totals|open spot|player \d+|roster|vacant)\b/i.test(text)
  ) {
    return {};
  }
  return {
    name: text.slice(0, CLUB_ROSTER_LIMITS.personName),
    ...(captain ? { captain } : {}),
  };
}

const generic =
  /^(?:sheet|tab|page|table)\s*\d*$|^(?:roster|rosters|players|teams?|team list|export|import|data|master|all|members|untitled|book)\s*\d*$/i;

/** A file or sheet name as a team's name, or nothing when it says nothing. */
export function teamNameFromLabel(label: string): string | undefined {
  const text = clean(
    label
      .replace(/\.(?:xlsx?|csv|tsv|pdf|txt|png|jpe?g|webp|heic)$/i, "")
      .replace(/_/g, " ")
      .replace(/\s*\(\d+\)$/, ""),
  )
    .replace(
      /\b(?:final\s+)?(?:team\s+)?(?:rosters?|players?|list|export)\b/gi,
      " ",
    )
    .replace(/\b20\d{2}(?:\s*[-–/]\s*(?:20)?\d{2})?\b/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:|]+|[\s\-–—:|]+$/g, "");
  return text.length >= 2 && !generic.test(text)
    ? text.slice(0, CLUB_ROSTER_LIMITS.teamName)
    : undefined;
}

function readRow(
  row: readonly string[],
  columns: Map<Column, number>,
  now: Date,
): RosterPerson | undefined {
  const at = (column: Column) => {
    const index = columns.get(column);
    return index === undefined ? undefined : clean(row[index]);
  };
  const joined = [at("first"), at("last")].filter(Boolean).join(" ");
  const { name, captain } = readName(joined || at("name"));
  if (!name) return undefined;
  const role = readRole(at("role")) ?? readRole(at("position")) ?? "player";
  const positionText = at("position");
  const position =
    role === "player" && positionText && !NOTHING.test(positionText)
      ? positionText.slice(0, 40)
      : undefined;
  const parentName = readName(
    [at("parentFirst"), at("parentLast")].filter(Boolean).join(" ") ||
      at("parentName"),
  ).name;
  const school = at("school");
  const jersey = role === "player" ? readJersey(at("jersey")) : undefined;
  const isCaptain =
    role === "player" &&
    (captain || /^(?:y|yes|true|x|c|1)$/i.test(at("captain") ?? ""));
  return withoutEmpty({
    name,
    role,
    jerseyNumber: jersey,
    position,
    isCaptain: isCaptain || undefined,
    birthDate: readBirthDate(at("birth"), now),
    graduationYear: readGraduationYear(at("graduation"), now),
    highSchool: school && !NOTHING.test(school) ? school.slice(0, 160) : "",
    ...readCommitment(at("commitment"), at("college")),
    playerEmail: readEmail(at("playerEmail")),
    parentName,
    parentEmail: readEmail(at("parentEmail")),
    email: readEmail(at("email")),
  });
}

function withoutEmpty<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, entry]) => entry !== undefined && entry !== "",
    ),
  ) as T;
}

/** One lonely cell above a table is what the table is about. */
function lonelyCell(row: readonly string[]): string | undefined {
  const filled = row.map(clean).filter(Boolean);
  return filled.length === 1 ? filled[0] : undefined;
}

export function readRosterSheets(
  sheets: readonly RosterSheet[],
  now: Date,
): RosterReading {
  const teams = new Map<string, { name: string; people: RosterPerson[] }>();
  const unread: string[] = [];
  const add = (teamName: string, person: RosterPerson) => {
    const id = teamName.toLowerCase();
    const team = teams.get(id) ?? { name: teamName, people: [] };
    if (!teams.has(id)) {
      if (teams.size >= CLUB_ROSTER_LIMITS.teams) return;
      teams.set(id, team);
    }
    if (team.people.length < CLUB_ROSTER_LIMITS.playersPerTeam) {
      team.people.push(person);
    }
  };
  for (const sheet of sheets.slice(0, CLUB_ROSTER_LIMITS.sheets)) {
    const label = teamNameFromLabel(sheet.name);
    let columns: Map<Column, number> | undefined;
    let heading: string | undefined;
    let found = 0;
    for (const row of sheet.rows.slice(0, CLUB_ROSTER_LIMITS.rowsPerSheet)) {
      const lonely = lonelyCell(row);
      if (lonely) {
        // A section title starts the next team; the header may follow it.
        const title = teamNameFromLabel(lonely);
        const facts = title ? teamFacts(title) : {};
        if (title && (!columns || facts.ageLimit || /team/i.test(lonely))) {
          heading = title;
        }
        continue;
      }
      const header = columnsOf(row);
      if (isHeader(header)) {
        columns = header;
        continue;
      }
      if (!columns) continue;
      const person = readRow(row, columns, now);
      if (!person) continue;
      const column = columns.get("team");
      const cell = column === undefined ? "" : clean(row[column]);
      const team = (cell && !NOTHING.test(cell) ? cell : undefined) ?? heading;
      add(
        (team ?? label ?? "Team 1").slice(0, CLUB_ROSTER_LIMITS.teamName),
        person,
      );
      found += 1;
    }
    if (!found && sheet.rows.some((row) => row.some((cell) => clean(cell)))) {
      unread.push(sheet.name);
    }
  }
  return { teams: [...teams.values()], unread };
}

/** What a team's name says about it: "16 Elite Gold" is a 16U team. */
export function teamFacts(name: string): TeamFacts {
  const text = clean(name).toLowerCase();
  const age =
    /\bu\s?-?(\d{1,2})\b/.exec(text) ??
    /(?:^|[^\d])(\d{1,2})\s?(?:u|s|'s|’s)?(?:\s?[-/ ]?\s?\d)?(?=$|[^\d])/.exec(
      text,
    );
  const ageLimit = age ? Number(age[1]) : undefined;
  const gender = /\b(?:co-?ed|mixed)\b/.test(text)
    ? "coed"
    : /\bwomen'?s?\b/.test(text)
      ? "women"
      : /\bmen'?s?\b/.test(text)
        ? "men"
        : /\bgirls?'?\b|\b\d{1,2}u?\s?g\b|\bg\s?\d{1,2}\b/.test(text)
          ? "girls"
          : /\bboys?'?\b|\b\d{1,2}u?\s?b\b|\bb\s?\d{1,2}\b/.test(text)
            ? "boys"
            : undefined;
  return {
    ...(ageLimit && ageLimit >= 8 && ageLimit <= 19 ? { ageLimit } : {}),
    ...(gender ? { gender } : {}),
  };
}

export interface DivisionChoice {
  readonly id: string;
  readonly name: string;
  readonly ageLimit?: number;
  readonly gender?: TeamFacts["gender"];
  readonly open: boolean;
}

/**
 * The division a team most likely plays in: the same age, or the next one
 * up, never one it is too old for. Nothing when more than one fits.
 */
export function suggestDivision(
  team: { readonly name: string } & TeamFacts,
  divisions: readonly DivisionChoice[],
): string | undefined {
  const facts = { ...teamFacts(team.name), ...withoutEmpty(team) };
  const open = divisions.filter((division) => division.open);
  if (open.length === 1) return open[0]!.id;
  if (!facts.ageLimit) return undefined;
  const fits = open
    .map((division) => ({
      ...division,
      ageLimit: division.ageLimit ?? teamFacts(division.name).ageLimit,
      gender: division.gender ?? teamFacts(division.name).gender,
    }))
    .filter(
      (division) =>
        division.ageLimit !== undefined &&
        division.ageLimit >= facts.ageLimit! &&
        (!division.gender || !facts.gender || division.gender === facts.gender),
    );
  const youngest = Math.min(...fits.map((division) => division.ageLimit!));
  const best = fits.filter((division) => division.ageLimit === youngest);
  return best.length === 1 ? best[0]!.id : undefined;
}

/** Splits comma or tab separated text into rows; quotes may hold commas. */
export function readDelimitedRows(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = source.split("\n").find((line) => line.trim()) ?? "";
  const count = (mark: string) => first.split(mark).length;
  const delimiter = ["\t", ";", ","].reduce((best, mark) =>
    count(mark) > count(best) ? mark : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  row.push(cell);
  rows.push(row);
  return rows
    .map((cells) => cells.map(clean))
    .filter((cells) => cells.some(Boolean));
}
