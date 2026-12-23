import {
  trainingTeamsDemo as demo,
  trainingTeamsDemoIds,
  trainingTeamsDemoPreview,
} from "@duna/core/demo/training-teams";
import { trainingProgramsDemoIds } from "@duna/core/demo/training-programs";
import { describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../context";
import { createCaller } from "../router";
import {
  trainingTeamsAttendeesSchema,
  trainingTeamsChangesSchema,
  trainingTeamsDraftSchema,
  trainingTeamsMyResultsSchema,
  trainingTeamsMyTeamsSchema,
  trainingTeamsNoticesSchema,
  trainingTeamsOpenTryoutsSchema,
  trainingTeamsPublishCheckSchema,
  trainingTeamsRevealPreviewSchema,
  trainingTeamsRevealSchema,
  trainingTeamsScoreSchema,
  trainingTeamsTeamPageSchema,
  trainingTeamsTryoutsSchema,
} from "./training-teams";

vi.mock("../services/data-source", () => ({ usesDemoData: () => true }));

describe("training-teams demo fixtures", () => {
  it("parse with the contract", () => {
    trainingTeamsTryoutsSchema.parse(demo.tryouts);
    trainingTeamsAttendeesSchema.parse(demo.attendees);
    trainingTeamsDraftSchema.parse(demo.draft);
    trainingTeamsDraftSchema.parse(demo.published);
    trainingTeamsPublishCheckSchema.parse(demo.publishCheck);
    trainingTeamsChangesSchema.parse(demo.changes);
    trainingTeamsMyTeamsSchema.parse(demo.myTeams);
    trainingTeamsOpenTryoutsSchema.parse(demo.openTryouts);
    trainingTeamsMyResultsSchema.parse(demo.myResults);
    trainingTeamsRevealSchema.parse(demo.reveal);
    trainingTeamsRevealSchema.parse(demo.notPlacedReveal);
    trainingTeamsRevealPreviewSchema.parse(
      trainingTeamsDemoPreview(
        demo.draft.teams[1]!.players[0]!.person.personId,
      ),
    );
    trainingTeamsTeamPageSchema.parse(demo.teamPage);
    trainingTeamsNoticesSchema.parse(demo.notices);
  });

  it("sit on the training programs' demo programs", () => {
    expect(trainingTeamsDemoIds.program).toBe(
      trainingProgramsDemoIds.activeProgram,
    );
    expect(demo.notPlacedReveal.nextProgram.programId).toBe(
      trainingProgramsDemoIds.draftProgram,
    );
    expect(demo.myResults.items.map((card) => card.state)).toEqual([
      "sealed",
      "not-placed",
    ]);
  });

  it("hold the Fall competition build numbers", () => {
    expect(demo.tryout.counts).toEqual({
      signedUp: 27,
      attended: 24,
      absent: 3,
      paying: 0,
    });
    expect(demo.attendees.items).toHaveLength(27);
    expect(
      demo.attendees.items.filter((item) => item.attendance === "attended"),
    ).toHaveLength(24);
    const [tide, swell] = demo.draft.teams;
    expect(tide).toMatchObject({ name: "Tide", players: { length: 10 } });
    expect(
      tide!.coaches.map((coach) => [coach.person.displayName, coach.role]),
    ).toEqual([
      ["Maya Rivera", "head"],
      ["Theo Park", "assistant"],
    ]);
    expect(swell).toMatchObject({ name: "Swell", players: { length: 9 } });
    expect(swell!.coaches[0]!.person.displayName).toBe("Alex Chen");
    expect(demo.draft.unplaced).toHaveLength(8);
    expect(demo.myResults.items[0]!.state).toBe("sealed");
  });

  it("never names a team on the sealed card or the results notice", () => {
    expect(JSON.stringify(demo.myResults)).not.toMatch(/Tide|Swell/);
    expect(JSON.stringify(demo.notices)).not.toMatch(/Tide|Swell/);
  });
});

describe("training-teams contract", () => {
  it("takes scores from 1 to 5 in half steps", () => {
    expect(trainingTeamsScoreSchema.safeParse(3.5).success).toBe(true);
    expect(trainingTeamsScoreSchema.safeParse(3.25).success).toBe(false);
    expect(trainingTeamsScoreSchema.safeParse(0.5).success).toBe(false);
    expect(trainingTeamsScoreSchema.safeParse(5.5).success).toBe(false);
  });
});

describe("training-teams router in demo mode", () => {
  const caller = () =>
    createCaller(createApiContext({ actor: createDemoActor() }));

  it("serves the operator draft and the player's published result", async () => {
    const operator = caller().operator.trainingTeams;
    const draft = await operator.draft({
      programId: trainingTeamsDemoIds.program,
    });
    expect(draft.status).toBe("draft");
    // A second change, sent with the version the first returned, saves too.
    const first = await operator.renameTeam({
      programId: trainingTeamsDemoIds.program,
      version: draft.version,
      teamId: trainingTeamsDemoIds.tide,
      name: "Tide Blue",
    });
    expect(first.outcome).toBe("saved");
    const second = await operator.renameTeam({
      programId: trainingTeamsDemoIds.program,
      version: first.draft.version,
      teamId: trainingTeamsDemoIds.tide,
      name: "Tide",
    });
    expect(second).toMatchObject({
      outcome: "saved",
      draft: { version: draft.version + 2 },
    });
    const stale = await operator.renameTeam({
      programId: trainingTeamsDemoIds.program,
      version: draft.version - 1,
      teamId: trainingTeamsDemoIds.tide,
      name: "Tide Blue",
    });
    expect(stale.outcome).toBe("stale");
    const check = await operator.publishCheck({
      programId: trainingTeamsDemoIds.program,
    });
    expect(check.guardians).toEqual({ placed: 18, withNotPlaced: 23 });
    const preview = await operator.previewReveal({
      programId: trainingTeamsDemoIds.program,
      personId: demo.draft.teams[1]!.players[0]!.person.personId,
    });
    expect(preview.team.name).toBe("Swell");
    expect(JSON.stringify(preview)).not.toMatch(/"(score|averageScore|note)"/);
    const published = await operator.publishNow({
      programId: trainingTeamsDemoIds.program,
      version: draft.version,
      notPlaced: { mode: "do-not-notify" },
    });
    expect(published.draft.status).toBe("published");

    const player = caller().player.trainingTeams;
    const results = await player.myResults();
    const reveal = await player.openResult({
      resultId: results.items[0]!.resultId,
    });
    expect(reveal.outcome).toBe("made");
    const page = await player.teamPage({ teamId: trainingTeamsDemoIds.tide });
    expect(page.headCoach?.displayName).toBe("Maya Rivera");
    expect(page.resultId).toBe(trainingTeamsDemoIds.result);
    const notPlaced = await player.openResult({
      resultId: trainingTeamsDemoIds.notPlacedResult,
    });
    expect(notPlaced).toMatchObject({
      outcome: "not-placed",
      club: { slug: expect.any(String) },
    });
    expect(JSON.stringify(await player.openTryouts({}))).not.toMatch(/score/i);
  });
});
