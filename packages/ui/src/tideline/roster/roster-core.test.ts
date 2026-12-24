import { describe, expect, it } from "vitest";
import {
  collegeWords,
  formOf,
  formProblems,
  givePlace,
  inRosterOrder,
  personFrom,
  putPerson,
  type RosterDraftValue,
  type RosterPersonValue,
  tallyTeam,
} from "./roster-core";
import { firstInvites, type InvitePerson, sentWords } from "./invite-list";

const person = (
  id: string,
  more: Partial<RosterPersonValue> = {},
): RosterPersonValue => ({
  id,
  name: `Player ${id}`,
  role: "player",
  isCaptain: false,
  ...more,
});
const draft: RosterDraftValue = {
  teams: [
    {
      id: "a",
      name: "16 Gold",
      included: true,
      entryTeamId: "place-1",
      people: [person("1", { isCaptain: true, jerseyNumber: 9 }), person("2")],
    },
    { id: "b", name: "15 Gold", included: true, people: [] },
  ],
};

describe("roster review", () => {
  it("keeps one captain a team", () => {
    const next = putPerson(draft, "a", person("2", { isCaptain: true }));
    expect(next.teams[0]!.people.map((p) => p.isCaptain)).toEqual([
      false,
      true,
    ]);
  });

  it("gives a tournament place to one roster only", () => {
    const next = givePlace(draft, "b", "place-1");
    expect(next.teams.map((team) => team.entryTeamId)).toEqual([
      undefined,
      "place-1",
    ]);
  });

  it("orders by number, then players without one, then staff", () => {
    const people = [
      person("c", { role: "head-coach" }),
      person("x"),
      person("y", { jerseyNumber: 0 }),
    ];
    expect(inRosterOrder(people).map((p) => p.id)).toEqual(["y", "x", "c"]);
  });

  it("keeps what the form does not show and drops what no longer applies", () => {
    const known = person("1", {
      birthDate: "2010-02-03",
      jerseyNumber: 4,
      college: "Example State",
      commitment: "committed",
    });
    const kept = personFrom(formOf(known), known);
    expect(kept).toMatchObject({
      birthDate: "2010-02-03",
      jerseyNumber: 4,
      college: "Example State",
    });
    const coach = personFrom({ ...formOf(known), role: "head-coach" }, known);
    expect(coach.jerseyNumber).toBeUndefined();
    expect(coach.college).toBeUndefined();
  });

  it("asks for a name, a real number, a year and an address", () => {
    expect(
      Object.keys(
        formProblems({
          ...formOf(),
          jersey: "100",
          graduationYear: "29",
          parentEmail: "someone@",
        }),
      ),
    ).toEqual(["name", "jersey", "graduationYear", "parentEmail"]);
  });

  it("counts only the teams that are kept", () => {
    const problems = {
      "1": ["jersey-taken" as const],
      "2": ["no-email" as const],
    };
    const team = draft.teams[0]!;
    expect(tallyTeam(team, problems, new Set(["1"]))).toEqual({
      players: 2,
      staff: 0,
      blocking: 1,
      withoutEmail: 1,
      onDuna: 1,
    });
    expect(
      tallyTeam({ ...team, included: false }, problems, new Set()).blocking,
    ).toBe(0);
  });

  it("says where a player is committed", () => {
    expect(collegeWords({ commitment: "committed", college: "Example" })).toBe(
      "Committed to Example",
    );
    expect(collegeWords({ commitment: "uncommitted" })).toBeUndefined();
  });
});

describe("invitations", () => {
  const invite = (
    personId: string,
    state: InvitePerson["state"],
    canSend = true,
  ): InvitePerson => ({
    personId,
    displayName: personId,
    teamName: "16 Gold",
    recipient: "guardian",
    state,
    onDuna: false,
    canSend,
  });

  it("chooses those not written to yet, never a second email", () => {
    expect(
      firstInvites([
        invite("new", "ready"),
        invite("sent", "sent"),
        invite("failed", "failed"),
        invite("joined", "joined", false),
        invite("none", "needs-email", false),
      ]),
    ).toEqual(["new", "failed"]);
  });

  it("says what went out", () => {
    expect(sentWords({ sent: 1, queued: 0, failed: 0 })).toBe(
      "1 invitation sent",
    );
    expect(sentWords({ sent: 2, queued: 40, failed: 1 })).toContain(
      "42 invitations on the way. 1 didn't go out",
    );
  });
});
