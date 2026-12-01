/**
 * "Describe a drill" (H-DRILL): a coach's words in, Duna's proposed drill
 * scene out. Nothing here saves anything: the proposal goes back to the
 * coach, who reviews it playing, then edits, saves (with `saveVersion`, like
 * any drill) or discards it.
 *
 * The model is the training methodologist that already drafts drills
 * (`draftTrainingDrillWithModel`, no template fallback). Its sketch is the
 * earlier scene format, so it goes through the same converter the library
 * uses for older drills (`convertLegacyTrainingScene`) and is validated by
 * the scene model before it is returned. The model's output is data: zod
 * parses it, the converter copies only known fields, the validator checks
 * it; nothing in it is ever executed.
 *
 * The demo club has no model: it answers with one of Duna's example drills
 * and says so in the first assumption.
 */
import {
  convertLegacyTrainingScene,
  TRAINING_SCENE_MAX_BYTES,
  trainingSceneExamples,
  validateTrainingScene,
} from "@duna/core/training-scene";
import { log } from "@duna/observability";
import { TRPCError } from "@trpc/server";
import type {
  TrainingDrillsInterpretation,
  TrainingDrillsProposal,
} from "../../contracts/training-drills";
import type { TrainingDrill } from "../../training-contracts";

/** What the coach's words say outright. Missing means Duna assumed it. */
export interface DescriptionReading {
  readonly players?: {
    readonly min: number;
    readonly max: number;
    readonly recommended: number;
  };
  readonly durationMinutes?: number;
  readonly level?: string;
  readonly court?: "beach" | "indoor";
}

const LEVELS: readonly [RegExp, string][] = [
  [/\ball levels\b/i, "All levels"],
  [/\b(beginners?|novices?|new players)\b/i, "Beginner"],
  [/\bintermediate\b/i, "Intermediate"],
  [/\b(advanced|elite|high[- ]performance)\b/i, "Advanced"],
];

const clampInt = (value: number, low: number, high: number) =>
  Math.min(Math.max(Math.round(value), low), high);

/** Reads counts, minutes, level and court from the words. Pure. */
export function readDescription(text: string): DescriptionReading {
  const words = text.slice(0, 2000);
  const range = words.match(
    /\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*(?:players?|athletes?|people)\b/i,
  );
  const single = words.match(
    /\b(\d{1,2})[\s-]*(?:players?|athletes?|people|person)\b/i,
  );
  let players: DescriptionReading["players"];
  if (range) {
    const low = clampInt(Number(range[1]), 1, 40);
    const high = clampInt(Number(range[2]), low, 40);
    players = { min: low, max: high, recommended: low };
  } else if (single) {
    const count = clampInt(Number(single[1]), 1, 40);
    players = { min: count, max: count, recommended: count };
  }
  const minutes = words.match(/\b(\d{1,3})\s*(?:min|mins|minutes)\b/i);
  const durationMinutes = minutes
    ? clampInt(Number(minutes[1]), 1, 480)
    : undefined;
  const level = LEVELS.find(([pattern]) => pattern.test(words))?.[1];
  const court = /\bindoor\b|\bgym\b|\bhard ?court\b/i.test(words)
    ? "indoor"
    : /\bbeach\b|\bsand\b/i.test(words)
      ? "beach"
      : undefined;
  return {
    ...(players ? { players } : {}),
    ...(durationMinutes ? { durationMinutes } : {}),
    ...(level ? { level } : {}),
    ...(court ? { court } : {}),
  };
}

const DEFAULTS = {
  players: { min: 4, max: 6, recommended: 4 },
  durationMinutes: 15,
  level: "Intermediate",
  intensity: 6,
} as const;

type Rec = Record<string, unknown>;

const isRecord = (value: unknown): value is Rec =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function courtWords(scene: Rec): string {
  const type = isRecord(scene.court) ? scene.court.type : undefined;
  switch (type) {
    case "indoor":
      return "an indoor court";
    case "indoor-half":
      return "half an indoor court";
    case "beach-half":
      return "half a beach court";
    case "none":
      return "open space, no court";
    default:
      return "a beach court";
  }
}

/** The sentences a coach reads under the proposal: what Duna assumed. */
export function assumptionsFor(
  reading: DescriptionReading,
  details: TrainingDrillsProposal["details"],
  scene: Rec,
  source: TrainingDrillsProposal["source"],
): string[] {
  const out: string[] = [];
  if (source === "demo") {
    out.push(
      "This is Duna's demo club: it shows one of Duna's example drills instead of reading your words.",
    );
  }
  if (!reading.players) {
    out.push(
      `Your words don't say how many players: planned for ${details.players.min}–${details.players.max} (best with ${details.players.recommended}).`,
    );
  }
  if (!reading.durationMinutes) {
    out.push(
      `Your words don't say how long: ${details.durationMinutes} minutes.`,
    );
  }
  if (!reading.level) {
    out.push(`Your words don't give a level: ${details.level}.`);
  }
  if (!reading.court) {
    out.push(`Your words don't name a court: drawn on ${courtWords(scene)}.`);
  }
  if (source === "model") {
    out.push(
      "Positions and paths are a first sketch: each ball contact is drawn as a pass, or a toss when a coach feeds, and each run as a move. Check them on the court before you save.",
    );
  }
  return out.slice(0, 12);
}

function validationOf(scene: Rec): TrainingDrillsProposal["validation"] {
  const result = validateTrainingScene(scene);
  return {
    ok: result.ok,
    issues: result.issues
      .filter((issue) => issue.level !== "info")
      .slice(0, 12)
      .map((issue) => ({
        level: issue.level,
        message: (issue.repair
          ? `${issue.message} ${issue.repair}`
          : issue.message
        ).slice(0, 400),
      })),
  };
}

function text(value: unknown, max: number, fallback: string): string {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, max)
    : fallback;
}

/** A proposal from the model's drill: converted, enriched, validated. Pure. */
export function proposalFromDrill(
  drill: TrainingDrill,
  reading: DescriptionReading,
): TrainingDrillsProposal {
  const players = reading.players ?? {
    min: clampInt(drill.minPlayers, 1, 40),
    max: clampInt(Math.max(drill.maxPlayers, drill.minPlayers), 1, 40),
    recommended: clampInt(
      Math.min(
        Math.max(drill.recommendedPlayers, drill.minPlayers),
        Math.max(drill.maxPlayers, drill.minPlayers),
      ),
      1,
      40,
    ),
  };
  const details: TrainingDrillsProposal["details"] = {
    title: text(drill.title, 160, "Described drill"),
    focus: text(drill.focusArea, 80, "Ball Control"),
    summary: text(drill.summary, 500, ""),
    purpose: text(drill.purpose, 2000, ""),
    level: reading.level ?? text(drill.skillLevel, 80, DEFAULTS.level),
    durationMinutes:
      reading.durationMinutes ?? clampInt(drill.durationMinutes, 1, 480),
    players,
    intensity: clampInt(drill.intensity, 1, 10),
    equipment: drill.equipment
      .map((item) => item.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 20),
    coachingCues: drill.coachingCues
      .map((cue) => cue.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 20),
  };
  const converted =
    convertLegacyTrainingScene(drill.scene, {
      title: details.title,
      objective: details.purpose || details.summary,
      durationMinutes: details.durationMinutes,
      focus: details.focus,
    }) ?? {};
  const meta = isRecord(converted.meta) ? converted.meta : {};
  const scene: Rec = {
    ...converted,
    meta: {
      ...meta,
      converted: false,
      intensity: details.intensity,
      level: details.level,
      players: details.players,
    },
  };
  return {
    source: "model",
    scene,
    validation: validationOf(scene),
    details,
    assumptions: assumptionsFor(reading, details, scene, "model"),
  };
}

/** The demo club's answer: Duna's first example drill, said plainly. Pure. */
export function demoProposal(
  reading: DescriptionReading,
): TrainingDrillsProposal {
  const example = structuredClone(trainingSceneExamples[0]!) as Rec;
  const meta = isRecord(example.meta) ? example.meta : {};
  const examplePlayers = isRecord(meta.players)
    ? (meta.players as DescriptionReading["players"])
    : undefined;
  const teaching = isRecord(example.teaching) ? example.teaching : {};
  const cues = Array.isArray(teaching.cues)
    ? teaching.cues.flatMap((cue) =>
        isRecord(cue) && typeof cue.text === "string" ? [cue.text] : [],
      )
    : [];
  const details: TrainingDrillsProposal["details"] = {
    title: text(example.title, 160, "Example drill"),
    focus: "Serve-receive",
    summary: text(teaching.objective, 500, ""),
    purpose: text(teaching.objective, 2000, ""),
    level: reading.level ?? text(meta.level, 80, DEFAULTS.level),
    durationMinutes:
      reading.durationMinutes ??
      (typeof meta.durationMinutes === "number"
        ? clampInt(meta.durationMinutes, 1, 480)
        : DEFAULTS.durationMinutes),
    players: examplePlayers ?? DEFAULTS.players,
    intensity:
      typeof meta.intensity === "number"
        ? clampInt(meta.intensity, 1, 10)
        : DEFAULTS.intensity,
    equipment: ["Balls", "Pass target"],
    coachingCues: cues.slice(0, 20),
  };
  return {
    source: "demo",
    scene: example,
    validation: validationOf(example),
    details,
    assumptions: assumptionsFor(reading, details, example, "demo"),
  };
}

/** The model's input from the words, with Duna's defaults where they are silent. */
export function modelInputFor(
  description: string,
  reading: DescriptionReading,
) {
  const players = reading.players ?? DEFAULTS.players;
  return {
    description,
    discipline:
      reading.court === "indoor" ? ("indoor" as const) : ("beach-2s" as const),
    skillLevel: reading.level ?? DEFAULTS.level,
    mode: "hybrid" as const,
    playerCount: players.recommended,
    minPlayers: players.min,
    maxPlayers: players.max,
    durationMinutes: reading.durationMinutes ?? DEFAULTS.durationMinutes,
    ballCount: 2,
    intensity: DEFAULTS.intensity,
  };
}

/**
 * Runs the model and returns the proposal. `draft` is the model call
 * (injected so tests never reach a provider). Saves nothing.
 */
export async function describeDrill(
  input: { readonly description: string; readonly organizationId: string },
  draft: (
    modelInput: ReturnType<typeof modelInputFor>,
  ) => Promise<TrainingDrill>,
): Promise<TrainingDrillsProposal> {
  const reading = readDescription(input.description);
  const drill = await draft(modelInputFor(input.description, reading));
  const proposal = proposalFromDrill(drill, reading);
  if (
    Object.keys(proposal.scene).length === 0 ||
    JSON.stringify(proposal.scene).length > TRAINING_SCENE_MAX_BYTES
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Duna couldn't draw that drill. Try describing who stands where and where the ball goes.",
    });
  }
  log.info("training-drills.describe.proposed", {
    organizationId: input.organizationId,
    source: proposal.source,
    valid: proposal.validation.ok,
    issues: proposal.validation.issues.length,
  });
  return proposal;
}

/* ----------------------------------------- "Write the coaching notes" */

export interface InterpretInput {
  readonly title: string;
  readonly drawing: string;
  readonly notes?: string;
  readonly focus?: string;
  readonly level?: string;
  readonly durationMinutes: number;
  readonly players: { min: number; max: number; recommended: number };
  readonly intensity: number;
}

function variationsFrom(drill: TrainingDrill): string {
  const progression = drill.interpretation?.progression;
  return [
    drill.steps.length > 0 ? "How to run it" : undefined,
    ...drill.steps.map((step, index) => `${index + 1}. ${step}`),
    progression ? `Make it easier: ${progression.simplify}` : undefined,
    progression ? `Make it harder: ${progression.progress}` : undefined,
    progression ? `Where it fits: ${progression.programFit}` : undefined,
    progression ? `Next drill: ${progression.nextDrill}` : undefined,
    ...drill.variations.map((line) => `- ${line}`),
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n")
    .slice(0, 20_000);
}

/**
 * The classic editor's "Interpret with Sol": the methodologist reads the
 * drawing (in words) and the coach's notes and writes the coaching words.
 * `draft` is the model call (injected for tests). Saves nothing.
 */
export async function interpretDrill(
  input: InterpretInput & { readonly organizationId: string },
  draft: (
    modelInput: ReturnType<typeof modelInputFor>,
  ) => Promise<TrainingDrill>,
): Promise<TrainingDrillsInterpretation> {
  const description = [
    input.title ? `${input.title}.` : undefined,
    "The coach drew this drill; keep every contact and movement as drawn.",
    input.drawing,
    input.notes ? `Coach's notes: ${input.notes}` : undefined,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 6000);
  const drill = await draft({
    ...modelInputFor(description, {
      players: input.players,
      durationMinutes: input.durationMinutes,
      ...(input.level ? { level: input.level } : {}),
    }),
    intensity: input.intensity,
    ...(input.title ? { titleHint: input.title } : {}),
  } as ReturnType<typeof modelInputFor>);
  const result: TrainingDrillsInterpretation = {
    source: "model",
    summary: text(drill.summary, 500, ""),
    purpose: text(drill.purpose, 2000, ""),
    coachingCues: drill.coachingCues
      .map((cue) => cue.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 20),
    successCriteria: text(drill.scoring, 500, ""),
    variations: variationsFrom(drill),
  };
  log.info("training-drills.interpret.proposed", {
    organizationId: input.organizationId,
    cues: result.coachingCues.length,
  });
  return result;
}

/**
 * The demo club has no model: it writes back the drawing's own steps and
 * says so, so the flow can be tried without pretending to be Duna's AI.
 */
export function demoInterpretation(
  input: InterpretInput,
): TrainingDrillsInterpretation {
  const steps = input.drawing
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^Step \d+:/.test(line));
  return {
    source: "demo",
    summary:
      `Demo club: Duna's AI isn't used here. ${steps.length} ${steps.length === 1 ? "step" : "steps"} from your drawing.`.slice(
        0,
        500,
      ),
    purpose: input.notes?.slice(0, 2000) ?? "",
    coachingCues: [],
    successCriteria: "",
    variations: ["How to run it", ...steps].join("\n").slice(0, 20_000),
  };
}
