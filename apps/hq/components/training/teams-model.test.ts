import { trainingTeamsColourKeySchema } from "@duna/api";
import { trainingTeamsDemo } from "@duna/core/demo/training-teams";
import { describe, expect, it } from "vitest";
import {
  answerByProblem,
  answerCounts,
  applyOp,
  type Draft,
  type DraftOp,
  invitationWords,
  nextColour,
  opProblem,
  publishAudience,
  publishTimeProblem,
  teamColours,
  teammateName,
  whoIsTold,
} from "./teams-model";

const draft = trainingTeamsDemo.draft as unknown as Draft;
const [tide, swell] = draft.teams as [Draft["teams"][0], Draft["teams"][0]];
const unplaced = draft.unplaced[0]!;
const onTide = tide.players[1]!;

describe("teams model", () => {
  it("maps exactly the API's eight colours, none of them Solar", () => {
    expect(teamColours.map((colour) => colour.key).sort()).toEqual(
      [...trainingTeamsColourKeySchema.options].sort(),
    );
    expect(teamColours.some((colour) => /solar|live/i.test(colour.token))).toBe(
      false,
    );
    expect(nextColour(draft.teams)).not.toBe("tide");
  });

  it("applies each change once: the server's saved draft is left as it is", () => {
    const ops: DraftOp[] = [
      { kind: "place", personId: unplaced.person.personId, teamId: swell.id },
      { kind: "move", personId: onTide.person.personId, teamId: swell.id },
      { kind: "unplace", personId: onTide.person.personId },
      {
        kind: "set-coach",
        teamId: swell.id,
        person: tide.coaches[1]!.person,
        role: "head",
      },
      { kind: "rename", teamId: tide.id, name: "Riptide" },
      { kind: "limit", teamId: tide.id, playerLimit: null },
      { kind: "delete-team", teamId: swell.id },
    ];
    for (const op of ops) {
      const once = applyOp(draft, op);
      expect(applyOp(once, op)).toEqual(once);
    }
  });

  it("places, moves and returns players without losing anyone", () => {
    const count = (d: Draft) =>
      d.unplaced.length + d.teams.reduce((n, t) => n + t.players.length, 0);
    const placed = applyOp(draft, {
      kind: "place",
      personId: unplaced.person.personId,
      teamId: swell.id,
    });
    expect(placed.teams[1]!.players.at(-1)!.person).toEqual(unplaced.person);
    expect(count(placed)).toBe(count(draft));
    const moved = applyOp(placed, {
      kind: "move",
      personId: onTide.person.personId,
      teamId: swell.id,
    });
    expect(moved.teams[0]!.players).toHaveLength(tide.players.length - 1);
    const back = applyOp(moved, {
      kind: "unplace",
      personId: onTide.person.personId,
    });
    expect(
      back.unplaced.some((p) => p.person.personId === onTide.person.personId),
    ).toBe(true);
    // People who came stay ahead of people who did not.
    const firstAbsent = back.unplaced.findIndex((p) => !p.attended);
    expect(back.unplaced.slice(firstAbsent).every((p) => !p.attended)).toBe(
      true,
    );
  });

  it("makes the old head coach an assistant when a new head is set", () => {
    const next = applyOp(draft, {
      kind: "set-coach",
      teamId: tide.id,
      person: {
        personId: "00000000-0000-4000-8000-000000000999",
        displayName: "Kim Lee",
      },
      role: "head",
    });
    const heads = next.teams[0]!.coaches.filter((c) => c.role === "head");
    expect(heads.map((c) => c.person.displayName)).toEqual(["Kim Lee"]);
    expect(next.teams[0]!.coaches).toHaveLength(tide.coaches.length + 1);
  });

  it("refuses a full team and anything while scheduled, in words", () => {
    const full = applyOp(draft, {
      kind: "limit",
      teamId: swell.id,
      playerLimit: swell.players.length,
    });
    expect(
      opProblem(full, {
        kind: "place",
        personId: unplaced.person.personId,
        teamId: swell.id,
      }),
    ).toMatch(/Swell is full/);
    expect(
      opProblem(
        { ...draft, status: "scheduled" },
        { kind: "rename", teamId: tide.id, name: "X" },
      ),
    ).toMatch(/Unschedule/);
    expect(
      opProblem(draft, {
        kind: "create-team",
        name: "tide",
        colourKey: "dusk",
      }),
    ).toMatch(/already a team/);
  });

  it("says who is told after publishing", () => {
    expect(
      whoIsTold(draft, {
        kind: "move",
        personId: onTide.person.personId,
        teamId: swell.id,
      }),
    ).toMatch(/quiet notice.*You've moved to Swell.*No push/);
    expect(
      whoIsTold(draft, { kind: "unplace", personId: onTide.person.personId }),
    ).toMatch(/Nobody is notified/);
    expect(
      whoIsTold(draft, {
        kind: "remove-coach",
        teamId: swell.id,
        personId: "x",
      }),
    ).toMatch(/9 players on Swell and the verified guardians/);
  });

  it("counts who publishing tells, with or without the not-placed note", () => {
    const withNote = publishAudience(draft, { count: 5, notify: true });
    expect(withNote.players).toBe(24);
    expect(withNote.sentence).toMatch(/19 players on 2 teams/);
    const quiet = publishAudience(draft, { count: 5, notify: false });
    expect(quiet.players).toBe(19);
    expect(quiet.sentence).toMatch(/not the 5/);
  });

  it("says how many verified guardians are told when the check counts them", () => {
    expect(
      publishAudience(draft, { count: 5, notify: true }, 23).sentence,
    ).toMatch(/and 23 verified guardians of the juniors among them\.$/);
    expect(
      publishAudience(draft, { count: 5, notify: false }, 1).sentence,
    ).toMatch(/and 1 verified guardian of the juniors/);
    expect(
      publishAudience(draft, { count: 5, notify: false }, 0).sentence,
    ).toMatch(/No junior among them has a verified guardian/);
  });

  it("takes a publish time between a minute and 90 days ahead", () => {
    const now = Date.parse("2026-12-02T18:00:00Z");
    expect(publishTimeProblem(undefined, now)).toMatch(/Choose/);
    expect(publishTimeProblem(now + 30_000, now)).toMatch(/minute/);
    expect(publishTimeProblem(now + 91 * 86_400_000, now)).toMatch(/90 days/);
    expect(publishTimeProblem(now + 3_600_000, now)).toBeUndefined();
  });

  it("shows a junior to teammates as first name and last initial", () => {
    expect(
      teammateName({ personId: "a", displayName: "Ada Lovelace" }, true),
    ).toBe("Ada L.");
    expect(
      teammateName({ personId: "a", displayName: "Ada Lovelace" }, false),
    ).toBe("Ada Lovelace");
  });
});

describe("asking families to accept", () => {
  const asks: Draft = {
    ...draft,
    asksToAccept: true,
    answerBy: "2027-01-09T04:00:00.000Z",
    timezone: "America/Los_Angeles",
  };

  it("counts who accepted, who has not answered and who said no", () => {
    const [first, second, ...rest] = tide.players;
    const counted = answerCounts({
      ...asks,
      declined: [],
      teams: [
        {
          ...tide,
          players: [
            { ...first!, answer: "accepted" },
            { ...second!, answer: "pending" },
            ...rest.map((player) => ({ ...player, answer: undefined })),
          ],
        },
      ],
    });
    expect(counted).toEqual({ accepted: 1, waiting: 1, declined: 0 });
  });

  it("says whether families answer, and by when in the program's zone", () => {
    expect(invitationWords({ ...asks, asksToAccept: false })).toMatch(
      /^Players are on their team as soon as you publish/,
    );
    expect(invitationWords({ ...asks, answerBy: undefined })).toContain(
      "No last day",
    );
    expect(invitationWords(asks)).toMatch(/Jan.*8|8.*Jan/);
  });

  it("wants a last day still to come, after the teams are out", () => {
    const now = Date.parse("2027-01-01T00:00:00.000Z");
    expect(answerByProblem({}, undefined, now)).toBeTruthy();
    expect(answerByProblem({}, now - 1, now)).toContain("still to come");
    expect(
      answerByProblem(
        { publishAt: "2027-01-05T00:00:00.000Z" },
        now + 60_000,
        now,
      ),
    ).toContain("after the teams are published");
    expect(answerByProblem({}, now + 60_000, now)).toBeUndefined();
  });
});
