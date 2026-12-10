import { describe, expect, it, vi } from "vitest";
import {
  buildDrill,
  demoBuiltDrill,
  type DrillDesign,
  type DrillModel,
  type DrillReading,
} from "./build";

const design = demoBuiltDrill().design as DrillDesign;
const reading: DrillReading = {
  understanding: ["Two passers receive a serve and side out."],
  questions: [
    {
      id: "feed",
      question: "Who starts the ball?",
      why: "It decides whether a server stands across the net.",
      options: ["A player serves", "The coach tosses"],
    },
  ],
};
const input = {
  description: "Serve receive to a side-out for four players.",
  organizationId: "org",
};

function model(overrides: Partial<DrillModel> = {}): DrillModel {
  return {
    read: vi.fn(async () => reading),
    design: vi.fn(async () => design),
    ...overrides,
  };
}

describe("the drill builder", () => {
  it("builds the demo drill into a scene the court model accepts", () => {
    const drill = demoBuiltDrill();
    expect(drill.validation.issues).toEqual([]);
    expect(drill.validation.ok).toBe(true);
    // serve, pass, set, attack: counted from the rep, not from the model
    expect(drill.load.touchesPerRep).toBe(4);
    expect(drill.load.reps).toBe(50);
    expect(drill.load.touchesPerPlayer).toBe(50);
    expect(drill.descriptionMarkdown).toContain("## With fewer players");
    expect(drill.details.engagement.jobs).toEqual([
      { role: "Next server", job: "shags and feeds the cart" },
    ]);
  });

  it("asks before designing, and designs once the coach has answered", async () => {
    const asking = model();
    const first = await buildDrill(input, asking);
    expect(first.kind).toBe("questions");
    expect(asking.design).not.toHaveBeenCalled();

    const answered = await buildDrill(
      {
        ...input,
        answers: [{ question: "Who starts the ball?", answer: "A player" }],
      },
      model(),
    );
    expect(answered.kind).toBe("drill");
    expect(
      (await buildDrill({ ...input, skipQuestions: true }, model())).kind,
    ).toBe("drill");
  });

  it("sends the validator's words back and takes the repaired drawing", async () => {
    const broken: DrillDesign = {
      ...design,
      scene: {
        ...design.scene,
        slots: design.scene.slots.map((slot, index) =>
          index === 0 ? { ...slot, spot: "the-moon" } : slot,
        ),
      },
    };
    const calls = vi
      .fn<DrillModel["design"]>()
      .mockResolvedValueOnce(broken)
      .mockResolvedValueOnce(design);
    const result = await buildDrill(
      { ...input, skipQuestions: true },
      model({ design: calls }),
    );
    expect(calls).toHaveBeenCalledTimes(2);
    expect(calls.mock.calls[1]![0].problems?.join(" ")).toContain("the-moon");
    expect(result.kind === "drill" && result.drill.validation.ok).toBe(true);
  });

  it("skips the read when the coach is changing a built drill", async () => {
    const revising = model();
    await buildDrill(
      {
        ...input,
        revise: { instruction: "Make it 3 players", current: design },
      },
      revising,
    );
    expect(revising.read).not.toHaveBeenCalled();
    expect(revising.design).toHaveBeenCalledTimes(1);
  });
});
