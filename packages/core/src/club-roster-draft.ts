/**
 * What a director reviews before their rosters are kept: the teams and
 * people found so far, and what still needs a look. Shared by the review
 * screen and the server, so both say the same. Pure.
 *
 * docs/product/club-entries.md
 */
import {
  type RosterCommitment,
  type RosterReading,
  type RosterRole,
  type TeamFacts,
  teamFacts,
  CLUB_ROSTER_LIMITS,
} from "./club-roster";

export interface DraftPerson {
  readonly id: string;
  readonly name: string;
  readonly role: RosterRole;
  readonly jerseyNumber?: number;
  readonly position?: string;
  readonly isCaptain: boolean;
  readonly birthDate?: string;
  readonly graduationYear?: number;
  readonly highSchool?: string;
  readonly commitment?: RosterCommitment;
  readonly college?: string;
  readonly playerEmail?: string;
  readonly parentName?: string;
  readonly parentEmail?: string;
  readonly personId?: string;
}

export interface DraftTeam extends TeamFacts {
  readonly id: string;
  readonly name: string;
  readonly included: boolean;
  readonly clubTeamId?: string;
  readonly entryTeamId?: string;
  readonly people: readonly DraftPerson[];
}

export interface RosterDraft {
  readonly teams: readonly DraftTeam[];
}

export type RosterProblem =
  | "jersey-taken"
  | "listed-twice"
  | "no-parent-email"
  | "no-email"
  | "college-missing";

/** Two of these on one team cannot both be kept. */
export const BLOCKING_ROSTER_PROBLEMS: readonly RosterProblem[] = [
  "jersey-taken",
  "listed-twice",
];

/** "Reyes-Smith, José" and "jose reyes smith" are the same name. */
export const sameName = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Women's, men's and co-ed teams without an age are adult teams. */
export function isAdultTeam(team: TeamFacts): boolean {
  if (team.ageLimit !== undefined) return team.ageLimit > 18;
  return (
    team.gender === "women" || team.gender === "men" || team.gender === "coed"
  );
}

export function isJuniorOn(
  team: TeamFacts,
  person: Pick<DraftPerson, "role" | "birthDate">,
  now: Date,
): boolean {
  if (person.birthDate) {
    const eighteenth = `${Number(person.birthDate.slice(0, 4)) + 18}${person.birthDate.slice(4)}`;
    return now.toISOString().slice(0, 10) < eighteenth;
  }
  return person.role === "player" && !isAdultTeam(team);
}

export function rosterProblems(
  draft: RosterDraft,
  now: Date,
): Record<string, RosterProblem[]> {
  const problems: Record<string, RosterProblem[]> = {};
  for (const team of draft.teams) {
    if (!team.included) continue;
    const names = new Map<string, number>();
    const numbers = new Map<number, number>();
    for (const person of team.people) {
      const name = `${person.role === "player"}:${sameName(person.name)}`;
      names.set(name, (names.get(name) ?? 0) + 1);
      if (person.role === "player" && person.jerseyNumber !== undefined) {
        numbers.set(
          person.jerseyNumber,
          (numbers.get(person.jerseyNumber) ?? 0) + 1,
        );
      }
    }
    for (const person of team.people) {
      const found: RosterProblem[] = [];
      const plays = person.role === "player";
      if ((names.get(`${plays}:${sameName(person.name)}`) ?? 0) > 1) {
        found.push("listed-twice");
      }
      if (
        plays &&
        person.jerseyNumber !== undefined &&
        numbers.get(person.jerseyNumber)! > 1
      ) {
        found.push("jersey-taken");
      }
      if (plays) {
        if (isJuniorOn(team, person, now)) {
          if (!person.parentEmail) found.push("no-parent-email");
        } else if (!person.playerEmail) found.push("no-email");
      }
      if (
        (person.commitment === "committed" || person.commitment === "signed") &&
        !person.college
      ) {
        found.push("college-missing");
      }
      if (found.length) problems[person.id] = found;
    }
  }
  return problems;
}

export interface KnownTeam {
  readonly id: string;
  readonly name: string;
  readonly ageLimit?: number;
}

/**
 * Which known team a found one is: the same name, or the only one of its
 * age on both sides. Two "16U" teams stay a question for the director.
 */
function pairTeams(
  found: readonly { readonly name: string; readonly ageLimit?: number }[],
  known: readonly KnownTeam[],
): (string | undefined)[] {
  const taken = new Set<string>();
  const pairs = found.map((team) => {
    const match = known.find(
      (entry) =>
        !taken.has(entry.id) && sameName(entry.name) === sameName(team.name),
    );
    if (match) taken.add(match.id);
    return match?.id;
  });
  const ageOf = (team: { name: string; ageLimit?: number }) =>
    team.ageLimit ?? teamFacts(team.name).ageLimit;
  return pairs.map((pair, index) => {
    if (pair) return pair;
    const age = ageOf(found[index]!);
    if (age === undefined) return undefined;
    const open = known.filter(
      (entry) => !taken.has(entry.id) && ageOf(entry) === age,
    );
    const rivals = found.filter(
      (team, other) => !pairs[other] && ageOf(team) === age,
    );
    return open.length === 1 && rivals.length === 1 ? open[0]!.id : undefined;
  });
}

const defined = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;

/**
 * Adds what one more file said. What the director has already is kept: a new
 * file fills gaps (the emails for a roster that only had numbers) and adds
 * teams and people, and never changes or removes any.
 */
export function addReading(
  draft: RosterDraft,
  reading: RosterReading,
  options: {
    readonly now: Date;
    readonly newId: () => string;
    /** The club's own teams; only a team of the same name is taken. */
    readonly clubTeams?: readonly KnownTeam[];
    /** Teams entered in the tournament that still need a roster. */
    readonly entryTeams?: readonly KnownTeam[];
  },
): RosterDraft {
  const teams = draft.teams.map((team) => ({
    ...team,
    people: [...team.people],
  })) as (DraftTeam & { people: DraftPerson[] })[];
  for (const found of reading.teams) {
    let team = teams.find(
      (entry) => sameName(entry.name) === sameName(found.name),
    );
    if (!team) {
      if (teams.length >= CLUB_ROSTER_LIMITS.teams) continue;
      team = {
        id: options.newId(),
        name: found.name,
        ...teamFacts(found.name),
        included: true,
        people: [],
      };
      teams.push(team);
    }
    for (const { email, ...person } of found.people) {
      const junior = isJuniorOn(team, person, options.now);
      const facts = defined({
        ...person,
        // An address with no word about whose it is: a junior's is taken to
        // be the family's, never the child's.
        parentEmail: person.parentEmail ?? (junior ? email : undefined),
        playerEmail: person.playerEmail ?? (junior ? undefined : email),
      });
      const index = team.people.findIndex(
        (entry) =>
          sameName(entry.name) === sameName(person.name) &&
          (entry.role === "player") === (person.role === "player"),
      );
      if (index >= 0) {
        const known = team.people[index]!;
        team.people[index] = {
          ...facts,
          ...defined(known),
          isCaptain: known.isCaptain || (person.isCaptain ?? false),
        } as DraftPerson;
      } else if (team.people.length < CLUB_ROSTER_LIMITS.playersPerTeam) {
        team.people.push({
          ...facts,
          id: options.newId(),
          name: person.name,
          role: person.role,
          isCaptain: person.isCaptain ?? false,
        });
      }
    }
  }
  const usedClubTeams = new Set(teams.flatMap((team) => team.clubTeamId ?? []));
  const usedEntries = new Set(teams.flatMap((team) => team.entryTeamId ?? []));
  const withoutEntry = teams.filter(
    (team) => !team.entryTeamId && team.included,
  );
  const entries = pairTeams(
    withoutEntry,
    (options.entryTeams ?? []).filter((team) => !usedEntries.has(team.id)),
  );
  return {
    teams: teams.map((team) => {
      const own = team.clubTeamId
        ? undefined
        : options.clubTeams?.find(
            (entry) =>
              !usedClubTeams.has(entry.id) &&
              sameName(entry.name) === sameName(team.name),
          );
      const place = withoutEntry.indexOf(team);
      return {
        ...team,
        ...(own ? { clubTeamId: own.id } : {}),
        ...(place >= 0 && entries[place]
          ? { entryTeamId: entries[place] }
          : {}),
      };
    }),
  };
}
