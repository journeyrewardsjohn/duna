import { trainingDrillsSaveVersionInputSchema } from "@duna/api";
import { validateTrainingScene } from "@duna/core/training-scene";
import { describe, expect, it } from "vitest";
import {
  acceptProposal,
  infoProblems,
  newEditorState,
  saveInputFrom,
  saveProblems,
} from "./drill-editor-model";
import { commit, historyOf, undo } from "./scene-draft";

const named = () => {
  const state = newEditorState();
  return {
    ...state,
    info: {
      ...state.info,
      title: "Triangle",
      focus: "Serve-receive",
      purpose: "Pass to the target.",
    },
  };
};

describe("drill editor state", () => {
  it("a proposal becomes editor state only, and undo takes it back", () => {
    const start = named();
    const proposal = {
      source: "demo" as const,
      scene: { ...start.doc, title: "Duna's drill" },
      validation: { ok: true, issues: [] },
      details: {
        title: "Duna's drill",
        focus: "Ball control",
        summary: "",
        purpose: "Control the ball.",
        level: "Beginner",
        durationMinutes: 12,
        players: { min: 2, max: 4, recommended: 2 },
        intensity: 4,
        equipment: ["Balls"],
        coachingCues: ["Quiet platform"],
      },
      assumptions: [],
    };
    let history = historyOf(start);
    history = commit(history, acceptProposal(history.present, proposal));
    expect(history.present.info.title).toBe("Duna's drill");
    expect(history.present.doc.title).toBe("Duna's drill");
    expect(undo(history).present).toEqual(start);
  });

  it("saves a valid saveVersion input with the scene carrying the words", () => {
    const state = named();
    expect(saveProblems(state)).toEqual([]);
    const input = saveInputFrom(state, {
      idempotencyKey: "00000000-0000-4000-8000-000000000001",
    });
    expect(trainingDrillsSaveVersionInputSchema.safeParse(input).success).toBe(
      true,
    );
    expect(validateTrainingScene(input.scene).ok).toBe(true);
    expect((input.scene as { title: string }).title).toBe("Triangle");
  });

  it("keeps an adapted drill's source only with the right confirmed", () => {
    const state = named();
    const sourced = {
      ...state,
      info: {
        ...state.info,
        sourceOn: true,
        sourceName: "Club manual",
        sourceUrl: "https://example.org/manual",
        sourceLicense: "Owned by our club",
        sourceRights: false,
      },
    };
    expect(infoProblems(sourced.info)).toContain(
      "Confirm the club may adapt and store the source.",
    );
    const confirmed = {
      ...sourced,
      info: { ...sourced.info, sourceRights: true },
    };
    const input = saveInputFrom(confirmed, {
      idempotencyKey: "00000000-0000-4000-8000-000000000002",
    });
    expect(input.source).toMatchObject({
      name: "Club manual",
      rightsConfirmed: true,
    });
    expect(trainingDrillsSaveVersionInputSchema.safeParse(input).success).toBe(
      true,
    );
  });
});
