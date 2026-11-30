import { validateTrainingScene } from "@duna/core/training-scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoActor } from "../../context";
import { createCaller } from "../../router";
import { draftTrainingDrill } from "../../training-service";
import {
  demoProposal,
  describeDrill,
  interpretDrill,
  modelInputFor,
  proposalFromDrill,
  readDescription,
} from "./describe";

const words =
  "3 player serve receive, passer rotates after each ball, 15 minutes, intermediate";

describe("readDescription", () => {
  it("reads counts, minutes, level and court that the words say", () => {
    expect(readDescription(words)).toEqual({
      players: { min: 3, max: 3, recommended: 3 },
      durationMinutes: 15,
      level: "Intermediate",
    });
    expect(
      readDescription("4-6 players on the indoor court for 20 mins, beginners"),
    ).toEqual({
      players: { min: 4, max: 6, recommended: 4 },
      durationMinutes: 20,
      level: "Beginner",
      court: "indoor",
    });
    expect(readDescription("pepper with a partner")).toEqual({});
  });
});

describe("a proposal", () => {
  const previous = {
    gateway: process.env.AI_GATEWAY_API_KEY,
    oidc: process.env.VERCEL_OIDC_TOKEN,
  };
  beforeEach(() => {
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.VERCEL_OIDC_TOKEN;
  });
  afterEach(() => {
    if (previous.gateway !== undefined)
      process.env.AI_GATEWAY_API_KEY = previous.gateway;
    if (previous.oidc !== undefined)
      process.env.VERCEL_OIDC_TOKEN = previous.oidc;
  });

  it("converts the model's sketch into a validated v2 scene and says what it assumed", async () => {
    // The methodologist's shape, here from its deterministic draft (no model).
    const drill = await draftTrainingDrill(
      modelInputFor(words, readDescription(words)),
      new Date("2026-11-28T12:00:00.000Z"),
    );
    const draft = vi.fn(async () => drill);
    const proposal = await describeDrill(
      { description: words, organizationId: "org" },
      draft,
    );
    expect(draft).toHaveBeenCalledTimes(1);
    expect(proposal.source).toBe("model");
    expect(proposal.scene.schema).toBe("duna.drill/2");
    expect(proposal.validation.ok).toBe(
      validateTrainingScene(proposal.scene).ok,
    );
    expect(proposal.details).toMatchObject({
      durationMinutes: 15,
      level: "Intermediate",
      players: { min: 3, max: 3, recommended: 3 },
    });
    // The words gave players, minutes and level; the court was assumed.
    expect(proposal.assumptions.join(" ")).toMatch(/don't name a court/);
    expect(proposal.assumptions.join(" ")).not.toMatch(/how many players/);
    expect(proposal.assumptions.join(" ")).toMatch(/first sketch/);
  });

  it("treats a hostile model answer as data: unknown fields never reach the scene", async () => {
    const drill = await draftTrainingDrill(
      modelInputFor(words, {}),
      new Date("2026-11-28T12:00:00.000Z"),
    );
    const hostile = {
      ...drill,
      scene: {
        ...drill.scene,
        positions: drill.scene.positions.map((position) => ({
          ...position,
          onClick: "fetch('https://example.invalid')",
        })),
        script: "<script>alert(1)</script>",
      },
    };
    const proposal = proposalFromDrill(hostile, {});
    const text = JSON.stringify(proposal.scene);
    expect(text).not.toContain("onClick");
    expect(text).not.toContain("<script>");
  });

  it("writes the coaching words from the coach's drawing (the classic Interpret with Sol)", async () => {
    const drawing =
      "P1 (Passer) starts at the deep left of side A.\nStep 1: C (Coach) tosses to P1 (Passer)\nStep 2: P1 (Passer) passes to the target";
    const drill = await draftTrainingDrill(
      modelInputFor(`Triangle. ${drawing}`, {}),
      new Date("2026-11-28T12:00:00.000Z"),
    );
    const draft = vi.fn(async (...args: unknown[]) => {
      void args;
      return drill;
    });
    const written = await interpretDrill(
      {
        organizationId: "org",
        title: "Triangle",
        drawing,
        durationMinutes: 12,
        players: { min: 3, max: 3, recommended: 3 },
        intensity: 5,
      },
      draft,
    );
    const call = draft.mock.calls[0]![0] as { description: string };
    expect(call.description).toContain("Step 2: P1 (Passer) passes");
    expect(written.source).toBe("model");
    expect(written.coachingCues.length).toBeGreaterThan(0);
    expect(written.variations).toContain("How to run it");
  });

  it("the demo club says it shows an example instead of reading the words", () => {
    const proposal = demoProposal(readDescription(words));
    expect(proposal.source).toBe("demo");
    expect(proposal.validation.ok).toBe(true);
    expect(proposal.assumptions[0]).toMatch(/demo club/);
    expect(proposal.details.durationMinutes).toBe(15);
  });
});

describe("operator.trainingDrills.describe", () => {
  const previousDatabaseUrl = process.env.DATABASE_URL;
  beforeEach(() => {
    delete process.env.DATABASE_URL;
  });
  afterEach(() => {
    if (previousDatabaseUrl !== undefined)
      process.env.DATABASE_URL = previousDatabaseUrl;
  });

  function caller(role: "coach" | "front-desk") {
    return createCaller({
      actor: createDemoActor([role]),
      requestId: crypto.randomUUID(),
      now: new Date("2026-11-28T12:00:00.000Z"),
    });
  }

  it("answers a proposal in the demo club and reports availability", async () => {
    const coach = caller("coach");
    await expect(
      coach.operator.trainingDrills.describeAvailability(),
    ).resolves.toEqual({ enabled: true, configured: true, demo: true });
    const proposal = await coach.operator.trainingDrills.describe({
      description: words,
    });
    expect(proposal.source).toBe("demo");
    expect(proposal.validation.ok).toBe(true);
    const notes = await coach.operator.trainingDrills.interpret({
      title: "Triangle",
      drawing: "Step 1: P1 (Passer) passes to P2 (Setter)",
      durationMinutes: 12,
      players: { min: 2, max: 4, recommended: 2 },
      intensity: 5,
    });
    expect(notes.source).toBe("demo");
    expect(notes.summary).toMatch(/Demo club/);
  });

  it("is for people who may write drills", async () => {
    await expect(
      caller("front-desk").operator.trainingDrills.describe({
        description: words,
      }),
    ).rejects.toThrow();
  });
});
