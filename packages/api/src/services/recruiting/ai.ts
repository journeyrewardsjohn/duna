/**
 * One web-search question to Duna AI, answered in a fixed shape. The answer
 * is a proposal: callers check it, and a person approves whatever changes.
 */
import { z } from "zod";
import { resolveDunaAiGatewayCredential } from "../../duna-ai";

const RESPONSES_URL = "https://ai-gateway.vercel.sh/v1/responses";
/** The approved model with Gateway web search, as in Ask Duna's research. */
const RESEARCH_MODEL = "openai/gpt-5.6-sol";

export function hasResearchCredential(): boolean {
  return Boolean(resolveDunaAiGatewayCredential());
}

const responseSchema = z.object({
  status: z.string().optional(),
  error: z.object({ message: z.string().optional() }).nullish(),
  output: z
    .array(
      z.object({
        type: z.string().optional(),
        content: z
          .array(
            z.object({
              type: z.string().optional(),
              text: z.string().optional(),
            }),
          )
          .nullish(),
      }),
    )
    .optional(),
});

export async function research<T>(input: {
  readonly name: string;
  readonly instructions: string;
  readonly question: unknown;
  readonly schema: z.ZodType<T>;
  readonly fetchImpl?: typeof fetch;
}): Promise<T> {
  const credential = resolveDunaAiGatewayCredential();
  if (!credential) throw new Error("Duna AI is not set up here.");
  const text = (value: string) => [{ type: "input_text", text: value }];
  const response = await (input.fetchImpl ?? fetch)(RESPONSES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credential}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(180_000),
    body: JSON.stringify({
      model: RESEARCH_MODEL,
      store: false,
      reasoning: { effort: "high" },
      max_output_tokens: 12_000,
      max_tool_calls: 8,
      tool_choice: "required",
      tools: [{ type: "web_search", search_context_size: "high" }],
      input: [
        { role: "system", content: text(input.instructions) },
        { role: "user", content: text(JSON.stringify(input.question)) },
      ],
      text: {
        format: {
          type: "json_schema",
          name: input.name,
          strict: true,
          schema: z.toJSONSchema(input.schema, { target: "draft-7" }),
        },
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`Duna AI answered with HTTP ${response.status}.`);
  }
  const payload = responseSchema.parse(await response.json());
  if (payload.error?.message || payload.status !== "completed") {
    throw new Error("Duna AI did not finish this check.");
  }
  const answer = (payload.output ?? [])
    .flatMap((item) => item.content ?? [])
    .filter((item) => item.type === "output_text")
    .map((item) => item.text ?? "")
    .join("");
  return input.schema.parse(JSON.parse(answer));
}

/** The governing bodies' own hosts; anything else is second-hand. */
export function isOfficialSource(value: string): boolean {
  try {
    const { protocol, hostname } = new URL(value);
    return (
      protocol === "https:" &&
      (/(^|\.)(ncaa|naia)\.org$/.test(hostname) ||
        hostname === "ncaaorg.s3.amazonaws.com")
    );
  } catch {
    return false;
  }
}
