/**
 * The drill builder's two model calls, through the same AI gateway client
 * Ask Duna and club setup use. The instructions are fixed; the coach's words
 * travel only as a JSON data field in the user turn; the agents have no
 * tools and one turn; the schema is their only output.
 */
import { Agent, OpenAIProvider, Runner } from "@openai/agents";
import { resolveDunaAiGatewayCredential } from "../../duna-ai";
import { resolveDunaAiModel } from "../../duna-ai-support";
import { withProviderCall } from "../../observability";
import {
  designerInstructions,
  drillDesignSchema,
  type DrillModel,
  type DrillModelInput,
  drillReadingSchema,
  readerInstructions,
} from "./build";

const READ_TIMEOUT_MS = 60_000;
const DESIGN_TIMEOUT_MS = 180_000;

/** Whether Duna's AI can build drills here (no value is read out). */
export function drillModelConfigured(): boolean {
  return Boolean(resolveDunaAiGatewayCredential());
}

function drillModelName(): string {
  return resolveDunaAiModel(
    process.env.DUNA_TRAINING_MODEL?.trim() || "openai/gpt-5.6-sol",
    true,
  );
}

function message(task: string, input: DrillModelInput): string {
  return JSON.stringify({
    task,
    description: input.description,
    ...(input.answers.length > 0 ? { answers: input.answers } : {}),
    ...(input.understanding?.length
      ? { understanding: input.understanding }
      : {}),
    ...(input.revise ? { revise: input.revise } : {}),
    ...(input.problems?.length
      ? { problems: input.problems, previous: input.previous }
      : {}),
  });
}

/** The gateway-backed model. Throws when Duna's AI is not configured. */
export function createGatewayDrillModel(): DrillModel {
  const credential = resolveDunaAiGatewayCredential();
  if (!credential) throw new Error("The AI gateway is not configured.");
  const runner = new Runner({
    modelProvider: new OpenAIProvider({
      apiKey: credential,
      baseURL: "https://ai-gateway.vercel.sh/v1",
      useResponses: true,
      cacheResponsesWebSocketModels: false,
    }),
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const reader = new Agent({
    name: "Duna Drill Reader",
    model: drillModelName(),
    outputType: drillReadingSchema,
    modelSettings: {
      reasoning: { effort: "low" },
      text: { verbosity: "low" },
    },
    instructions: readerInstructions(),
    tools: [],
  });
  const designer = new Agent({
    name: "Duna Drill Designer",
    model: drillModelName(),
    outputType: drillDesignSchema,
    modelSettings: {
      reasoning: { effort: "high" },
      text: { verbosity: "low" },
    },
    instructions: designerInstructions(),
    tools: [],
  });
  return {
    async read(input) {
      const result = await withProviderCall("aiGateway", "drill.read", () =>
        runner.run(
          reader,
          message("Read this drill description before building it.", input),
          { maxTurns: 1, signal: AbortSignal.timeout(READ_TIMEOUT_MS) },
        ),
      );
      return drillReadingSchema.parse(result.finalOutput);
    },
    async design(input) {
      const result = await withProviderCall("aiGateway", "drill.design", () =>
        runner.run(
          designer,
          message(
            input.problems?.length
              ? "Fix the drawing problems and return the whole drill."
              : input.revise
                ? "Change the drill as the coach asks and return the whole drill."
                : "Build the complete drill.",
            input,
          ),
          { maxTurns: 1, signal: AbortSignal.timeout(DESIGN_TIMEOUT_MS) },
        ),
      );
      return drillDesignSchema.parse(result.finalOutput);
    },
  };
}
