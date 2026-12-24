import type { TeamListPreview } from "@duna/api";
import { parseTeamList } from "@duna/core/team-list";
import { describe, expect, it } from "vitest";
import {
  BOTH,
  NEW_PLAYER,
  namesOf,
  noAnswers,
  reviewList,
} from "./team-list-model";

const list = parseTeamList(
  [
    "\tTeam 1 (Twin Palms)\tTeam 2",
    "Open\tAna Reyes (XL)\tBo Lind",
    "Setter\tCy Moss ($75)\tDee Frost",
    "A\tEd Vale\tCy Moss",
  ].join("\n"),
).teams;

const preview = (over: Partial<TeamListPreview> = {}): TeamListPreview => ({
  room: 8,
  teamNames: [],
  matches: [],
  ...over,
});
const person = (
  personId: string,
  displayName: string,
  connection: "club" | "duna",
  entered = false,
) => ({ personId, displayName, handle: "someone", connection, entered });
const review = (
  over: Partial<TeamListPreview> = {},
  answers = noAnswers,
  teamSize = 4,
) => reviewList({ teams: list, preview: preview(over), teamSize, answers });

describe("a pasted team list", () => {
  it("looks each name up once", () => {
    expect(namesOf(list)).toEqual([
      "Ana Reyes",
      "Cy Moss",
      "Ed Vale",
      "Bo Lind",
      "Dee Frost",
    ]);
  });

  it("asks which team someone listed twice plays for, and leaves them off the other", () => {
    const asked = review();
    expect(asked.request).toBeUndefined();
    expect(asked.unanswered).toBe(1);
    expect(asked.repeats[0]!.teams.map((team) => team.name)).toEqual([
      "Twin Palms",
      "Team 2",
    ]);
    const key = asked.repeats[0]!.key;
    const answered = review({}, { people: {}, repeats: { [key]: "1" } });
    expect(answered.request?.[0]!.players.map((entry) => entry.name)).toEqual([
      "Ana Reyes",
      "Ed Vale",
    ]);
    expect(answered.request?.[1]!.players.at(-1)).toEqual({
      name: "Cy Moss",
      position: "A",
    });
    expect(answered.newPlayers).toBe(5);
  });

  it("makes two people of one name when told so", () => {
    const key = review().repeats[0]!.key;
    const both = review(
      {
        matches: [
          { name: "Cy Moss", people: [person("p1", "Cy Moss", "club")] },
        ],
      },
      { people: {}, repeats: { [key]: BOTH } },
    );
    expect(both.request?.[0]!.players[1]).toMatchObject({ personId: "p1" });
    expect(both.request?.[1]!.players.at(-1)).toMatchObject({ separate: true });
    expect(both.request?.[1]!.players.at(-1)).not.toHaveProperty("personId");
  });

  it("takes one club match as read, but asks about a Duna profile", () => {
    const repeats = { [review().repeats[0]!.key]: "0" };
    const asked = review(
      {
        matches: [
          { name: "Ana Reyes", people: [person("a", "Ana Reyes", "club")] },
          { name: "Bo Lind", people: [person("b", "Bo Lind", "duna")] },
        ],
      },
      { people: {}, repeats },
    );
    expect(asked.unanswered).toBe(1);
    expect(asked.people.map((entry) => [entry.name, entry.read])).toEqual([
      ["Ana Reyes", true],
      ["Bo Lind", false],
    ]);
    const key = asked.people[1]!.key;
    const matches = [
      { name: "Bo Lind", people: [person("b", "Bo Lind", "duna")] },
    ];
    expect(
      review({ matches }, { people: { [key]: "b" }, repeats }).request?.[1]!
        .players[0],
    ).toMatchObject({ personId: "b" });
    expect(
      review({ matches }, { people: { [key]: NEW_PLAYER }, repeats })
        .request?.[1]!.players[0],
    ).toEqual({ name: "Bo Lind", position: "Open" });
  });

  it("can't pick someone who is already on a team here", () => {
    const repeats = { [review().repeats[0]!.key]: "0" };
    const matches = [
      { name: "Bo Lind", people: [person("b", "Bo Lind", "club", true)] },
    ];
    const key = review({ matches }).people[0]!.key;
    expect(
      review({ matches }, { people: { [key]: "b" }, repeats }).request,
    ).toBeUndefined();
  });

  it("says what has to change first: room, names already used, team size", () => {
    expect(review({ room: 1 }).problems[0]).toMatch(
      /room for 1 more team and the list has 2/,
    );
    expect(review({ teamNames: ["twin palms"] }).problems).toContain(
      "Twin Palms is already a team in this division.",
    );
    expect(review({}, noAnswers, 2).problems[0]).toMatch(
      /has 3 players; a team here has room for 2/,
    );
  });

  it("says which notes are left out", () => {
    expect(review().notes).toEqual(["XL", "$75"]);
  });
});
