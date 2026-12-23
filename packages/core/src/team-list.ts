/**
 * Reads a pasted list of teams and their players, the way organizers keep
 * them: a grid copied from a spreadsheet (a team per column or per row) or a
 * CSV with a player per line. Pure: it creates nothing and matches nobody.
 *
 * Notes in brackets after a name, like "(XL)" or "($75)", are taken off the
 * name and handed back so the screen can say they were left out.
 */

export interface TeamListPlayer {
  readonly name: string;
  /** The row or column label: "Setter", "Open". */
  readonly position?: string;
  /** What stood in brackets after the name, never saved. */
  readonly note?: string;
}

export interface TeamListTeam {
  readonly name: string;
  readonly players: readonly TeamListPlayer[];
}

export interface TeamList {
  readonly teams: readonly TeamListTeam[];
  /** Why nothing could be read, in words for the person. */
  readonly problem?: string;
}

export const TEAM_LIST_LIMITS = {
  teams: 64,
  characters: 40_000,
  name: 80,
  position: 40,
} as const;

function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === delimiter) {
      cells.push(cell);
      cell = "";
    } else cell += char;
  }
  cells.push(cell);
  return cells.map((value) => value.replace(/\s+/g, " ").trim());
}

/** "Ana Reyes (XL) ($75)" is Ana Reyes, with the note "XL, $75". */
export function splitNotes(value: string): {
  readonly text: string;
  readonly note?: string;
} {
  let text = value.trim();
  const notes: string[] = [];
  for (;;) {
    const match = /^(.*?)\s*[([]([^()[\]]*)[)\]]$/.exec(text);
    if (!match) break;
    if (match[2]!.trim()) notes.unshift(match[2]!.trim());
    text = match[1]!.trim();
  }
  return { text, ...(notes.length ? { note: notes.join(", ") } : {}) };
}

/** "Team 1 (Twin Palms)" is called Twin Palms; "Team 4" stays Team 4. */
function teamName(value: string): string {
  const { text, note } = splitNotes(value);
  const name = /^team\s*#?\s*\d+$/i.test(text) && note ? note : text || note;
  return (name ?? "").slice(0, TEAM_LIST_LIMITS.name);
}

function player(value: string, position?: string): TeamListPlayer | undefined {
  const { text, note } = splitNotes(value);
  if (!text || /^(tbd|tba|n\/a|open spot|[-–—?]+)$/i.test(text)) {
    return undefined;
  }
  const label = position?.slice(0, TEAM_LIST_LIMITS.position);
  return {
    name: text.slice(0, TEAM_LIST_LIMITS.name),
    ...(label ? { position: label } : {}),
    ...(note ? { note } : {}),
  };
}

const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const isTeamHeading = (value: string) => /^teams?( name)?$/i.test(value);
const isTeamCell = (value: string) => /^team\b/i.test(value);

function fromLines(rows: readonly string[][]): TeamListTeam[] | undefined {
  const header = rows[0]!.map(key);
  const column = (...names: string[]) => {
    for (const name of names) {
      const index = header.indexOf(name);
      if (index >= 0) return index;
    }
    return -1;
  };
  const named = column("teamname", "team");
  const numbered = column("teamnumber", "teamno");
  const team = named >= 0 ? named : numbered;
  const full = column("fullname", "playername", "player", "name");
  const first = column("firstname", "givenname", "first");
  const last = column("lastname", "familyname", "surname", "last");
  const position = column("position", "role", "spot", "sheetrow");
  if (team < 0 || (full < 0 && first < 0)) return undefined;
  const teams = new Map<string, { name: string; players: TeamListPlayer[] }>();
  for (const row of rows.slice(1)) {
    const raw = row[team] || (numbered >= 0 ? row[numbered] : "") || "";
    const name = teamName(/^\d+$/.test(raw) ? `Team ${raw}` : raw);
    const entry = player(
      (full >= 0 ? row[full] : "") ||
        [row[first], row[last]].filter(Boolean).join(" "),
      position >= 0 ? row[position] : undefined,
    );
    if (!name || !entry) continue;
    const found = teams.get(name.toLowerCase());
    if (found) found.players.push(entry);
    else teams.set(name.toLowerCase(), { name, players: [entry] });
  }
  return [...teams.values()];
}

/** A team per column, with or without a column of positions on the left. */
function fromColumns(rows: readonly string[][]): TeamListTeam[] {
  const [header, ...body] = rows as [string[], ...string[][]];
  const labelled = !isTeamCell(header[0] ?? "");
  return header.flatMap((cell, index) => {
    if (!cell || (labelled && index === 0)) return [];
    return [
      {
        name: teamName(cell),
        players: body.flatMap((row) => {
          const entry = player(
            row[index] ?? "",
            labelled ? row[0] || undefined : undefined,
          );
          return entry ? [entry] : [];
        }),
      },
    ];
  });
}

/** A team per row, its name first. */
function fromTeamRows(rows: readonly string[][]): TeamListTeam[] {
  const hasHeader =
    !isTeamCell(rows[0]![0] ?? "") || isTeamHeading(rows[0]![0]!);
  const labels = hasHeader ? rows[0]! : [];
  return (hasHeader ? rows.slice(1) : rows).flatMap((row) => {
    const name = teamName(row[0] ?? "");
    if (!name) return [];
    return [
      {
        name,
        players: row.slice(1).flatMap((cell, index) => {
          const label = labels[index + 1];
          const entry = player(
            cell,
            label && !/^player\s*\d*$/i.test(label) ? label : undefined,
          );
          return entry ? [entry] : [];
        }),
      },
    ];
  });
}

export function parseTeamList(text: string): TeamList {
  if (!text.trim()) return { teams: [] };
  if (text.length > TEAM_LIST_LIMITS.characters) {
    return { teams: [], problem: "This list is too long to read in one go." };
  }
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r\n?|\n/)
    .filter((line) => line.trim());
  const delimiter = lines.some((line) => line.includes("\t")) ? "\t" : ",";
  const rows = lines.map((line) => splitLine(line, delimiter));
  const header = rows[0]!;
  const columnTeams = header.filter(isTeamCell).length;
  const rowTeams = rows.filter((row) => isTeamCell(row[0] ?? "")).length;
  const teams =
    fromLines(rows) ??
    (rows.length < 2 && header.length < 2
      ? []
      : rowTeams > 1 || isTeamHeading(header[0] ?? "")
        ? fromTeamRows(rows)
        : columnTeams > 0 || (header[0] === "" && header.length > 1)
          ? fromColumns(rows)
          : []);
  const filled = teams.filter((team) => team.players.length > 0);
  if (!filled.length) {
    return {
      teams: [],
      problem:
        "We couldn't find teams in this list. Copy the whole table from your spreadsheet, with the row that names the teams.",
    };
  }
  if (filled.length > TEAM_LIST_LIMITS.teams) {
    return {
      teams: [],
      problem: `This list has ${filled.length} teams. Paste up to ${TEAM_LIST_LIMITS.teams} at a time.`,
    };
  }
  return { teams: filled };
}

/** How two spellings of one name compare: case, accents, dots, spaces. */
export function comparableName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘`ʻ]/g, "'")
    .toLowerCase()
    .replace(/[.']/g, "")
    .replace(/[\s-]+/g, " ")
    .trim();
}
