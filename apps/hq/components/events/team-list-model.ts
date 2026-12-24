/**
 * Adding teams from a pasted list, the pure part
 * (docs/product/team-board.md): what still needs an answer before the teams
 * can be made, and the request once everything has one. A name never proves
 * who someone is: only an exact match inside the club is taken as read.
 */
import type { TeamListImportInput, TeamListPreview } from "@duna/api";
import { comparableName, type TeamListTeam } from "@duna/core/team-list";

type Match = TeamListPreview["matches"][number]["people"][number];

export const NEW_PLAYER = "new";
export const BOTH = "both";

export interface PersonQuestion {
  readonly key: string;
  readonly name: string;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly disabled?: boolean;
  }[];
  /** What is chosen, or taken as read; absent while it needs an answer. */
  readonly value?: string;
  /** One person in the club has this name, so nobody has to be asked. */
  readonly read: boolean;
  /** Somebody with this name already plays here and can't be picked. */
  readonly entered: boolean;
}

export interface RepeatQuestion {
  readonly key: string;
  readonly name: string;
  readonly teams: readonly { readonly index: number; readonly name: string }[];
  /** A team's index, or "both" for two people with one name. */
  readonly value?: string;
}

export interface ListAnswers {
  readonly people: Readonly<Record<string, string>>;
  readonly repeats: Readonly<Record<string, string>>;
}

export const noAnswers: ListAnswers = { people: {}, repeats: {} };

export interface ListReview {
  readonly teams: readonly {
    readonly name: string;
    readonly players: readonly {
      readonly name: string;
      readonly position?: string;
      readonly state: "new" | "known" | "ask";
    }[];
  }[];
  readonly people: readonly PersonQuestion[];
  readonly repeats: readonly RepeatQuestion[];
  /** What has to change in the list or the division first. */
  readonly problems: readonly string[];
  readonly notes: readonly string[];
  readonly players: number;
  readonly newPlayers: number;
  readonly unanswered: number;
  /** The teams to send, once nothing is open. */
  readonly request?: TeamListImportInput["teams"];
}

/** Every name once, the way the lookup wants them. */
export function namesOf(teams: readonly TeamListTeam[]): string[] {
  const names = new Map<string, string>();
  for (const team of teams) {
    for (const player of team.players) {
      const key = comparableName(player.name);
      if (player.name.trim().length >= 2 && !names.has(key)) {
        names.set(key, player.name);
      }
    }
  }
  return [...names.values()];
}

/** "@ana, in your club". A handle Duna made up for a club player says nothing. */
function matchWords(person: Match): string {
  const handle = person.handle.replace(/^@/, "");
  return [
    ...(handle && !handle.startsWith("club-") ? [`@${handle}`] : []),
    person.entered
      ? "already on a team here"
      : person.connection === "club"
        ? "in your club"
        : "Duna profile",
  ].join(", ");
}

function personQuestion(
  key: string,
  name: string,
  people: readonly Match[],
  answer: string | undefined,
): PersonQuestion {
  const open = people.filter((person) => !person.entered);
  const club = open.filter((person) => person.connection === "club");
  const options = [
    ...people.map((person) => ({
      value: person.personId,
      label: `${person.displayName} (${matchWords(person)})`,
      ...(person.entered ? { disabled: true } : {}),
    })),
    { value: NEW_PLAYER, label: `Someone new called ${name}` },
  ];
  const valid = options.some(
    (option) => option.value === answer && !("disabled" in option),
  );
  // One person in the club with this name, and nobody else: taken as read.
  const read =
    people.length === 1 && club.length === 1 ? club[0]!.personId : undefined;
  const value = valid ? answer : read;
  return {
    key,
    name,
    options,
    read: Boolean(read),
    entered: people.some((person) => person.entered),
    ...(value ? { value } : {}),
  };
}

export function reviewList(input: {
  readonly teams: readonly TeamListTeam[];
  readonly preview: TeamListPreview;
  readonly teamSize: number;
  readonly answers: ListAnswers;
}): ListReview {
  const { teams, preview, teamSize, answers } = input;
  const limit = teamSize <= 2 ? teamSize : 6;
  const problems: string[] = [];
  const where = new Map<string, { name: string; teams: number[] }>();
  const notes = new Set<string>();
  teams.forEach((team, index) => {
    for (const player of team.players) {
      if (player.note) notes.add(player.note);
      const key = comparableName(player.name);
      const found = where.get(key);
      if (!found) where.set(key, { name: player.name, teams: [index] });
      else if (!found.teams.includes(index)) found.teams.push(index);
      else problems.push(`${player.name} is on ${team.name} twice.`);
    }
  });

  const matches = new Map(
    preview.matches.map((match) => [comparableName(match.name), match.people]),
  );
  const people = new Map<string, PersonQuestion>();
  for (const [key, entry] of where) {
    const found = matches.get(key);
    if (found?.length) {
      people.set(
        key,
        personQuestion(key, entry.name, found, answers.people[key]),
      );
    }
  }
  const repeats: RepeatQuestion[] = [...where]
    .filter(([, entry]) => entry.teams.length > 1)
    .map(([key, entry]) => {
      const answer = answers.repeats[key];
      const value =
        answer === BOTH || entry.teams.some((index) => String(index) === answer)
          ? answer
          : undefined;
      return {
        key,
        name: entry.name,
        teams: entry.teams.map((index) => ({
          index,
          name: teams[index]!.name,
        })),
        ...(value ? { value } : {}),
      };
    });
  const repeatOf = new Map(repeats.map((repeat) => [repeat.key, repeat]));

  const taken = new Set(preview.teamNames.map(comparableName));
  const seen = new Set<string>();
  const request = teams.map((team, index) => {
    const name = comparableName(team.name);
    if (team.name.trim().length < 2) {
      problems.push(`Team ${index + 1} needs a longer name.`);
    } else if (taken.has(name)) {
      problems.push(`${team.name} is already a team in this division.`);
    } else if (seen.has(name)) {
      problems.push(`Two teams in the list are called ${team.name}.`);
    }
    seen.add(name);
    const players = team.players.flatMap((player) => {
      const key = comparableName(player.name);
      if (player.name.trim().length < 2) {
        problems.push(`"${player.name}" on ${team.name} needs a full name.`);
      }
      const repeat = repeatOf.get(key);
      if (repeat?.value && repeat.value !== BOTH) {
        if (repeat.value !== String(index)) return [];
      }
      // Two people with one name: the first may be someone Duna knows.
      const second = repeat?.value === BOTH && repeat.teams[0]!.index !== index;
      const person = people.get(key)?.value;
      return [
        {
          name: player.name,
          ...(player.position ? { position: player.position } : {}),
          ...(!second && person && person !== NEW_PLAYER
            ? { personId: person }
            : {}),
          ...(second ? { separate: true as const } : {}),
        },
      ];
    });
    if (players.length > limit) {
      problems.push(
        `${team.name} has ${players.length} players; a team here has room for ${limit}.`,
      );
    } else if (!players.length) {
      problems.push(`${team.name} has no players left.`);
    }
    return { name: team.name, players };
  });
  if (teams.length > preview.room) {
    problems.unshift(
      preview.room === 0
        ? "This division is full. Make the field bigger, then add the list."
        : `This division has room for ${preview.room} more ${preview.room === 1 ? "team" : "teams"} and the list has ${teams.length}. Make the field bigger, then add the list.`,
    );
  }

  const unanswered =
    repeats.filter((repeat) => !repeat.value).length +
    [...people.values()].filter((person) => !person.value).length;
  const all = request.flatMap((team) => team.players);
  return {
    teams: request.map((team) => ({
      name: team.name,
      players: team.players.map((player) => {
        const key = comparableName(player.name);
        const open =
          (repeatOf.has(key) && !repeatOf.get(key)!.value) ||
          (people.has(key) && !people.get(key)!.value);
        return {
          name: player.name,
          ...(player.position ? { position: player.position } : {}),
          state: open ? "ask" : player.personId ? "known" : "new",
        };
      }),
    })),
    people: [...people.values()],
    repeats,
    problems,
    notes: [...notes],
    players: all.length,
    newPlayers: all.filter((player) => !player.personId).length,
    unanswered,
    ...(unanswered === 0 && problems.length === 0 ? { request } : {}),
  };
}
