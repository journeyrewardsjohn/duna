/**
 * The roster review's edits and words. Pure; the rules of what blocks a
 * roster live in `@duna/core/club-roster-draft`, shared with the server.
 */
import {
  BLOCKING_ROSTER_PROBLEMS,
  type DraftPerson,
  type DraftTeam,
  isJuniorOn,
  type RosterProblem,
} from "@duna/core/club-roster-draft";

export type RosterPersonValue = DraftPerson;
export type RosterTeamValue = Omit<DraftTeam, "people"> & {
  people: RosterPersonValue[];
};
export interface RosterDraftValue {
  teams: RosterTeamValue[];
}

export interface RosterSourceView {
  readonly id: string;
  readonly kind: "file" | "text" | "website";
  readonly name: string;
  readonly outcome: "read" | "nothing-found" | "partly-read" | "refused";
  readonly teams: number;
  readonly people: number;
  readonly note?: string;
  readonly needsPermission?: boolean;
}

/** A roster import as the API gives it. */
export interface RosterImportView {
  readonly id: string;
  readonly status: "reading" | "review" | "applied" | "failed" | "cancelled";
  readonly version: number;
  readonly sources: readonly RosterSourceView[];
  readonly draft: RosterDraftValue;
  readonly onDuna: readonly string[];
  readonly readsDocuments: boolean;
  readonly readsWebsites: boolean;
}

export type RosterProblems = Record<string, RosterProblem[]>;

export const rosterRoles = [
  { value: "player", label: "Player" },
  { value: "head-coach", label: "Head coach" },
  { value: "assistant-coach", label: "Assistant coach" },
  { value: "manager", label: "Team manager" },
] as const;

export const roleWords = (role: RosterPersonValue["role"]): string =>
  rosterRoles.find((entry) => entry.value === role)?.label ?? "Staff";

export const problemWords: Record<RosterProblem, string> = {
  "jersey-taken": "Number already used",
  "listed-twice": "Listed twice",
  "no-parent-email": "No parent email",
  "no-email": "No email",
  "college-missing": "Which college?",
};

export const isBlocking = (problem: RosterProblem): boolean =>
  BLOCKING_ROSTER_PROBLEMS.includes(problem);

export const count = (value: number, one: string, many = `${one}s`): string =>
  `${value} ${value === 1 ? one : many}`;

export interface TeamTally {
  readonly players: number;
  readonly staff: number;
  /** Must be put right before the rosters can be kept. */
  readonly blocking: number;
  /** Players nobody can be written to for yet. */
  readonly withoutEmail: number;
  readonly onDuna: number;
}

export function tallyTeam(
  team: RosterTeamValue,
  problems: RosterProblems,
  onDuna: ReadonlySet<string>,
): TeamTally {
  const players = team.people.filter((person) => person.role === "player");
  const has = (
    person: RosterPersonValue,
    test: (p: RosterProblem) => boolean,
  ) => (problems[person.id] ?? []).some(test);
  return {
    players: players.length,
    staff: team.people.length - players.length,
    blocking: team.included
      ? team.people.filter((person) => has(person, isBlocking)).length
      : 0,
    withoutEmail: players.filter((person) =>
      has(person, (p) => p === "no-email" || p === "no-parent-email"),
    ).length,
    onDuna: team.people.filter((person) => onDuna.has(person.id)).length,
  };
}

/** The address the player's invitation goes to. */
export function inviteEmail(
  team: RosterTeamValue,
  person: RosterPersonValue,
  now: Date,
): string | undefined {
  return isJuniorOn(team, person, now)
    ? person.parentEmail
    : person.playerEmail;
}

/** Players by number, those without one after them, then the staff. */
export function inRosterOrder(
  people: readonly RosterPersonValue[],
): RosterPersonValue[] {
  const rank = (person: RosterPersonValue) =>
    person.role === "player" ? (person.jerseyNumber ?? 100) : 1_000;
  return people
    .map((person, index) => ({ person, index }))
    .sort((a, b) => rank(a.person) - rank(b.person) || a.index - b.index)
    .map(({ person }) => person);
}

export function changeTeam(
  draft: RosterDraftValue,
  teamId: string,
  change: (team: RosterTeamValue) => RosterTeamValue,
): RosterDraftValue {
  return {
    teams: draft.teams.map((team) =>
      team.id === teamId ? change(team) : team,
    ),
  };
}

export function putPerson(
  draft: RosterDraftValue,
  teamId: string,
  person: RosterPersonValue,
): RosterDraftValue {
  return changeTeam(draft, teamId, (team) => {
    const known = team.people.some((entry) => entry.id === person.id);
    const people = known
      ? team.people.map((entry) => (entry.id === person.id ? person : entry))
      : [...team.people, person];
    // One captain a team: naming one steps the other down.
    return {
      ...team,
      people: person.isCaptain
        ? people.map((entry) => ({
            ...entry,
            isCaptain: entry.id === person.id,
          }))
        : people,
    };
  });
}

export function dropPerson(
  draft: RosterDraftValue,
  teamId: string,
  personId: string,
): RosterDraftValue {
  return changeTeam(draft, teamId, (team) => ({
    ...team,
    people: team.people.filter((person) => person.id !== personId),
  }));
}

/** A place belongs to one roster: giving it to this team frees the other. */
export function givePlace(
  draft: RosterDraftValue,
  teamId: string,
  entryTeamId: string | undefined,
): RosterDraftValue {
  return {
    teams: draft.teams.map((team) => {
      if (team.id === teamId) return { ...team, entryTeamId };
      return entryTeamId && team.entryTeamId === entryTeamId
        ? { ...team, entryTeamId: undefined }
        : team;
    }),
  };
}

export type PersonForm = {
  name: string;
  role: RosterPersonValue["role"];
  jersey: string;
  position: string;
  graduationYear: string;
  highSchool: string;
  commitment: string;
  college: string;
  playerEmail: string;
  parentName: string;
  parentEmail: string;
  isCaptain: boolean;
};

export function formOf(person?: RosterPersonValue): PersonForm {
  return {
    name: person?.name ?? "",
    role: person?.role ?? "player",
    jersey: person?.jerseyNumber?.toString() ?? "",
    position: person?.position ?? "",
    graduationYear: person?.graduationYear?.toString() ?? "",
    highSchool: person?.highSchool ?? "",
    commitment: person?.commitment ?? (person?.college ? "committed" : ""),
    college: person?.college ?? "",
    playerEmail: person?.playerEmail ?? "",
    parentName: person?.parentName ?? "",
    parentEmail: person?.parentEmail ?? "",
    isCaptain: person?.isCaptain ?? false,
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** What is wrong with the form, by field. Empty when it can be kept. */
export function formProblems(
  form: PersonForm,
): Partial<Record<keyof PersonForm, string>> {
  const problems: Partial<Record<keyof PersonForm, string>> = {};
  if (!form.name.trim()) problems.name = "Enter a name.";
  if (form.jersey && !/^\d{1,2}$/.test(form.jersey.trim())) {
    problems.jersey = "Use a number from 0 to 99.";
  }
  const year = form.graduationYear.trim();
  if (
    year &&
    !(/^\d{4}$/.test(year) && Number(year) >= 1950 && Number(year) <= 2100)
  ) {
    problems.graduationYear = "Use a four-digit year, like 2029.";
  }
  for (const field of ["playerEmail", "parentEmail"] as const) {
    if (form[field].trim() && !EMAIL.test(form[field].trim())) {
      problems[field] = "Check this address.";
    }
  }
  return problems;
}

/** The form over what is known: fields it doesn't show stay as they were. */
export function personFrom(
  form: PersonForm,
  known: Pick<RosterPersonValue, "id"> & Partial<RosterPersonValue>,
): RosterPersonValue {
  const text = (value: string) => value.trim() || undefined;
  const player = form.role === "player";
  return {
    ...known,
    name: form.name.trim(),
    role: form.role,
    isCaptain: player && form.isCaptain,
    jerseyNumber:
      player && form.jersey.trim() ? Number(form.jersey) : undefined,
    position: player ? text(form.position) : undefined,
    graduationYear:
      player && form.graduationYear.trim()
        ? Number(form.graduationYear)
        : undefined,
    highSchool: player ? text(form.highSchool) : undefined,
    commitment: player
      ? (text(form.commitment) as RosterPersonValue["commitment"])
      : undefined,
    college:
      player && form.commitment && form.commitment !== "uncommitted"
        ? text(form.college)
        : undefined,
    playerEmail: text(form.playerEmail)?.toLowerCase(),
    parentName: player ? text(form.parentName) : undefined,
    parentEmail: player ? text(form.parentEmail)?.toLowerCase() : undefined,
  };
}

/** "Commits to Example State" beside a player's class year. */
export function collegeWords(
  person: Pick<RosterPersonValue, "commitment" | "college">,
): string | undefined {
  if (person.commitment === "signed") {
    return person.college ? `Signed with ${person.college}` : "Signed";
  }
  if (person.commitment === "committed") {
    return person.college ? `Committed to ${person.college}` : "Committed";
  }
  return undefined;
}

export function sourceWords(source: RosterSourceView): string {
  if (source.outcome === "refused" || source.outcome === "nothing-found") {
    return source.note ?? "No teams or players found.";
  }
  const found = `${count(source.teams, "team")}, ${count(source.people, "person", "people")}`;
  return source.note ? `${found}. ${source.note}` : found;
}
