/**
 * Entering a club's teams, before anything is sent: which team goes in which
 * division, what is still missing, and what it adds up to. Pure; the server
 * checks and prices it all again (docs/product/club-entries.md).
 */
import type { ClubEntryDivision, ClubEntryMyClubs } from "@duna/api";
import { suggestDivision } from "@duna/core/club-roster";

export const NEW_CLUB = "new";

export interface TeamPick {
  /** Only for this page: rows keep their place while they are edited. */
  readonly key: string;
  readonly name: string;
  readonly divisionId?: string;
  /** Chosen by the person: typing the name no longer moves it. */
  readonly chosen?: boolean;
  readonly clubTeamId?: string;
}

export interface EnterDraft {
  /** One of the person's clubs, `NEW_CLUB`, or nothing chosen yet. */
  readonly club?: string;
  readonly clubName: string;
  readonly clubWebsite: string;
  readonly teams: readonly TeamPick[];
}

export type MyClub = ClubEntryMyClubs["clubs"][number];

const choices = (divisions: readonly ClubEntryDivision[]) =>
  divisions.map((division) => ({
    id: division.id,
    name: division.name,
    ageLimit: division.ageLimit,
    gender: division.gender,
    open: !division.closed,
  }));

/** Typing "16 Gold" puts the team in 16U, until the person picks another. */
export function nameTeam(
  pick: TeamPick,
  name: string,
  divisions: readonly ClubEntryDivision[],
): TeamPick {
  if (pick.chosen) return { ...pick, name };
  return {
    ...pick,
    name,
    divisionId: name.trim()
      ? suggestDivision({ name }, choices(divisions))
      : undefined,
  };
}

export function pickClubTeam(
  key: string,
  team: MyClub["teams"][number],
  divisions: readonly ClubEntryDivision[],
): TeamPick {
  return {
    key,
    name: team.name,
    clubTeamId: team.id,
    divisionId: suggestDivision(team, choices(divisions)),
  };
}

export type EnterProblem =
  | { readonly at: "club" | "clubName" | "teams"; readonly words: string }
  | {
      readonly at: "team";
      readonly key: string;
      readonly field: "name" | "division";
      readonly words: string;
    };

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Everything missing, in the order it appears on the page. */
export function enterProblems(
  draft: EnterDraft,
  divisions: readonly ClubEntryDivision[],
): EnterProblem[] {
  const problems: EnterProblem[] = [];
  if (!draft.club) problems.push({ at: "club", words: "Choose your club." });
  if (draft.club === NEW_CLUB && draft.clubName.trim().length < 2) {
    problems.push({ at: "clubName", words: "Enter your club's name." });
  }
  if (draft.teams.length === 0) {
    problems.push({ at: "teams", words: "Add at least one team." });
  }
  const used = new Map<string, number>();
  const names = new Set<string>();
  for (const team of draft.teams) {
    const field = (words: string, field: "name" | "division") =>
      problems.push({ at: "team", key: team.key, field, words });
    const name = team.name.trim();
    if (!name) {
      field("Name this team.", "name");
      continue;
    }
    const division = divisions.find((item) => item.id === team.divisionId);
    const taken = `${team.divisionId}:${name.toLowerCase()}`;
    if (names.has(taken)) {
      field("Two teams in one division can't share a name.", "name");
    }
    names.add(taken);
    if (!division) {
      field("Choose a division.", "division");
      continue;
    }
    const count = (used.get(division.id) ?? 0) + 1;
    used.set(division.id, count);
    if (division.closed === "full" || division.placesLeft === 0) {
      field(`${division.name} is full.`, "division");
    } else if (division.closed) {
      field(`${division.name} is for the host's members.`, "division");
    } else if (count > division.placesLeft) {
      field(
        `${division.name} has ${plural(division.placesLeft, "place")} left.`,
        "division",
      );
    }
  }
  return problems;
}

/** The entry fees, before anything the payment page adds. */
export function entrySubtotal(
  draft: EnterDraft,
  divisions: readonly ClubEntryDivision[],
): number {
  const prices = new Map(
    divisions.map((division) => [division.id, division.teamPriceMinor]),
  );
  return draft.teams.reduce(
    (sum, team) => sum + (prices.get(team.divisionId ?? "") ?? 0),
    0,
  );
}

export function divisionLine(
  division: ClubEntryDivision,
  price: string,
): string {
  const left =
    division.closed === "full"
      ? "Full"
      : division.closed
        ? "Members only"
        : `${plural(division.placesLeft, "place")} left`;
  return `${division.name} · ${price} · ${left}`;
}

const key = (slug: string) => `duna.enter-club.${slug}`;

/** Kept in this browser tab while the person signs in, and nowhere else. */
export function keepDraft(slug: string, draft: EnterDraft): void {
  try {
    sessionStorage.setItem(key(slug), JSON.stringify(draft));
  } catch {
    // A private window without storage: the person types it again.
  }
}

export function clearDraft(slug: string): void {
  try {
    sessionStorage.removeItem(key(slug));
  } catch {
    // Nothing was stored.
  }
}

export function readDraft(slug: string): EnterDraft | undefined {
  try {
    const stored = JSON.parse(
      sessionStorage.getItem(key(slug)) ?? "null",
    ) as EnterDraft | null;
    if (!stored || !Array.isArray(stored.teams)) return undefined;
    return {
      club: typeof stored.club === "string" ? stored.club : undefined,
      clubName: String(stored.clubName ?? ""),
      clubWebsite: String(stored.clubWebsite ?? ""),
      teams: stored.teams
        .filter((team) => typeof team?.key === "string")
        .map((team) => ({ ...team, name: String(team.name ?? "") })),
    };
  } catch {
    return undefined;
  }
}
